import { MessageFlags, type ChatInputCommandInteraction } from 'discord.js';
import { STARTER_STEPS } from '../content/starter';
import { dayNumber } from '../game/streaks';
import { embed } from '../lib/embeds';
import { makeId } from '../lib/customId';
import { logError } from '../lib/logger';
import { getGuildSettings } from '../models/GuildSettings';
import { User } from '../models/User';
import { statusOf } from '../ui/activities';
import { btn, ids, MAIN, NAV, row } from '../ui/kit';
import { noteUse } from './commandStats';
import type { Profile } from './economy';
import { starterOpen } from './starter';

/**
 * Economy hints (docs/ECONOMY-REWORK.md 13.5): after a player's `/play` or `/tts say`, sometimes one private
 * line pointing at the economy, at most once a day per player across all servers. Servers can turn them
 * off (`economyHints`), and players with "Don't show these". Counted: shown, and followed within an hour.
 */
export interface Hint { text: string; command: string }

/** Rotating tips, one a day (for players with nothing more useful to hear). */
const TIPS: Hint[] = [
  { text: '🎣 While you listen: `/fish` pays coins and fills your fishdex.', command: 'fish' },
  { text: '💼 `/work` pays every hour, and better jobs unlock as you level up.', command: 'work' },
  { text: '📜 Daily `/quests` pay well for things you already do.', command: 'quests' },
  { text: '🎁 `/menu` shows everything ready to do right now.', command: 'menu' },
];

/** The most useful hint for this player now. */
export function pickHint(p: Profile, now = new Date()): Hint {
  if (starterOpen(p)) {
    const step = STARTER_STEPS[Math.max(0, (p.onboarding?.step ?? 1) - 1)]!;
    return { text: `🌱 Getting started: ${step.ask}`, command: step.command };
  }
  if (statusOf('daily', p, now).state === 'ready') return { text: '🎁 Your `/daily` reward is ready: it grows every day you come back.', command: 'daily' };
  return TIPS[dayNumber(now) % TIPS.length]!;
}

const serverCache = new Map<string, { at: number; on: boolean }>();
export function invalidateHints(guildId: string): void {
  serverCache.delete(guildId);
}
async function hintsOn(guildId: string | null): Promise<boolean> {
  if (!guildId) return true;
  const hit = serverCache.get(guildId);
  if (hit && Date.now() - hit.at < 60_000) return hit.on;
  const on = (await getGuildSettings(guildId))?.economyHints !== false;
  serverCache.set(guildId, { at: Date.now(), on });
  return on;
}

/** Hints shown in the last hour, by player: following one counts as "hint.used". In memory only. */
const shown = new Map<string, { command: string; at: number }>();

/** After a command: was it the hinted one, within an hour? Counts it (a number only). */
export function noteHintFollowed(userId: string, command: string, guildId: string | null, now = Date.now()): void {
  const h = shown.get(userId);
  if (!h) return;
  if (now - h.at > 3_600_000) {
    shown.delete(userId);
    return;
  }
  if (command.split(' ')[0] !== h.command) return;
  shown.delete(userId);
  noteUse('hint.used', { userId, guildId });
}

/** Sends a hint after /play or /tts say if one is due. Never throws, never more than one a day. */
export async function economyHint(interaction: ChatInputCommandInteraction, p: Profile, now = new Date()): Promise<void> {
  try {
    if (p.settings?.noHints || !(interaction.replied || interaction.deferred)) return;
    if (!(await hintsOn(interaction.guildId))) return;
    const today = dayNumber(now);
    if (p.hintDay === today) return;
    const claimed = await User.updateOne({ _id: p._id, hintDay: { $ne: today } }, { $set: { hintDay: today } });
    if (!claimed.modifiedCount) return;
    const hint = pickHint(p, now);
    await interaction.followUp({
      embeds: [embed('economy').setDescription(`${hint.text}\n-# A tip, at most one a day.`)],
      components: [row(btn(ids.go(p._id, hint.command), `Go: /${hint.command}`, MAIN), btn(makeId('hint', p._id, 'off'), "Don't show these", NAV))],
      flags: MessageFlags.Ephemeral,
    });
    shown.set(p._id, { command: hint.command, at: now.getTime() });
    if (shown.size > 5_000) shown.clear();
    noteUse('hint.shown', { userId: p._id, guildId: interaction.guildId });
  } catch (err) {
    logError('economy hint', err);
  }
}

/** "Don't show these": no more hints for this player, anywhere. */
export async function hintsOff(userId: string): Promise<void> {
  await User.updateOne({ _id: userId }, { $set: { 'settings.noHints': true } });
}
