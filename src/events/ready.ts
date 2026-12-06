import { loadGardenArt } from '../lib/cards';
import { crops } from '../content/garden';
import { altThresholds } from '../services/antiAlt';
import { antiAlt } from '../content/social';
import { isTestBot } from '../config/env';
import { ActivityType, type Client } from 'discord.js';
import { logInfo } from '../lib/logger';
import { startScheduler } from '../scheduler';
import { jobs } from '../scheduler/jobs';
import { postServerCount } from '../scheduler/topgg';
import { loadIcons } from '../lib/icons';
import { syncItemArt } from '../lib/itemArt';
import { initLavalink } from '../music/manager';
import { runRobSweep } from '../scheduler/robSweep';
import { refundInterruptedRounds } from '../scheduler/refunds';
import { backfillBoards } from '../services/boardStats';
import { loadLegacyReactionRoles } from '../services/legacyReactionRoles';
import { loadSeasonCalendar } from '../services/seasons';
import { logError } from '../lib/logger';

export async function onReady(client: Client<true>): Promise<void> {
  await loadIcons(client);
  // Garden card pictures (src/lib/cards.ts), so /garden draws instantly
  await loadGardenArt(crops.map((c) => c.id));
  // Item emoji: uploads new/changed ones in the background (the first run takes a few minutes); standard emoji until then
  void syncItemArt(client);
  await initLavalink(client);
  logInfo('ready', `Logged in as ${client.user.tag} in ${client.guilds.cache.size} server(s)`);
  const alt = altThresholds();
  if (alt.minAccountDays !== antiAlt.minAccountDays || alt.minProfileDays !== antiAlt.minProfileDays) {
    const weaker = alt.minAccountDays < antiAlt.minAccountDays || alt.minProfileDays < antiAlt.minProfileDays;
    const text = `Anti-alt overridden by env: Discord account ${alt.minAccountDays}d (default ${antiAlt.minAccountDays}), profile ${alt.minProfileDays}d (default ${antiAlt.minProfileDays})`;
    if (weaker && !isTestBot()) logError('anti-alt', new Error(`${text}. This is the REAL bot: remove ANTI_ALT_* from .env.`));
    else logInfo('anti-alt', text);
  }
  client.user.setPresence({ activities: [{ name: 'custom', type: ActivityType.Custom, state: '/menu • octbot.xyz' }], status: 'online' });
  startScheduler(client, jobs);
  // top.gg server count now, then every 30 minutes (the real bot only)
  void postServerCount(client);
  // Leaderboard values for profiles that don't have the current version yet
  backfillBoards().then((n) => n && logInfo('leaderboard', `Computed board values for ${n} profile(s)`)).catch((err) => logError('board backfill', err));
  // The original bot's emoji reaction roles keep working until servers move to /rolepanel
  loadLegacyReactionRoles().catch((err) => logError('legacy reaction roles', err));
  // Season calendar (saved once Season 1 begins; the hourly job re-checks so it's saved on the day)
  loadSeasonCalendar(isTestBot()).then((note) => note && logInfo('seasons', note)).catch((err) => logError('season calendar', err));
  // Stakes from rounds a restart interrupted
  refundInterruptedRounds(client).catch((err) => logError('refunds', err));
  // Getaways that finished while the bot was offline
  runRobSweep(client).catch((err) => logError('rob sweep', err));
}
