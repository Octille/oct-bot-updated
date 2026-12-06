import { ActionRowBuilder, ButtonStyle, MessageFlags, ModalBuilder, PermissionFlagsBits, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, type GuildMember } from 'discord.js';
import type { Track } from 'lavalink-client';
import { karaokeNote } from '../commands/music/karaoke';
import { defineComponent } from '../framework/types';
import { makeId } from '../lib/customId';
import { UserError } from '../lib/errors';
import { icon } from '../lib/icons';
import { togglePause } from '../music/actions';
import { canHost, castVote, karaokeRules, karaokeSession, leaveLine, signUp, signUpProblem, type Session, type Vote, type VoteResult } from '../music/karaoke';
import { applyVocals, beginKaraoke, endKaraoke, nextSinger, prepareSong, refreshKaraokePanel, type Prepared } from '../music/karaokeLive';
import { lavalink, voiceCheck } from '../music/manager';
import { escapeTitle } from '../music/panel';
import { leaveTtsFor, musicPreflight, placePanel, playerFor } from '../music/preflight';
import type { SongInfo } from '../music/sources';
import { parseSuggestion, resolveChoice, suggest } from '../music/suggest';
import { btn, row, rows } from '../ui/kit';

/**
 * Karaoke buttons: the panel's (`ko:*:<action>`, anyone) and each singer's private sign-up steps
 * (`ko:<user>:<step>`): the form (a song name), the pick (top /play suggestions), then the confirm
 * with the lyrics warning and the backing-track offer. One pending sign-up per singer.
 */

interface Pending { guildId: string; choices: { name: string; value: string }[]; song?: SongInfo; link?: string; prepared?: Prepared; expires: number }
const pending = new Map<string, Pending>();
const PENDING_MS = 10 * 60_000;

function pendingOf(userId: string, guildId: string): Pending {
  const p = pending.get(userId);
  if (!p || p.guildId !== guildId || p.expires < Date.now()) throw new UserError('That sign-up expired. Press **Sign up** on the karaoke panel again.');
  return p;
}

const songForm = (userId: string) => new ModalBuilder().setCustomId(makeId('ko', userId, 'form')).setTitle('Sign up for karaoke')
  .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(
    new TextInputBuilder().setCustomId('song').setLabel('Song').setPlaceholder('Song name and artist').setStyle(TextInputStyle.Short).setMinLength(2).setMaxLength(100).setRequired(true),
  ));

function sessionFor(guildId: string | null): Session {
  const s = karaokeSession(guildId);
  if (!s) throw new UserError('Karaoke has ended. Start it again with `/karaoke`.');
  return s;
}

function inChannel(s: Session, member: GuildMember): void {
  if (member.voice.channelId !== s.voiceChannelId) throw new UserError(`Join <#${s.voiceChannelId}> to take part.`);
}

const hostOnly = (s: Session, member: GuildMember) => {
  if (!canHost(s, member.id, member.permissions.has(PermissionFlagsBits.ManageChannels))) throw new UserError(`Only <@${s.starterId}> (who started karaoke) or members with Manage Channels can do that.`);
};

const VOTE_REPLY: Record<VoteResult, string> = {
  ok: 'Vote counted. Thanks!',
  closed: 'Voting has closed.',
  self: "You can't vote for your own song.",
  already: 'You already voted for this song.',
  'not-listening': 'Only people in the voice channel can vote.',
};

/** The confirm step: the song, the lyrics warning, the backing-track offer. */
function confirmView(userId: string, song: SongInfo, prep: Prepared, lyricsOff: boolean) {
  const lines = [`**${escapeTitle(song.title)}** by ${escapeTitle(song.author)}`];
  if (!prep.track && !prep.backing) {
    lines.push(prep.unreachable ? `${icon('error')} Music search isn't working right now. Try again in a minute.` : `${icon('error')} Couldn't find the original of this song. Pick another one.`);
  } else {
    if (!lyricsOff && !prep.synced) lines.push(`${icon('warning')} No synced lyrics for this one: pick another? You can still sing it if you know the words.`);
    if (prep.backing) lines.push(`${icon('success')} Cleaner backing track found: **${escapeTitle(prep.backing.info.title)}**.`);
    if (!prep.track) lines.push('-# The original isn\'t available, only the backing track.');
  }
  const buttons = [
    ...(prep.track ? [btn(makeId('ko', userId, 'confirm', 'filter'), prep.backing ? 'Original (vocals reduced)' : 'Sign up', ButtonStyle.Success)] : []),
    ...(prep.backing ? [btn(makeId('ko', userId, 'confirm', 'backing'), 'Use backing track', prep.track ? ButtonStyle.Primary : ButtonStyle.Success)] : []),
    btn(makeId('ko', userId, 'again'), 'Pick another', ButtonStyle.Secondary),
    btn(makeId('ko', userId, 'cancel'), 'Cancel', ButtonStyle.Secondary),
  ];
  return karaokeNote(lines.join('\n'), rows(...buttons));
}

export const karaokeHandler = defineComponent({
  prefix: 'ko',
  async execute({ interaction, id, client }) {
    if (!interaction.inCachedGuild()) return;
    const member = interaction.member as GuildMember;
    const [action, arg] = id.args;
    const guildId = interaction.guildId;

    // Starting over music (/karaoke when something's queued)
    if (action === 'replace' && interaction.isButton()) {
      if (arg !== 'yes') return void interaction.update(karaokeNote('Cancelled. The music keeps playing.'));
      if (karaokeSession(guildId)) throw new UserError('Karaoke is already on.');
      const problem = voiceCheck(member, lavalink()?.getPlayer(guildId));
      if (problem) throw new UserError(problem);
      const { fromTts } = musicPreflight(client, member, interaction.guild);
      await interaction.deferUpdate();
      const { player } = playerFor(member, interaction.guild, interaction.channelId);
      placePanel(player, interaction.guild, member, interaction.channelId, interaction.appPermissions);
      await leaveTtsFor(client, player, member.id, fromTts);
      await beginKaraoke(client, player, member, player.textChannelId ?? interaction.channelId);
      return void interaction.editReply(karaokeNote(`${icon('success')} Karaoke is on. Everyone signs up with **Sign up** on the panel, then you press **Start**.`));
    }

    const s = sessionFor(guildId);
    const player = lavalink()?.getPlayer(guildId);

    switch (action) {
      // ── Sign-up ─────────────────────────────────────────────
      case 'signup':
      case 'again': {
        if (!interaction.isButton()) return;
        inChannel(s, member);
        const problem = signUpProblem(s, member.id);
        if (problem) throw new UserError(problem);
        // One pending sign-up per singer: a new form replaces the last one
        pending.delete(member.id);
        return void interaction.showModal(songForm(member.id));
      }
      case 'form': {
        if (!interaction.isModalSubmit()) return;
        const q = interaction.fields.getTextInputValue('song').trim();
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const choices = (await suggest(q).catch(() => [])).slice(0, karaokeRules.choices);
        if (!choices.length) return void interaction.editReply(karaokeNote(`Nothing found for **${escapeTitle(q.slice(0, 80))}**. Try the song name and artist.`, [row(btn(makeId('ko', member.id, 'again'), 'Try again', ButtonStyle.Primary))]));
        pending.set(member.id, { guildId, choices, expires: Date.now() + PENDING_MS });
        const menu = new StringSelectMenuBuilder().setCustomId(makeId('ko', member.id, 'pick')).setPlaceholder('Pick your song')
          .addOptions(choices.map((c, i) => ({ label: c.name.slice(0, 100), value: String(i) })));
        return void interaction.editReply(karaokeNote('Which one?', [row(menu)]));
      }
      case 'pick': {
        if (!interaction.isStringSelectMenu()) return;
        const p = pendingOf(member.id, guildId);
        const choice = p.choices[Number(interaction.values[0])];
        const song = choice && parseSuggestion(choice.name);
        if (!choice || !song || !player) throw new UserError('That sign-up expired. Press **Sign up** on the karaoke panel again.');
        await interaction.update(karaokeNote(`Checking **${escapeTitle(song.title)}**…`));
        const link = resolveChoice(choice.value) ?? (/^https:\/\/open\.spotify\.com\//.test(choice.value) ? choice.value : undefined);
        const prepared = await prepareSong(player, member.user, song, link ?? undefined);
        Object.assign(p, { song, link: link ?? undefined, prepared, expires: Date.now() + PENDING_MS });
        return void interaction.editReply(confirmView(member.id, song, prepared, s.lyricsOff));
      }
      case 'confirm': {
        if (!interaction.isButton()) return;
        const p = pendingOf(member.id, guildId);
        const track: Track | null = arg === 'backing' ? p.prepared?.backing ?? null : p.prepared?.track ?? null;
        if (!p.song || !p.prepared || !track) throw new UserError('That sign-up expired. Press **Sign up** on the karaoke panel again.');
        inChannel(s, member);
        const placed = signUp(s, {
          userId: member.id,
          name: member.displayName,
          song: { title: p.song.title, author: p.song.author, duration: p.song.duration, link: p.link, artwork: p.prepared.track?.info.artworkUrl ?? track.info.artworkUrl ?? null },
          track,
          backing: arg === 'backing',
          synced: p.prepared.synced,
        });
        if (typeof placed === 'string') throw new UserError(placed);
        pending.delete(member.id);
        refreshKaraokePanel(s);
        const when = placed === 1 && s.phase === 'lobby' ? "You're next." : `You're #${placed} in line.`;
        return void interaction.update(karaokeNote(`${icon('success')} Signed up with **${escapeTitle(p.song.title)}**. ${when}`));
      }
      case 'cancel':
        pending.delete(member.id);
        return void (interaction.isButton() && interaction.update(karaokeNote('Sign-up cancelled.')));

      // ── The panel ───────────────────────────────────────────
      case 'leave': {
        const left = leaveLine(s, member.id);
        if (left) refreshKaraokePanel(s);
        return void interaction.reply(karaokeNote(left ? 'You left the line.' : "You're not in line."));
      }
      case 'vocals': {
        const problem = voiceCheck(member, player);
        if (problem) throw new UserError(problem);
        s.vocals = s.vocals === 'reduced' ? 'original' : 'reduced';
        await interaction.deferUpdate();
        if (player) await applyVocals(s, player);
        return refreshKaraokePanel(s);
      }
      case 'pause': {
        const problem = voiceCheck(member, player);
        if (problem) throw new UserError(problem);
        if (!player?.queue.current) throw new UserError('Nothing is playing.');
        await interaction.deferUpdate();
        await togglePause(player);
        return refreshKaraokePanel(s);
      }
      case 'start':
      case 'next': {
        hostOnly(s, member);
        if (!s.line.length && s.phase !== 'singing') throw new UserError('Nobody is in line yet. Sign up first!');
        await interaction.deferUpdate();
        await nextSinger(guildId);
        return;
      }
      case 'end': {
        hostOnly(s, member);
        await interaction.deferUpdate();
        return endKaraoke(guildId, `Ended by <@${member.id}>.`);
      }
      case 'vote': {
        const result = castVote(s, member.id, member.voice.channelId === s.voiceChannelId, arg as Vote);
        return void interaction.reply(karaokeNote(VOTE_REPLY[result]));
      }
    }
  },
});
