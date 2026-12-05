import { ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits, type Guild, type GuildTextBasedChannel } from 'discord.js';
import { env } from '../config/env';
import { ANYONE, makeId } from '../lib/customId';
import { embed } from '../lib/embeds';
import { logError } from '../lib/logger';
import { GuildSettings } from '../models/GuildSettings';
import { row } from '../ui/kit';
import { setupChecks } from './setupChecks';

/**
 * The one message OctBot posts when it joins a server (docs/ECONOMY-REWORK.md 13.2): what it does, where to
 * start, and the setup checklist. Once per server ever (`welcomedAt`, kept if the bot is removed and added
 * back), no pings. Servers that had OctBot before this existed get nothing.
 */
const NEEDED = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks];

/** The system channel if OctBot can post there, else the first text channel (by position) where it can. */
export function welcomeChannel(guild: Guild): GuildTextBasedChannel | null {
  const me = guild.members.me;
  if (!me) return null;
  const ok = (c: GuildTextBasedChannel | null | undefined) => !!c && c.permissionsFor(me)?.has(NEEDED) === true;
  if (ok(guild.systemChannel)) return guild.systemChannel;
  const text = [...guild.channels.cache.values()]
    .filter((c): c is GuildTextBasedChannel & { rawPosition: number } => c.type === ChannelType.GuildText)
    .sort((a, b) => a.rawPosition - b.rawPosition);
  return text.find(ok) ?? null;
}

export function serverWelcomeMessage(guild: Guild, settings: Parameters<typeof setupChecks>[1]) {
  const checks = setupChecks(guild, settings);
  const site = env.SITE_URL.replace(/\/$/, '');
  const e = embed('utility')
    .setTitle('Thanks for adding OctBot!')
    .setDescription([
      '🎵 **Music:** `/play` songs from YouTube, Spotify and SoundCloud, with a control panel, lyrics and karaoke.',
      '🎙️ **Text-to-speech:** `/join` reads your chat aloud in voice; `/tts say` anytime.',
      '💰 **Economy and games:** work, fish, mine and hunt, quests, crates, pets and a casino.',
      '📈 **Levels:** chat and voice XP, rank cards and reward roles.',
      '🛡️ **Moderation:** a mod log, warnings and `/purge`.',
      '',
      '**Start here: `/menu`** shows everything you can do right now.',
      '',
      `**Setup checklist** (admins):\n${checks.map((c) => `${c.state === 'ok' ? '✅' : '⬜'} ${c.label}${c.detail ? ` · ${c.detail}` : ''}`).join('\n')}`,
    ].join('\n'));
  return {
    embeds: [e],
    components: [row(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Open dashboard').setURL(`${site}/dashboard/${guild.id}`),
      new ButtonBuilder().setStyle(ButtonStyle.Secondary).setLabel('Setup in Discord').setCustomId(makeId('welcome', ANYONE, 'setup')),
    )],
    allowedMentions: { parse: [] as [] },
  };
}

/** Posts the welcome once. Never throws (a server joining must never fail on it). */
export async function welcomeServer(guild: Guild): Promise<void> {
  try {
    // Claim it first: only one process, and only once per server ever
    try {
      const res = await GuildSettings.updateOne({ _id: guild.id, welcomedAt: null }, { $set: { welcomedAt: new Date() } }, { upsert: true });
      if (!res.modifiedCount && !res.upsertedCount) return;
    } catch {
      return; // it exists with welcomedAt set (the upsert's duplicate key)
    }
    const channel = welcomeChannel(guild);
    if (!channel) return;
    const settings = (await GuildSettings.findById(guild.id).lean()) ?? {};
    await channel.send(serverWelcomeMessage(guild, settings as Parameters<typeof setupChecks>[1]));
  } catch (err) {
    logError('server welcome', err);
  }
}
