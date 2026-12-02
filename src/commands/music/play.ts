import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder, type GuildMember } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { resolveChoice, suggest } from '../../music/suggest';
import { UserError } from '../../lib/errors';
import { lavalink, leaveCheck, nodeReady, startPlayer, voiceCheck } from '../../music/manager';
import { MUSIC_DOWN, enqueue, resolveQuery, search, type Found } from '../../music/play';
import { exitTts } from '../../tts/mode';
import { modeOf } from '../../tts/state';
import { env } from '../../config/env';
import { NO_SPOTIFY, NO_YOUTUBE, SUPPORTED, classifyQuery, isAudioAttachment, mirrorService, resolvesPublic } from '../../music/sources';

export default defineCommand({
  data: new SlashCommandBuilder().setName('play').setDescription('Play a song, playlist or audio file in your voice channel')
    .addStringOption((o) => o.setName('query').setDescription('Song name, or a SoundCloud, Bandcamp, Spotify or Apple Music link').setMaxLength(300).setAutocomplete(true))
    .addAttachmentOption((o) => o.setName('file').setDescription('An audio file to play (mp3, ogg, wav, flac, m4a…)')),
  category: 'music',
  guildOnly: true,
  async autocomplete(interaction) {
    await interaction.respond(await suggest(interaction.options.getFocused())).catch(() => undefined);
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

    const manager = lavalink();
    if (!manager || !nodeReady()) throw new UserError(MUSIC_DOWN);
    const member = interaction.member as GuildMember;
    const problem = voiceCheck(member, manager.getPlayer(interaction.guildId!));
    if (problem) throw new UserError(problem);
    // In TTS mode, switching to music follows the /leave rule
    const current = manager.getPlayer(interaction.guildId!);
    const fromTts = !!current?.connected && modeOf(current) === 'tts';
    if (fromTts) {
      const blocked = leaveCheck(client, member, current!, 'switch me to music');
      if (blocked) throw new UserError(blocked);
    }
    const channel = member.voice.channel!;
    const me = interaction.guild!.members.me;
    const perms = me ? channel.permissionsFor(me) : null;
    if (!perms?.has(PermissionFlagsBits.Connect) || !perms.has(PermissionFlagsBits.Speak)) throw new UserError(`I need permission to connect and speak in <#${channel.id}>.`);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const existing = manager.getPlayer(interaction.guildId!);
    const player = existing ?? startPlayer(manager, interaction.guildId!, channel.id, interaction.channelId, interaction.user.id);
    // Only a player this command created (and that never played) is dropped when nothing can be played: a /join stays
    const dropIfIdle = () => (!existing && !player.queue.current && !player.queue.tracks.length ? player.destroy('nothing to play').catch(() => undefined) : undefined);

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
      throw err;
    }

    // Found something to play: TTS mode ends (only now, so a failed search leaves TTS running)
    if (fromTts && modeOf(player) === 'tts') {
      await exitTts(client, player, 'Switched to music.');
      player.setData('startedBy', interaction.user.id);
    }
    const result = await enqueue(player, found).catch(async (err: unknown) => {
      await dropIfIdle();
      throw err;
    });
    if (!result) return interaction.deleteReply();
    return interaction.editReply({ embeds: [result] });
  },
});
