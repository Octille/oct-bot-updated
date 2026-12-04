import { karaokeRefusal, karaokeSession } from '../../music/karaoke';
import { ButtonStyle, MessageFlags, PermissionFlagsBits, SlashCommandBuilder, type ChatInputCommandInteraction, type Client, type GuildMember } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { musicRules } from '../../content/music';
import { collect } from '../../lib/collect';
import { embed } from '../../lib/embeds';
import { UserError } from '../../lib/errors';
import { icon, titleIcon } from '../../lib/icons';
import { logError } from '../../lib/logger';
import { button, rows } from '../../lib/ui';
import { back, clearQueue, cycleLoop, dedupe, jumpTo, moveTrack, parsePosition, removeAt, replay, setVolume, shuffle, skipAs, stop, togglePause } from '../../music/actions';
import { enqueue } from '../../music/play';
import { recentHistory } from '../../music/history';
import { applyChange } from '../../services/guildSettings';
import { isTtsTrack } from '../../tts/state';
import { playQuery, songAutocomplete } from './play';
import { lavalink, leaveCheck, listenersFor, nodeReady, postMusicNote, refreshPanel, voiceCheck } from '../../music/manager';
import { escapeTitle, formatTime, linkedTitle, queuePage } from '../../music/panel';
import { modeOf } from '../../tts/state';

export default defineCommand({
  data: new SlashCommandBuilder().setName('music').setDescription('Control the music')
    .addSubcommand((s) => s.setName('queue').setDescription('Show the queue'))
    .addSubcommand((s) => s.setName('nowplaying').setDescription("What's playing"))
    .addSubcommand((s) => s.setName('skip').setDescription('Skip the current track'))
    .addSubcommand((s) => s.setName('pause').setDescription('Pause or resume'))
    .addSubcommand((s) => s.setName('stop').setDescription('Stop, clear the queue and leave'))
    .addSubcommand((s) => s.setName('loop').setDescription('Loop the track or the queue')
      .addStringOption((o) => o.setName('mode').setDescription('What to loop').setRequired(true).addChoices({ name: 'Off', value: 'off' }, { name: 'Track', value: 'track' }, { name: 'Queue', value: 'queue' })))
    .addSubcommand((s) => s.setName('volume').setDescription('Set the volume')
      .addIntegerOption((o) => o.setName('percent').setDescription(`0–${musicRules.maxVolume}`).setRequired(true).setMinValue(0).setMaxValue(musicRules.maxVolume)))
    .addSubcommand((s) => s.setName('seek').setDescription('Jump to a time in the track')
      .addStringOption((o) => o.setName('to').setDescription('e.g. 1:30').setRequired(true).setMaxLength(10)))
    .addSubcommand((s) => s.setName('shuffle').setDescription('Shuffle the queue'))
    .addSubcommand((s) => s.setName('remove').setDescription('Remove a track from the queue')
      .addIntegerOption((o) => o.setName('position').setDescription('Its number in the queue').setRequired(true).setMinValue(1)))
    .addSubcommand((s) => s.setName('jump').setDescription('Skip ahead to a track in the queue')
      .addIntegerOption((o) => o.setName('position').setDescription('Its number in the queue').setRequired(true).setMinValue(1)))
    .addSubcommand((s) => s.setName('move').setDescription('Move a track to another place in the queue')
      .addIntegerOption((o) => o.setName('from').setDescription('Its number in the queue now').setRequired(true).setMinValue(1))
      .addIntegerOption((o) => o.setName('to').setDescription('The number it should have').setRequired(true).setMinValue(1)))
    .addSubcommand((s) => s.setName('clear').setDescription('Clear up next (the current song keeps playing)'))
    .addSubcommand((s) => s.setName('back').setDescription('Restart the song, or play the previous one'))
    .addSubcommand((s) => s.setName('replay').setDescription('Start the current song again'))
    .addSubcommand((s) => s.setName('dedupe').setDescription('Remove duplicate songs from up next'))
    .addSubcommand((s) => s.setName('history').setDescription('The last 20 songs played'))
    .addSubcommand((s) => s.setName('playnext').setDescription('Play a song or playlist next (the front of the queue)')
      .addStringOption((o) => o.setName('query').setDescription('Song name, or a SoundCloud, Bandcamp, Spotify or Apple Music link').setRequired(true).setMaxLength(300).setAutocomplete(true)))
    .addSubcommand((s) => s.setName('autoplay').setDescription('When the queue ends, keep playing similar songs (Manage Server)')
      .addStringOption((o) => o.setName('mode').setDescription('On or off').setRequired(true).addChoices({ name: 'On', value: 'on' }, { name: 'Off', value: 'off' }))),
  category: 'music',
  // /music playnext's song box: the same suggestions as /play
  autocomplete: songAutocomplete,
  guildOnly: true,
  async execute({ interaction, client }) {
    const sub = interaction.options.getSubcommand();
    // Same path as /play (checks, search, strict matching), to the front of the queue
    if (sub === 'playnext') return playQuery(interaction, client, interaction.options.getString('query', true).trim(), { next: true });
    if (sub === 'autoplay') return autoplaySetting(interaction);
    if (!nodeReady()) throw new UserError('Music is unavailable right now. Try again in a minute.');
    const player = lavalink()?.getPlayer(interaction.guildId!);
    if (player && modeOf(player) === 'tts') throw new UserError("I'm in TTS mode. `/play` switches to music, `/leave` makes me leave.");
    if (sub === 'history') return historyView(interaction, client);
    if (!player?.queue.current && sub !== 'queue') throw new UserError('Nothing is playing. Start with `/play`.');
    // Karaoke: queue changes are refused, skip follows the Next singer rule (music/karaoke.ts)
    const karaokeNo = karaokeRefusal(karaokeSession(interaction.guildId), sub, interaction.user.id, !!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels));
    if (karaokeNo) throw new UserError(karaokeNo);
    const reply = (text: string, ephemeral = false) => interaction.reply({ embeds: [embed('music').setTitle(`${titleIcon('music')} Music`).setDescription(text)], ...(ephemeral ? { flags: MessageFlags.Ephemeral } : {}) });

    if (sub === 'queue') {
      if (!player) throw new UserError('Nothing is playing. Start with `/play`.');
      let page = 0;
      const view = () => {
        const q = queuePage(player, page, musicRules.queuePerPage);
        return {
          embeds: [embed('music').setTitle(`${titleIcon('music')} Queue`).setDescription(q.text)],
          components: q.pages > 1 ? rows([
            button('~mq', interaction.user.id, ['prev'], 'Prev', ButtonStyle.Secondary, undefined, page === 0),
            button('~mq', interaction.user.id, ['next'], 'Next', ButtonStyle.Secondary, undefined, page >= q.pages - 1),
          ]) : [],
        };
      };
      await interaction.reply(view());
      const message = await interaction.fetchReply();
      const collector = collect(message, { time: 5 * 60_000, idle: 2 * 60_000 });
      collector.on('collect', (i) => {
        page += i.customId.endsWith('next') ? 1 : -1;
        i.update(view()).catch((err) => logError('queue', err));
      });
      return;
    }
    if (sub === 'nowplaying') {
      const t = player!.queue.current!;
      return reply(`**${linkedTitle(t)}**\n${t.info.author} · ${formatTime(player!.position)} / ${formatTime(t.info.duration)} · volume ${player!.volume}%`);
    }

    // Stopping makes the bot leave: the same rule as /leave
    const problem = sub === 'stop' ? leaveCheck(client, interaction.member as GuildMember, player!) : voiceCheck(interaction.member as GuildMember, player);
    if (problem) throw new UserError(problem);
    const p = player!;
    let text: string;
    switch (sub) {
      case 'skip': text = (await skipAs(p, { id: interaction.user.id, manageChannels: !!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) }, listenersFor(client, p) ?? 0)).text; break;
      case 'pause': text = await togglePause(p); break;
      case 'stop': text = await stop(p); break;
      case 'loop': text = await cycleLoop(p, interaction.options.getString('mode', true) as 'off' | 'track' | 'queue'); break;
      case 'volume': text = await setVolume(p, interaction.options.getInteger('percent', true)); break;
      case 'shuffle': text = await shuffle(p); break;
      case 'seek': {
        if (!p.queue.current!.info.isSeekable || p.queue.current!.info.isStream) throw new UserError("You can't seek in this track (it's a live stream).");
        const ms = parsePosition(interaction.options.getString('to', true));
        const dur = p.queue.current!.info.duration;
        if (ms === null || ms > dur) throw new UserError(`Pick a time between 0:00 and ${formatTime(dur)}.`);
        await p.seek(ms);
        text = `Jumped to ${formatTime(ms)}.`;
        break;
      }
      // The same actions as the panel and the dashboard (music/actions.ts)
      case 'remove': text = await removeAt(p, interaction.options.getInteger('position', true)); break;
      case 'jump': text = await jumpTo(p, interaction.options.getInteger('position', true)); break;
      case 'move': text = await moveTrack(p, interaction.options.getInteger('from', true), interaction.options.getInteger('to', true)); break;
      case 'clear': text = await clearQueue(p); break;
      case 'back': text = await back(p); break;
      case 'replay': text = await replay(p); break;
      case 'dedupe': text = await dedupe(p); break;
      default: return;
    }
    void refreshPanel(client, p).catch(() => undefined);
    return reply(`${icon('success')} ${text}`);
  },
});

/** /music autoplay on|off: a server setting (Manage Server), saved and audited like /settings. */
async function autoplaySetting(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) throw new UserError('Turning autoplay on or off needs **Manage Server**. Ask an admin, or use `/settings` → Music.');
  const result = await applyChange(interaction.guild!, interaction.member as GuildMember, { key: 'music.autoplay', value: interaction.options.getString('mode', true) === 'on' });
  return interaction.reply({ embeds: [embed('music').setTitle(`${titleIcon('music')} Music`).setDescription(`${icon('success')} ${result.message}`)] });
}

const HISTORY_PAGE = 5;

/** /music history: the last 20 songs, 5 a page, each with a "Queue again" button (the dashboard's "Recently played"). */
async function historyView(interaction: ChatInputCommandInteraction, client: Client) {
  // A snapshot: the buttons keep pointing at these songs while more play
  const songs = recentHistory(interaction.guildId!).filter((t) => !isTtsTrack(t)).slice(0, musicRules.historySize);
  if (!songs.length) throw new UserError('Nothing has played yet.');
  const pages = Math.ceil(songs.length / HISTORY_PAGE);
  let page = 0;
  const owner = interaction.user.id;
  const view = () => {
    const shown = songs.slice(page * HISTORY_PAGE, (page + 1) * HISTORY_PAGE);
    const lines = shown.map((t, i) => `**${page * HISTORY_PAGE + i + 1}.** ${linkedTitle(t)} · ${escapeTitle(t.info.author)} · ${formatTime(t.info.duration ?? 0)}`);
    return {
      embeds: [embed('music').setTitle(`${titleIcon('music')} Recently played`).setDescription(`${lines.join('\n')}\n-# Press a number to queue that song again.`).setFooter({ text: `Page ${page + 1} of ${pages} · newest first` })],
      components: [
        ...rows(shown.map((_, i) => button('~mh', owner, ['q', page * HISTORY_PAGE + i], String(page * HISTORY_PAGE + i + 1), ButtonStyle.Secondary))),
        ...(pages > 1 ? rows([
          button('~mh', owner, ['prev'], 'Prev', ButtonStyle.Secondary, undefined, page === 0),
          button('~mh', owner, ['next'], 'Next', ButtonStyle.Secondary, undefined, page >= pages - 1),
        ]) : []),
      ],
    };
  };
  await interaction.reply({ ...view(), flags: MessageFlags.Ephemeral });
  const message = await interaction.fetchReply();
  const collector = collect(message, { time: 5 * 60_000, idle: 2 * 60_000 });
  collector.on('collect', (i) => {
    if (!i.isButton()) return;
    const [, , action, n] = i.customId.split(':');
    if (action === 'prev' || action === 'next') {
      page += action === 'next' ? 1 : -1;
      i.update(view()).catch((err) => logError('history', err));
      return;
    }
    void requeue(i, client, songs[Number(n)]).catch((err: unknown) => {
      const msg = err instanceof UserError ? err.message : 'Something went wrong.';
      if (!(err instanceof UserError)) logError('history requeue', err);
      void i.reply({ content: `${icon('error')} ${msg}`, flags: MessageFlags.Ephemeral }).catch(() => undefined);
    });
  });
}

/** "Queue again" from /music history: the same rules as the dashboard's requeue. */
async function requeue(i: import('discord.js').ButtonInteraction, client: Client, song: import('lavalink-client').Track | undefined) {
  if (!song) throw new UserError("That song isn't in the history any more.");
  const player = lavalink()?.getPlayer(i.guildId!);
  if (!player?.connected) throw new UserError('Nothing is playing. Start with `/play`.');
  const member = i.member as GuildMember;
  const problem = voiceCheck(member, player);
  if (problem) throw new UserError(problem);
  const karaokeNo = karaokeRefusal(karaokeSession(i.guildId), 'requeue', member.id, member.permissions.has(PermissionFlagsBits.ManageChannels));
  if (karaokeNo) throw new UserError(karaokeNo);
  await enqueue(player, { tracks: [song] });
  await i.reply({ content: `${icon('success')} Queued **${escapeTitle(song.info.title)}** again.`, flags: MessageFlags.Ephemeral });
  await postMusicNote(client, player, `<@${member.id}> queued **${escapeTitle(song.info.title)}** again.`);
  void refreshPanel(client, player).catch(() => undefined);
}
