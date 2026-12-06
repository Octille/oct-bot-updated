import { rollExtraFinds } from '../../game/garden';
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
import { cooldowns } from '../../content/earning';
import { itemLabel } from '../../content/items';
import { rollSearch, rollSpots } from '../../game/begSearch';
import { getProfile } from '../../services/economy';
import { grant, incomeMultiplier } from '../../services/progression';
import * as cooldownService from '../../services/cooldowns';

export default defineCommand({
  data: new SlashCommandBuilder().setName('search').setDescription('Search one of three spots for loot'),
  category: 'economy',
  defer: 'public',
  blockedInJail: true,
  cooldown: { key: 'search', seconds: cooldowns.search },
  async execute({ interaction, profile }) {
    const userId = interaction.user.id;
    const spots = rollSpots();
    const message = await interaction.editReply({
      embeds: [embed('economy').setTitle(`${titleIcon('search')} Search › Pick a spot`).setDescription('Most spots have something. Some have... consequences.')],
      components: rows(spots.map((s, i) => button('~search', userId, [i], s.name, ButtonStyle.Secondary))),
    });

    let chosen = false;
    const collector = collect(message, { time: 30_000, max: 1, disableOnEnd: false });
    collector.on('collect', (i) => {
      chosen = true;
      (async () => {
        const spot = spots[Number(parseId(i.customId).args[0])]!;
        const result = rollSearch(incomeMultiplier(profile));
        let text: string;
        let change = {};
        let bookNote: string | null = null;
        if (result.kind === 'coins') {
          change = { wallet: result.coins };
          text = `${icon('success')} **+${coins(result.coins)}** from the ${spot.name}.`;
        } else if (result.kind === 'item') {
          // 1 in 256 is shiny (content/collection.ts)
          const found = rollShiny(result.itemId, profile);
          change = { items: { [found]: 1 } };
          text = `${icon('success')} You searched the ${spot.name} and found a **${itemLabel(found)}**!`;
          bookNote = findLine(profile, found, userId, interaction.guildId);
        } else if (result.kind === 'mishap') {
          // Can't lose more than you're carrying
          const wallet = (await getProfile(userId)).wallet;
          const loss = Math.min(result.loss, wallet);
          change = loss > 0 ? { wallet: -loss } : {};
          text = loss > 0 ? `${icon('warning')} ${result.line} **${coins(loss)}**.` : `${result.line}... nothing, because your wallet is empty. Lucky?`;
        } else {
          text = `**${spot.name}**: ${result.line}`;
        }

        // Sometimes a bug or a seed as well (content/bugs.ts, content/garden.ts)
        const extra = rollExtraFinds('search');
        if (extra.length) {
          const c = change as { items?: Record<string, number> };
          c.items = { ...(c.items ?? {}) };
          for (const id of extra) c.items[id] = (c.items[id] ?? 0) + 1;
          bookNote = [bookNote, `Also found: ${extra.map((id) => `**${itemLabel(id)}**`).join(', ')}`, ...extra.map((id) => findLine(profile, id, userId, interaction.guildId))].filter(Boolean).join('\n');
        }
        const { xp, levelUp } = await grant(userId, { ...change, inc: { 'stats.searched': 1 } }, { source: 'search', xp: 'search', guildId: interaction.guildId, profile, meta: { spot: spot.name, outcome: result.kind } });
        const next = await afterAction(userId, 'search');
        await i.update({
          embeds: [embed(result.kind === 'mishap' ? 'warning' : 'success').setTitle(`${titleIcon('search')} Search › ${spot.name}`)
            .setDescription([text, bookNote, levelUpText(levelUp), next.note].filter(Boolean).join('\n')).setFooter({ text: `+${xp} XP` })],
          components: [...rows(spots.map((s, n) => button('~search', userId, [n], s.name, s === spot ? ButtonStyle.Primary : ButtonStyle.Secondary, undefined, true))), next.row],
        });
      })().catch((err) => logError('search', err));
    });
    collector.on('end', () => {
      if (chosen) return;
      cooldownService.release(userId, 'search').catch(() => undefined);
      interaction.editReply({ content: 'You wandered off. Cooldown refunded.', embeds: [], components: [] }).catch(() => undefined);
    });
  },
});
