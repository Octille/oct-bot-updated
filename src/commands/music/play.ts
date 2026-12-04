import { MessageFlags, SlashCommandBuilder, type GuildMember } from 'discord.js';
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
import { NO_SPOTIFY, NO_YOUTUBE, SUPPORTED, classifyQuery, isAudioAttachment, mirrorService, resolvesPublic } from '../../music/sources';

export default defineCommand({
  data: new SlashCommandBuilder().setName('play').setDescription('Play a song, playlist or audio file in your voice channel')
    .addStringOption((o) => o.setName('query').setDescription('Song name, or a SoundCloud, Bandcamp, Spotify or Apple Music link').setMaxLength(300).setAutocomplete(true))
    .addAttachmentOption((o) => o.setName('file').setDescription('An audio file to play (mp3, ogg, wav, flac, m4a…)')),
  category: 'music',
  guildOnly: true,
  async autocomplete(interaction) {
    const typed = interaction.options.getFocused();
    // Empty box: your last songs (music/recent.ts)
    const choices = typed.trim() ? await suggest(typed) : recentChoices(interaction.user.id);
    await interaction.respond(choices).catch(() => undefined);
  },
  // Not deferred up front, and all replies are private: the now-playing panel is the public message
  async execute({ interaction, client }) {
    let query = interaction.options.getString('query')?.trim() ?? '';
    // A suggestion whose URL was too long for Discord arrives as a short key
    const picked = resolveChoice(query);
    if (picked === null) throw new UserError('That suggestion expired. Type the song again and pick it from the list.');
    if (picked) query = picked;
    const file = interaction.options.getAttachment('file');
    if (!query && !file) throw new UserError(`Give a song name or link, or upload an audio file. ${SUPPORTED}`);
    const kind = file ? 'file' : classifyQuery(query);
    if (kind === 'youtube') throw new UserError(NO_YOUTUBE);
    if (kind === 'mirror' && mirrorService(query) === 'Spotify' && !(env.SPOTIFY_CLIENT_ID && env.SPOTIFY_CLIENT_SECRET)) throw new UserError(NO_SPOTIFY);
    if (kind === 'unsafe' || (kind === 'direct' && !(await resolvesPublic(query)))) throw new UserError(`That link can't be played. Links must be public https addresses. ${SUPPORTED}`);
    if (file && !isAudioAttachment(file)) throw new UserError('That file isn\'t audio. Upload an mp3, ogg, wav, flac or m4a file.');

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
      if (file) {
        const res = await search(player, file.url, interaction.user);
        if (res.failure === 'client') throw new UserError(MUSIC_DOWN);
        if (!res.tracks[0]) throw new UserError("Couldn't play that file. Make sure it's a normal audio file.");
        const t = res.tracks[0];
        // Files often have no title tag: show the file name instead
        if (!t.info.title || t.info.title === 'Unknown title') t.info.title = file.name.replace(/\.[^.]+$/, '').slice(0, 100);
        found = { tracks: [t] };
      } else {
        // Search, Spotify/Apple or a direct link: the path the web dashboard shares (music/play.ts)
        found = await resolveQuery(player, query, interaction.user);
      }
    } catch (err) {
      await dropIfIdle();
      // The original isn't anywhere: offer the closest versions instead of playing one
      if (err instanceof NotOriginalError && err.choices.length) return interaction.editReply(pickView(err, interaction.user.id, interaction.guildId!));
      throw err;
    }

    // Found something to play: TTS mode ends (only now, so a failed search leaves TTS running)
    await leaveTtsFor(client, player, interaction.user.id, fromTts);
    const result = await enqueue(player, found).catch(async (err: unknown) => {
      await dropIfIdle();
      throw err;
    });
    if (kind !== 'file' && found.tracks[0]) noteRecent(interaction.user.id, { track: found.tracks[0], playlist: found.name, query });
    if (!result && !panelNote) return interaction.deleteReply();
    const reply = result ?? embed('music').setTitle(`${titleIcon('music')} Play`).setDescription(`${icon('success')} Playing **${escapeTitle(found.tracks[0]!.info.title)}**.`);
    if (panelNote) reply.setDescription(`${reply.data.description ?? ''}\n${icon('warning')} ${panelNote}`);
    return interaction.editReply({ embeds: [reply] });
  },
});
