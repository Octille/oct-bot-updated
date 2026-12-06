import { rollExtraFinds } from '../../game/garden';
import { GATHER_PAY } from '../../content/materials';
import { materialsLine, rollMaterials } from '../../game/materials';
import { getProfile } from '../../services/economy';
import { areaChoices, resolveArea, skillLines } from '../../services/skills';
import { areaOf, areaWear, xpForAction } from '../../game/skills';
import { rollShiny } from '../../game/collection';
import { findLine } from '../../services/collection';
import { withItemArt } from '../../lib/itemArt';
import { icon, titleIcon } from '../../lib/icons';
import { afterAction } from '../../ui/next';
import { ButtonStyle, SlashCommandBuilder, type ButtonInteraction, type StringSelectMenuInteraction } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { embed, palette } from '../../lib/embeds';
import { coins } from '../../lib/format';
import { collect } from '../../lib/collect';
import { parseId } from '../../lib/customId';
import { button, levelUpText, rows } from '../../lib/ui';
import { logError } from '../../lib/logger';
import { UserError } from '../../lib/errors';
import { moreCooldowns } from '../../content/earning';
import { getItem, itemLabel } from '../../content/items';
import { rarityInfo } from '../../content/rarity';
import { treasureValue } from '../../content/digging';
import { appraisalBonus, makePlot, warmth, type Square } from '../../game/digging';
import { grant, incomeMultiplier, luckBonus } from '../../services/progression';
import { describeTool, equipped } from '../../services/tools';
import * as cooldownService from '../../services/cooldowns';

const HINTS = {
  hot: "**Hot!** It's right next to this one.",
  warm: '**Warm.** Same row or column.',
  cold: 'Cold.',
} as const;

function squareFace(sq: Square): { emoji: string; label: string; style: ButtonStyle } {
  switch (sq.kind) {
    case 'treasure': return { emoji: sq.treasure.emoji, label: '\u200b', style: ButtonStyle.Success };
    case 'coins': return { emoji: '🪙', label: String(sq.coins), style: ButtonStyle.Primary };
    case 'junk': return { emoji: getItem(sq.itemId)?.emoji ?? '🗑️', label: '\u200b', style: ButtonStyle.Secondary };
    case 'dirt': return { emoji: '🕳️', label: '\u200b', style: ButtonStyle.Secondary };
  }
}

export default defineCommand({
  data: new SlashCommandBuilder().setName('dig').setDescription('Dig a 3×3 plot for buried treasure, following the hints')
    .addStringOption((o) => o.setName('area').setDescription('Where to dig (higher Digging levels unlock more)').setAutocomplete(true)),
  category: 'economy',
  async autocomplete(interaction) {
    await interaction.respond(areaChoices(await getProfile(interaction.user.id), 'dig', interaction.options.getFocused()));
  },
  defer: 'public',
  blockedInJail: true,
  cooldown: { key: 'dig', seconds: moreCooldowns.dig },
  async execute({ interaction, profile }) {
    const userId = interaction.user.id;
    const shovel = equipped(profile, 'shovel');
    if (!shovel.tool) throw new UserError('You need a shovel. Buy a Trowel in `/tools`.');
    if (shovel.broken) throw new UserError(`Your ${shovel.tool.name} is broken. \`/tools\` to repair it.`);

    const incomeMult = incomeMultiplier(profile);
    // The area (content/skills.ts): its own finds, a little more luck, better shiny odds, more wear
    const area = await resolveArea(userId, profile, 'dig', interaction.options.getString('area'));
    const place = areaOf('dig', area);
    const plot = makePlot((shovel.tool.luck ?? 0) + luckBonus(profile, 'dig') + place.luck, (shovel.tool.valueMult ?? 1) * incomeMult * GATHER_PAY, undefined, area);
    const maxDigs = shovel.tool.digs ?? 2;
    const dug: number[] = [];
    const hints: string[] = [];

    const grid = (revealAll = false) => rows(plot.squares.map((sq, i) => {
      const open = dug.includes(i) || revealAll;
      if (!open) return button('~dig', userId, [i], '\u200b', ButtonStyle.Secondary, '🟫', revealAll);
      const face = squareFace(sq);
      return button('~dig', userId, [i], face.label, dug.includes(i) ? face.style : ButtonStyle.Secondary, face.emoji, true);
    }));
    const status = (extra?: string) => embed('economy').setTitle(`${titleIcon('dig')} Dig › ${place.emoji} ${place.name}`)
      .setDescription([
        `Somewhere in this plot is buried treasure. You have **${maxDigs - dug.length}** dig${maxDigs - dug.length === 1 ? '' : 's'} left.`,
        hints.length ? hints.join('\n') : 'Pick a square. Each dig gives a hint: **hot** (treasure is next to it), **warm** (same row or column) or **cold**.',
        extra,
      ].filter(Boolean).join('\n\n'))
      .setFooter({ text: describeTool(shovel, 'shovel').replace(/\*\*/g, '') });

    const message = await interaction.editReply({ embeds: [status()], components: grid() });
    let finished = false;

    const finish = async (i: ButtonInteraction | StringSelectMenuInteraction | null) => {
      if (finished) return;
      finished = true;
      collector.stop('done');
      if (dug.length === 0) {
        await cooldownService.release(userId, 'dig');
        await interaction.editReply({ embeds: [status('You never broke ground. Cooldown refunded.')], components: grid(true) });
        return;
      }
      let wallet = 0;
      const items: Record<string, number> = {};
      const lines: string[] = [];
      let foundTreasure = false;
      let treasureGot: string | null = null;
      for (const index of dug) {
        const sq = plot.squares[index]!;
        if (sq.kind === 'coins') wallet += sq.coins;
        if (sq.kind === 'junk') items[sq.itemId] = (items[sq.itemId] ?? 0) + 1;
        if (sq.kind === 'treasure') {
          foundTreasure = true;
          const bonus = appraisalBonus(sq);
          wallet += bonus;
          // 1 in 256 is shiny (content/collection.ts)
          treasureGot = rollShiny(sq.treasure.id, profile, undefined, place.shiny);
          items[treasureGot] = (items[treasureGot] ?? 0) + 1;
          const info = rarityInfo[sq.treasure.rarity];
          lines.push(`${icon(sq.treasure.rarity)} **Treasure! ${itemLabel(treasureGot)}** (${info.label}) · sells for ${coins(getItem(treasureGot)?.sellPrice ?? treasureValue[sq.treasure.rarity])}${bonus ? `, plus **+${coins(bonus)}** appraisal bonus` : ''}`);
          const note = findLine(profile, treasureGot, userId, interaction.guildId);
          if (note) lines.push(note);
        }
      }
      if (wallet) lines.unshift(`${icon('success')} **+${coins(wallet)}** total`);
      const junk = dug.map((idx) => plot.squares[idx]!).filter((sq): sq is Extract<Square, { kind: 'junk' }> => sq.kind === 'junk');
      if (junk.length) lines.push(`Also dug up: ${junk.map((sq) => itemLabel(sq.itemId)).join(', ')}`);
      const hidden = plot.squares[plot.treasureAt] as Extract<Square, { kind: 'treasure' }>;
      if (!foundTreasure) lines.push(`The ${hidden.treasure.emoji} ${hidden.treasure.name} was right there (shown below). So close.`);

      // More shovel wear in higher areas; skill XP (more for a rarer treasure, a third if none was found)
      const used = Math.max(1, Math.min(areaWear(1, area, 'dig'), shovel.durability));
      const gained = xpForAction('dig', foundTreasure ? hidden.treasure.rarity : null, foundTreasure);
      const skill = skillLines(profile, 'dig', gained, area, userId, interaction.guildId);
      // Sometimes a bug or a seed as well (content/bugs.ts, content/garden.ts)
      const extra = rollExtraFinds('dig');
      for (const id of extra) items[id] = (items[id] ?? 0) + 1;
      if (extra.length) lines.push(`Also found: ${extra.map((id) => `**${itemLabel(id)}**`).join(', ')}`, ...extra.map((id) => findLine(profile, id, userId, interaction.guildId)).filter((l): l is string => !!l));
      // Crafting materials (content/materials.ts), graded by the area
      const mats = rollMaterials('dig', area);
      for (const [id, q] of Object.entries(mats)) items[id] = (items[id] ?? 0) + q;
      const { xp, levelUp } = await grant(userId, {
        wallet: wallet || undefined,
        items,
        inc: {
          'tools.shovel.durability': -used, 'stats.digs': 1, ...(foundTreasure ? { 'stats.treasures': 1 } : {}), 'skills.dig': gained, [`stats.areaUses.dig_${area}`]: 1,
          // Old Grit's last step (content/townsfolk.ts): fossils by area
          ...(foundTreasure && hidden.treasure.page === 'fossils' ? { [`stats.fossilsAt.${area}`]: 1 } : {}),
        },
        where: { 'tools.shovel.durability': { $gte: used } },
      }, { source: 'dig', xp: 'dig', guildId: interaction.guildId, profile, meta: { digs: dug.length, treasure: foundTreasure } });
      const lvl = levelUpText(levelUp);
      if (lvl) lines.push(lvl);
      const matLine = materialsLine(mats);
      if (matLine) lines.push(matLine);
      lines.push(...skill);

      const next = await afterAction(userId, 'dig');
      if (next.note) lines.push(next.note);
      const result = status(lines.join('\n')).setColor(palette[foundTreasure || wallet ? 'success' : 'warning']).setTitle(`${titleIcon('dig')} Dig › ${foundTreasure ? 'Treasure!' : 'Done'}`).setFooter({ text: `+${xp} XP` });
      // A found treasure gets its picture
      const payload = { embeds: [result], components: [...grid(true), next.row], files: foundTreasure ? withItemArt(result, treasureGot ?? hidden.treasure.id) : [] };
      if (i) await i.update(payload);
      else await interaction.editReply(payload);
    };

    const collector = collect(message, { time: 45_000, idle: 20_000, disableOnEnd: false });
    collector.on('collect', (i) => {
      (async () => {
        const index = Number(parseId(i.customId).args[0]);
        if (dug.includes(index) || finished) return i.deferUpdate();
        dug.push(index);
        const sq = plot.squares[index]!;
        if (sq.kind === 'treasure') hints.push(`Dig ${dug.length}: **Treasure!**`);
        else hints.push(`Dig ${dug.length}: ${HINTS[warmth(index, plot.treasureAt)]}`);
        if (dug.length >= maxDigs) return finish(i);
        await i.update({ embeds: [status()], components: grid() });
      })().catch((err) => logError('dig', err));
    });
    collector.on('end', (_c, reason) => {
      if (reason === 'done') return;
      finish(null).catch((err) => logError('dig', err));
    });
  },
});
