import { economyHint } from '../../services/hints';
import { MessageFlags, SlashCommandBuilder, type AutocompleteInteraction, type ChatInputCommandInteraction, type Client, type GuildMember } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { resolveChoice, suggest } from '../../music/suggest';
import { UserError } from '../../lib/errors';
import { MUSIC_DOWN, NotOriginalError, enqueue, resolveQuery, search, type Found } from '../../music/play';
import { noteRecent, recentChoices } from '../../music/recent';
import { leaveTtsFor, musicPreflight, placePanel, playerFor } from '../../music/preflight';
import { embed } from '../../lib/embeds';
import { icon, titleIcon } from '../../lib/icons';
import { escapeTitle } from '../../music/panel';
import { pickView } from '../../components/musicPick';
import { env } from '../../config/env';
import { NO_SPOTIFY, NO_YOUTUBE, SUPPORTED, classifyQuery, mirrorService, resolvesPublic } from '../../music/sources';

export default defineCommand({
  data: new SlashCommandBuilder().setName('play').setDescription('Play a song or playlist in your voice channel')
    .addStringOption((o) => o.setName('query').setDescription('Song name, or a SoundCloud, Bandcamp, Spotify or Apple Music link').setRequired(true).setMaxLength(300).setAutocomplete(true)),
  category: 'music',
  guildOnly: true,
  // Empty box: your last songs (music/recent.ts)
  autocomplete: songAutocomplete,
  // Not deferred up front, and all replies are private: the now-playing panel is the public message
  async execute({ interaction, client, profile }) {
    await playQuery(interaction, client, interaction.options.getString('query')?.trim() ?? '');
    // Sometimes a private economy tip after it (one a day per player; services/hints.ts)
    await economyHint(interaction, profile);
  },
});

/** Autocomplete for a song box (/play, /music playnext): suggestions as you type, your last songs when it's empty. */
export async function songAutocomplete(interaction: AutocompleteInteraction): Promise<void> {
  const typed = interaction.options.getFocused();
  const choices = typed.trim() ? await suggest(typed) : recentChoices(interaction.user.id);
  await interaction.respond(choices).catch(() => undefined);
}

/**
 * /play's whole path (checks, search, strict matching, queueing, reply). `next`: to the front of the
 * queue (/music playnext); with nothing queued it's the same as /play.
 */
export async function playQuery(interaction: ChatInputCommandInteraction, client: Client, rawQuery: string, opts: { next?: boolean } = {}) {
    let query = rawQuery;
    // A suggestion whose URL was too long for Discord arrives as a short key
    const picked = resolveChoice(query);
    if (picked === null) throw new UserError('That suggestion expired. Type the song again and pick it from the list.');
    if (picked) query = picked;
    if (!query) throw new UserError(`Give a song name or link. ${SUPPORTED}`);
    const kind = classifyQuery(query);
    if (kind === 'youtube') throw new UserError(NO_YOUTUBE);
    if (kind === 'mirror' && mirrorService(query) === 'Spotify' && !(env.SPOTIFY_CLIENT_ID && env.SPOTIFY_CLIENT_SECRET)) throw new UserError(NO_SPOTIFY);
    if (kind === 'unsafe' || (kind === 'direct' && !(await resolvesPublic(query)))) throw new UserError(`That link can't be played. Links must be public https addresses. ${SUPPORTED}`);

    const member = interaction.member as GuildMember;
    // In TTS mode, switching to music follows the /leave rule (music/preflight.ts)
    const { fromTts } = musicPreflight(client, member, interaction.guild!);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const { player, created } = playerFor(member, interaction.guild!, interaction.channelId);
    // Can the panel go in this channel? If not, it goes to the voice chat and the reply says why
    const panelNote = placePanel(player, interaction.guild!, member, interaction.channelId, interaction.appPermissions);
    // Only a player this command created (and that never played) is dropped when nothing can be played: a /join stays
    const dropIfIdle = () => (created && !player.queue.current && !player.queue.tracks.length ? player.destroy('nothing to play').catch(() => undefined) : undefined);

    let found: Found;
    try {
      // Search, Spotify/Apple or a direct link: the path the web dashboard shares (music/play.ts)
      found = await resolveQuery(player, query, interaction.user);
    } catch (err) {
      await dropIfIdle();
      // The original isn't anywhere: offer the closest versions instead of playing one
      if (err instanceof NotOriginalError && err.choices.length) return interaction.editReply(pickView(err, interaction.user.id, interaction.guildId!, opts.next));
      throw err;
    }

    // Found something to play: TTS mode ends (only now, so a failed search leaves TTS running)
    await leaveTtsFor(client, player, interaction.user.id, fromTts);
    const result = await enqueue(player, found, { next: opts.next }).catch(async (err: unknown) => {
      await dropIfIdle();
      throw err;
    });
    if (found.tracks[0]) noteRecent(interaction.user.id, { track: found.tracks[0], playlist: found.name, query });
    if (!result && !panelNote) return interaction.deleteReply();
    const reply = result ?? embed('music').setTitle(`${titleIcon('music')} Play`).setDescription(`${icon('success')} Playing **${escapeTitle(found.tracks[0]!.info.title)}**.`);
    if (panelNote) reply.setDescription(`${reply.data.description ?? ''}\n${icon('warning')} ${panelNote}`);
    return interaction.editReply({ embeds: [reply] });
}
