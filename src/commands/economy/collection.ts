import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { livePages } from '../../content/collection';
import { claimBookRewards } from '../../services/collection';
import { noteUse } from '../../services/commandStats';
import { getProfile } from '../../services/economy';
import { bookView } from '../../ui/book';
import { BOOK_ITEMS } from '../../content/collection';
import { isHybrid } from '../../content/garden';
import { getItem } from '../../content/items';
import { UserError } from '../../lib/errors';
import { icon } from '../../lib/icons';
import { addWish, MAX_WISH, removeWish, whereText, wishlistOf } from '../../services/wishlist';

/** Adds the item to your wishlist, or removes it when it's already there. */
async function toggleWish(userId: string, itemId: string, guildId: string | null): Promise<string> {
  const p = await getProfile(userId);
  const name = getItem(itemId)?.name ?? itemId;
  if (wishlistOf(p).includes(itemId)) {
    await removeWish(userId, itemId);
    return `${icon('success')} Removed **${name}** from your wishlist.`;
  }
  try {
    await addWish(userId, itemId, guildId);
  } catch (err) {
    if (err instanceof UserError) return `${icon('error')} ${err.message}`;
    throw err;
  }
  return `${icon('success')} **${name}** is on your wishlist. I'll mention it when you're somewhere it can turn up: ${whereText(itemId)}.`;
}

export default defineCommand({
  data: new SlashCommandBuilder()
    .setName('collection')
    .setDescription('Your collection book: every fish, animal, gem and treasure you have found')
    .addStringOption((o) => o.setName('page').setDescription('Which page').addChoices(
      ...livePages().map((p) => ({ name: p.title, value: p.id })),
      { name: 'Sets', value: 'sets' },
    ))
    .addUserOption((o) => o.setName('user').setDescription("Someone else's book"))
    .addStringOption((o) => o.setName('wish').setDescription(`Add a missing item to your wishlist (up to ${MAX_WISH}), or remove it`).setAutocomplete(true)),
  category: 'economy',
  async autocomplete(interaction) {
    const p = await getProfile(interaction.user.id);
    const found = new Set((p.book?.found ?? []) as string[]);
    const wish = wishlistOf(p);
    const q = interaction.options.getFocused().toLowerCase();
    // Your wishlist first (picking one removes it), then missing items; hybrids stay secret
    const choices = [
      ...wish.map((id) => ({ name: `⭐ Remove: ${getItem(id)?.name ?? id}`, value: id })),
      ...BOOK_ITEMS.filter((id) => !found.has(id) && !wish.includes(id) && !isHybrid(id)).map((id) => ({ name: `${getItem(id)?.name ?? id} · ${whereText(id)}`.slice(0, 100), value: id })),
    ].filter((c) => c.name.toLowerCase().includes(q)).slice(0, 25);
    await interaction.respond(choices);
  },
  async execute({ interaction, profile }) {
    const target = interaction.options.getUser('user') ?? interaction.user;
    const view = interaction.options.getString('page') ?? 'fish';
    const wish = interaction.options.getString('wish');
    await interaction.deferReply();
    noteUse('book.open', { userId: interaction.user.id, guildId: interaction.guildId });
    if (target.id === interaction.user.id) {
      // Rewards that are due (also from the backfill) pay out when you open your book
      const notes = await claimBookRewards(interaction.user.id, profile, interaction.guildId);
      if (wish) notes.unshift(await toggleWish(interaction.user.id, wish, interaction.guildId));
      const p = notes.length || wish ? await getProfile(interaction.user.id) : profile;
      await interaction.editReply(await bookView(interaction.user.id, p, target.displayName, view, 0, notes));
      return;
    }
    if (target.bot) {
      await interaction.editReply({ content: "Bots don't collect things." });
      return;
    }
    await interaction.editReply(await bookView(interaction.user.id, await getProfile(target.id), target.displayName, view));
  },
});
