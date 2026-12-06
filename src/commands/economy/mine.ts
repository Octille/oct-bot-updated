import { GATHER_PAY } from '../../content/materials';
import { materialsLine, rollMaterials } from '../../game/materials';
import { getProfile } from '../../services/economy';
import { areaChoices, resolveArea, skillLines } from '../../services/skills';
import { areaOf, areaWear, xpForAction } from '../../game/skills';
import { rollShiny } from '../../game/collection';
import { findLine } from '../../services/collection';
import { icon, titleIcon } from '../../lib/icons';
import { afterAction } from '../../ui/next';
import { ButtonStyle, SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { embed } from '../../lib/embeds';
import { coins } from '../../lib/format';
import { collect } from '../../lib/collect';
import { parseId } from '../../lib/customId';
import { button, levelUpText, rows } from '../../lib/ui';
import { logError } from '../../lib/logger';
import { pick } from '../../lib/rng';
import { cooldowns } from '../../content/earning';
import { getItem, itemLabel } from '../../content/items';
import { resolveMine, rollTunnels } from '../../game/mining';
import { grant, incomeMultiplier, luckBonus } from '../../services/progression';
import { boostEffect } from '../../content/consumables';
import { describeTool, equipped } from '../../services/tools';
import * as cooldownService from '../../services/cooldowns';

const FLAVOUR: Record<string, string[]> = {
  coal: ['Chunks of coal tumble into your cart.', 'Dusty work, but coal is coal.'],
  iron: ['Your pick rings off a thick seam of iron.', 'Solid iron. The smelter will love it.'],
  gold: ['Gold glints in your lantern light.', 'You grin as gold nuggets roll out.'],
  diamond: ['Your pick hits something impossibly hard. **DIAMONDS.**', 'A flawless diamond seam. You just stare at it.'],
  amethyst: ['A deep purple glow floods the tunnel. **Amethyst!**', 'Enormous amethyst crystals, glowing softly.'],
};

export default defineCommand({
  data: new SlashCommandBuilder().setName('mine').setDescription('Pick a tunnel and mine for ore')
    .addStringOption((o) => o.setName('area').setDescription('Where to mine (higher Mining levels unlock more)').setAutocomplete(true)),
  category: 'economy',
  async autocomplete(interaction) {
    await interaction.respond(areaChoices(await getProfile(interaction.user.id), 'mine', interaction.options.getFocused()));
  },
  defer: 'public',
  blockedInJail: true,
  cooldown: { key: 'mine', seconds: cooldowns.mine },
  async execute({ interaction, profile }) {
    const userId = interaction.user.id;
    const pickaxe = equipped(profile, 'pickaxe');
    const toolMult = pickaxe.tool && !pickaxe.broken ? pickaxe.tool.mult ?? 1 : 1;
    const choices = rollTunnels();
    // The area (content/skills.ts): its own gems, a little more luck, better shiny odds, more wear
    const area = await resolveArea(userId, profile, 'mine', interaction.options.getString('area'));
    const place = areaOf('mine', area);

    const message = await interaction.editReply({
      embeds: [embed('economy')
        .setTitle(`${titleIcon('mine')} Mine › ${place.emoji} ${place.name} › Pick a tunnel`)
        .setDescription(choices.map((t) => `**${t.name}** — ${t.hint}`).join('\n'))
        .setFooter({ text: `${describeTool(pickaxe, 'pickaxe').replace(/\*\*/g, '')}${pickaxe.broken ? ' (mining bare-handed until repaired)' : ''}` })],
      components: rows(choices.map((t, i) => button('~mine', userId, [i], t.name, ButtonStyle.Secondary))),
    });

    let chosen = false;
    const collector = collect(message, { time: 30_000, max: 1, disableOnEnd: false });
    collector.on('collect', (i) => {
      chosen = true;
      (async () => {
        const tunnel = choices[Number(parseId(i.customId).args[0])]!;
        const result = resolveMine(tunnel, toolMult * GATHER_PAY, incomeMultiplier(profile), undefined, luckBonus(profile) ? boostEffect.gemMult : 1, area, place.luck);
        const usesTool = !!pickaxe.tool && !pickaxe.broken;
        const used = usesTool ? Math.min(areaWear(result.durabilityUsed, area, 'mine'), pickaxe.durability) : 0;

        // Gems can be shiny (content/collection.ts), more often in higher areas
        const gemId = result.gemId ? rollShiny(result.gemId, profile, undefined, place.shiny) : null;
        // Crafting materials (content/materials.ts), graded by the area; none from a cave-in
        const mats = result.caveIn ? {} : rollMaterials('mine', area);
        const gained = xpForAction('mine', result.gemId ? getItem(result.gemId)?.rarity ?? null : null, !result.caveIn);
        const skill = skillLines(profile, 'mine', gained, area, userId, interaction.guildId);
        const { xp, levelUp, profile: after } = await grant(userId, {
          wallet: result.coins,
          items: { ...(gemId ? { [gemId]: 1 } : {}), ...mats },
          inc: {
            'stats.mined': 1,
            [`stats.areaUses.mine_${area}`]: 1,
            ...(result.caveIn ? { 'stats.caveIns': 1 } : {}),
            ...(result.gemId ? { 'stats.gemsFound': 1 } : {}),
            ...(used ? { 'tools.pickaxe.durability': -used } : {}),
            'skills.mine': gained,
          },
          where: used ? { 'tools.pickaxe.durability': { $gte: used } } : undefined,
        }, { source: 'mine', xp: 'mine', guildId: interaction.guildId, profile, meta: { tunnel: tunnel.id, ore: result.ore.id } });

        const toolNow = equipped(after, 'pickaxe');
        const lines = result.caveIn
          ? [`${icon('warning')} **+${coins(result.coins)}** · cave-in!`, `The ${tunnel.name} collapses. You scramble out with a few scraps.`]
          : [`${icon('success')} **+${coins(result.coins)}** · ${result.ore.name} ${result.ore.emoji}`, pick(FLAVOUR[result.ore.id] ?? FLAVOUR.coal!)];
        if (gemId) {
          lines.push(`Also found: **${itemLabel(gemId)}**`);
          const note = findLine(profile, gemId, userId, interaction.guildId);
          if (note) lines.push(note);
        }
        if (usesTool && toolNow.broken) lines.push(`${icon('warning')} **Your pickaxe broke.** Repair it in /tools.`);
        const lvl = levelUpText(levelUp);
        if (lvl) lines.push(lvl);
        const matLine = materialsLine(mats);
        if (matLine) lines.push(matLine);
        lines.push(...skill);
        const next = await afterAction(userId, 'mine');
        if (next.note) lines.push(next.note);

        await i.update({
          embeds: [embed(result.caveIn ? 'warning' : 'success')
            .setTitle(`${titleIcon('mine')} Mine › ${place.emoji} ${place.name} › ${tunnel.name}`)
            .setDescription(lines.join('\n'))
            .setFooter({ text: `+${xp} XP • ${describeTool(toolNow, 'pickaxe').replace(/\*\*/g, '')}` })],
          components: [...rows(choices.map((t, n) => button('~mine', userId, [n], t.name, t.id === tunnel.id ? ButtonStyle.Primary : ButtonStyle.Secondary, undefined, true))), next.row],
        });
      })().catch((err) => logError('mine', err));
    });
    collector.on('end', () => {
      if (chosen) return;
      // Nobody picked: give the cooldown back
      cooldownService.release(userId, 'mine').catch(() => undefined);
      interaction.editReply({ content: 'You stood at the entrance too long. Your cooldown was refunded.', components: [] }).catch(() => undefined);
    });
  },
});
