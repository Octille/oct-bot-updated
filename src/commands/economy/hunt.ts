import { GATHER_PAY } from '../../content/materials';
import { materialsLine, rollMaterials } from '../../game/materials';
import { getProfile } from '../../services/economy';
import { areaChoices, resolveArea, skillLines } from '../../services/skills';
import { areaOf, areaWear, xpForAction } from '../../game/skills';
import { itemLabel } from '../../content/items';
import { rollShiny } from '../../game/collection';
import { findLine } from '../../services/collection';
import { notableRarity, withItemArt } from '../../lib/itemArt';
import { icon, titleIcon } from '../../lib/icons';
import { afterAction } from '../../ui/next';
import { ButtonStyle, SlashCommandBuilder, type ButtonInteraction, type StringSelectMenuInteraction } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { embed } from '../../lib/embeds';
import { coins } from '../../lib/format';
import { collect } from '../../lib/collect';
import { parseId } from '../../lib/customId';
import { button, levelUpText, rows } from '../../lib/ui';
import { logError } from '../../lib/logger';
import { UserError } from '../../lib/errors';
import { moreCooldowns } from '../../content/earning';
import { animalValue } from '../../content/hunting';
import { rarityInfo } from '../../content/rarity';
import { huntWindow, planHunt, trophyBonus } from '../../game/hunting';
import { apply } from '../../services/economy';
import { grant, luckBonus } from '../../services/progression';
import { describeTool, equipped } from '../../services/tools';

type Phase = 'waiting' | 'shown' | 'done';

export default defineCommand({
  data: new SlashCommandBuilder().setName('hunt').setDescription('Something bursts out of a bush: hit it fast')
    .addStringOption((o) => o.setName('area').setDescription('Where to hunt (higher Hunting levels unlock more)').setAutocomplete(true)),
  category: 'economy',
  async autocomplete(interaction) {
    await interaction.respond(areaChoices(await getProfile(interaction.user.id), 'hunt', interaction.options.getFocused()));
  },
  defer: 'public',
  blockedInJail: true,
  cooldown: { key: 'hunt', seconds: moreCooldowns.hunt },
  async execute({ interaction, profile }) {
    const userId = interaction.user.id;
    const weapon = equipped(profile, 'weapon');
    if (!weapon.tool) throw new UserError('You need something to hunt with. Buy a Slingshot in `/tools`.');
    if (weapon.broken) throw new UserError(`Your ${weapon.tool.name} is broken. \`/tools\` to repair it.`);

    // The area (content/skills.ts): its own animals, a little more luck, better shiny odds, more wear
    const area = await resolveArea(userId, profile, 'hunt', interaction.options.getString('area'));
    const place = areaOf('hunt', area);
    const hunt = planHunt((weapon.tool.luck ?? 0) + luckBonus(profile, 'hunt') + place.luck, (weapon.tool.valueMult ?? 1) * GATHER_PAY, undefined, area);
    const windowMs = huntWindow(hunt.animal.rarity, weapon.tool.windowBonusMs ?? 0);
    const footer = describeTool(weapon, 'weapon').replace(/\*\*/g, '');
    const bushes = (reveal: { animalAt?: number; picked?: number; disabled?: boolean } = {}) => rows([0, 1, 2].map((i) => {
      const isAnimal = reveal.animalAt === i;
      const style = isAnimal ? ButtonStyle.Success : reveal.picked === i ? ButtonStyle.Danger : ButtonStyle.Secondary;
      return button('~hunt', userId, [i], '\u200b', style, isAnimal ? hunt.animal.emoji : '🌳', reveal.disabled);
    }));

    const message = await interaction.editReply({
      embeds: [embed('economy').setTitle(`${titleIcon('hunt')} Hunt › ${place.emoji} ${place.name}`).setDescription('You crouch low. Stay still... watch the bushes.').setFooter({ text: footer })],
      components: bushes(),
    });

    let phase: Phase = 'waiting';
    let shownAt = 0;
    const timers: NodeJS.Timeout[] = [];

    const end = async (outcome: 'hit' | 'early' | 'wrong' | 'late', i: ButtonInteraction | StringSelectMenuInteraction | null, picked?: number, reactionMs?: number) => {
      if (phase === 'done') return;
      phase = 'done';
      timers.forEach(clearTimeout);
      collector.stop('done');
      const info = rarityInfo[hunt.animal.rarity];
      const used = Math.max(1, Math.min(areaWear(1, area, 'hunt'), weapon.durability));
      const wear = { 'tools.weapon.durability': -used };
      const where = { 'tools.weapon.durability': { $gte: used } };
      const gained = xpForAction('hunt', hunt.animal.rarity, outcome === 'hit');
      const skill = skillLines(profile, 'hunt', gained, area, userId, interaction.guildId);
      let text: string;
      // A shiny catch shows the shiny picture
      let shownShiny: string | null = null;
      let footerText = '';

      if (outcome === 'hit') {
        const bonus = trophyBonus(hunt);
        // 1 in 256 is shiny (content/collection.ts)
        const got = rollShiny(hunt.animal.id, profile, undefined, place.shiny);
        // Crafting materials (content/materials.ts), graded by the area
        const mats = rollMaterials('hunt', area);
        if (got !== hunt.animal.id) shownShiny = got;
        const { xp, levelUp, profile: after } = await grant(userId, {
          wallet: bonus || undefined,
          items: { [got]: 1, ...mats },
          // Townsfolk steps (content/townsfolk.ts): fast hits, uncommon-or-better animals, hunts per area
          inc: { ...wear, 'stats.hunted': 1, 'skills.hunt': gained, [`stats.areaUses.hunt_${area}`]: 1, ...((reactionMs ?? Infinity) < 1000 ? { 'stats.fastHunts': 1 } : {}), ...(hunt.animal.rarity !== 'common' ? { 'stats.goodHunts': 1 } : {}) },
          where,
        }, { source: 'hunt', xp: 'hunt', guildId: interaction.guildId, profile, meta: { animal: hunt.animal.id } });
        text = [
          `${icon('success')} Got a **${itemLabel(got)}** in ${((reactionMs ?? 0) / 1000).toFixed(2)}s · ${icon(hunt.animal.rarity)} ${info.label}`,
          findLine(profile, got, userId, interaction.guildId),
          bonus > 0 ? `Trophy bonus **+${coins(bonus)}**. The trophy sells for ${coins(animalValue[hunt.animal.rarity])} more later.` : `The trophy sells for ${coins(animalValue[hunt.animal.rarity])}.`,
          equipped(after, 'weapon').broken ? `${icon('warning')} **Your weapon broke.** Repair it in /tools.` : null,
          levelUpText(levelUp),
          materialsLine(mats),
          ...skill,
        ].filter(Boolean).join('\n');
        footerText = `+${xp} XP`;
      } else {
        await apply(userId, { inc: { ...wear, 'stats.missedHunts': 1, 'skills.hunt': gained }, where }, { source: 'hunt' });
        text = skill.join('\n');
        text = `${{
          early: 'You fired at a leaf. Everything for a mile heard that.',
          wrong: `Wrong bush! A ${hunt.animal.name.toLowerCase()} darts away behind you.`,
          late: `Too slow. The ${hunt.animal.name.toLowerCase()} vanished into the trees.`,
          hit: '',
        }[outcome]}\n${text}`;
      }
      const next = await afterAction(userId, 'hunt');
      const payload = {
        embeds: [embed(outcome === 'hit' ? 'success' : 'warning').setTitle(`${titleIcon('hunt')} Hunt › ${outcome === 'hit' ? 'Got it!' : 'Missed'}`)
          .setDescription([text, next.note].filter(Boolean).join('\n')).setFooter({ text: footerText || footer })],
        components: [...bushes({ animalAt: outcome === 'early' ? undefined : hunt.bush, picked, disabled: true }), next.row],
      };
      // Rare and better animals get their picture
      const files = outcome === 'hit' && (notableRarity(hunt.animal.rarity) || shownShiny) ? withItemArt(payload.embeds[0]!, shownShiny ?? hunt.animal.id) : [];
      if (i) await i.update({ ...payload, files });
      else await interaction.editReply({ ...payload, files });
    };

    timers.push(setTimeout(() => {
      if (phase !== 'waiting') return;
      interaction.editReply({ embeds: [embed('economy').setTitle(`${titleIcon('hunt')} Hunt`).setDescription(`**THERE!** ${hunt.animal.emoji}`).setFooter({ text: footer })], components: bushes({ animalAt: hunt.bush }) })
        .then(() => {
          if (phase !== 'waiting') return;
          phase = 'shown';
          shownAt = Date.now();
          timers.push(setTimeout(() => end('late', null).catch((err) => logError('hunt', err)), windowMs + 400));
        })
        .catch((err) => logError('hunt', err));
    }, hunt.delayMs));

    const collector = collect(message, { time: 30_000, disableOnEnd: false });
    collector.on('collect', (i) => {
      (async () => {
        const picked = Number(parseId(i.customId).args[0]);
        if (phase === 'waiting') return end('early', i, picked);
        if (phase !== 'shown') return;
        const reaction = Date.now() - shownAt;
        if (picked !== hunt.bush) return end('wrong', i, picked);
        return end(reaction <= windowMs ? 'hit' : 'late', i, picked, reaction);
      })().catch((err) => logError('hunt', err));
    });
    collector.on('end', (_c, reason) => {
      if (reason === 'done' || phase === 'done') return;
      end('late', null).catch((err) => logError('hunt', err));
    });
  },
});
