import { saveAllPlayers } from './music/restore';
import { Client, Events, GatewayCloseCodes, Partials } from 'discord.js';
import mongoose from 'mongoose';
import { env } from './config/env';
import { connectDatabase } from './db';
import { attachLogClient, logError } from './lib/logger';
import { routeInteraction } from './framework/router';
import { onReady } from './events/ready';
import { stopScheduler } from './scheduler';
import { onMessageCreate } from './events/messageCreate';
import { checkAlone, createLavalink, holdPlayers, lavalink, notePanelChannelMessage } from './music/manager';
import { onLegacyReaction } from './services/legacyReactionRoles';
import { onGuildCreate, onGuildDelete } from './events/guilds';
import { buildIntents, fetchAppFlags, hasMessageContent } from './framework/intents';
import { attachTts, onTtsMessage, setMessageContentAvailable } from './tts/mode';
import { startAudioServer, stopAudioServer, watchEngineDefault } from './tts/engine';
import { backfillActivity } from './services/reach';
import { backfillBook } from './services/bookBackfill';
import { seedSkills } from './services/skillsBackfill';
import { startVoteWebhook, stopVoteWebhook, type CreditResult } from './services/votes';
import { startDashboardApi, stopDashboardApi } from './services/dashboardApi';
import { describeVote, thanksMessage } from './ui/vote';
import { embed } from './lib/embeds';
import { alert, checkCrashLoop, setHealthSource, startDisconnectWatch, startDiskWatch } from './services/monitor';
import { onAuditLogEntry } from './services/auditLog';

/**
 * OctBot never asks for Server Members or Presence. Message Content (for automatic TTS) only when the
 * app's flags say Discord allows it (framework/intents.ts); otherwise messages arrive without their text.
 */
function createClient(flags: number | null): Client {
  return new Client({
    intents: buildIntents(flags),
    partials: [Partials.Channel, Partials.Message, Partials.Reaction, Partials.User],
  });
}

let client: Client;
function attachEvents(c: Client): void {
  attachLogClient(c);
  c.once(Events.ClientReady, onReady);
  c.on(Events.InteractionCreate, (interaction) => {
    routeInteraction(interaction).catch((err) => logError('interaction', err));
  });
  c.on(Events.MessageCreate, (message) => {
    notePanelChannelMessage(message.channelId, message.id);
    void onMessageCreate(message);
    // Never pass the message to the error log: its text must not be logged
    onTtsMessage(c, message).catch((err) => logError('tts', err instanceof Error ? new Error(err.message) : new Error('failed')));
  });
  c.on(Events.VoiceStateUpdate, (oldState, newState) => {
    for (const s of [oldState, newState]) if (s.guild) checkAlone(c, s.guild.id);
  });
  c.on(Events.MessageReactionAdd, (reaction, user) => void onLegacyReaction(reaction, user, true));
  c.on(Events.MessageReactionRemove, (reaction, user) => void onLegacyReaction(reaction, user, false));
  // Fired only for servers added after startup (the ones at login arrive before ready and aren't logged)
  c.on(Events.GuildCreate, (guild) => { if (c.isReady()) onGuildCreate(guild); });
  c.on(Events.GuildDelete, (guild) => onGuildDelete(guild));
  c.on(Events.GuildAuditLogEntryCreate, (entry, guild) => void onAuditLogEntry(c, entry, guild));
  c.on(Events.Error, (err) => logError('client', err));
}
process.on('unhandledRejection', (err) => logError('unhandledRejection', err));

async function shutdown(signal: string): Promise<void> {
  console.log(`Received ${signal}, shutting down...`);
  // Music carries on through the restart (music/restore.ts): save every player and leave them as
  // they are (no "Played" panels, voice statuses kept, Lavalink keeps playing)
  holdPlayers();
  await saveAllPlayers(lavalink()).catch((err: unknown) => logError('music snapshot', err));
  stopScheduler();
  stopAudioServer();
  stopVoteWebhook();
  stopDashboardApi();
  // A clean close ends the Discord session (the bot leaves voice and rejoins after the restart, a short
  // gap); without it the session lingers and the music may not stop at all (tested: docs/DEPLOY.md)
  if (env.SHUTDOWN_CLEAN_CLOSE !== 'false') await client?.destroy();
  await mongoose.disconnect();
  process.exit(0);
}
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

/** The instant thank-you after a webhook vote (DMs closed: nothing to do, the rewards are in place). */
async function thankVoter(userId: string, result: CreditResult): Promise<void> {
  if (!result.ok && result.reason === 'counted') return;
  const user = await client.users.fetch(userId).catch(() => null);
  const message = result.ok
    ? thanksMessage(userId, describeVote(result.outcome))
    : { embeds: [embed('economy').setTitle('Thanks for voting!').setDescription(`${result.message ?? ''}\n-# Voting only ever adds bonuses: nothing is locked without it.`)] };
  await user?.send(message).catch(() => undefined);
}

/** Logs in with the intents the app's flags allow. */
async function start(flags: number | null): Promise<void> {
  const messageContent = hasMessageContent(flags);
  setMessageContentAvailable(messageContent);
  if (!messageContent) console.log('[intents] Message Content not enabled: automatic TTS is off (/tts say still works)');
  const c = (client = createClient(flags));
  attachEvents(c);
  // Music and TTS: Lavalink gets gateway events from the start, connects on ready
  createLavalink(c);
  attachTts(c);
  // Discord refused Message Content anyway (4014: the flag changed, or approval was withdrawn). Without
  // this the bot would stay offline: log in again without it. discord.js reports it as a disconnect,
  // and may also reject the login, so both lead here (once).
  if (messageContent) {
    c.on(Events.ShardDisconnect, (event) => {
      if (event.code === GatewayCloseCodes.DisallowedIntents) void relaunchWithoutMessageContent(c);
    });
  }
  try {
    await c.login(env.DISCORD_TOKEN);
  } catch (err) {
    if (messageContent && disallowedIntents(err)) return relaunchWithoutMessageContent(c);
    if (c !== client) return; // an old client, already replaced by the relaunch
    throw err;
  }
}

function disallowedIntents(err: unknown): boolean {
  return (err as { code?: unknown }).code === 'DisallowedIntents' || /disallowed intents/i.test((err as Error)?.message ?? '');
}

let relaunched = false;
async function relaunchWithoutMessageContent(old: Client): Promise<void> {
  if (relaunched || old !== client) return;
  relaunched = true;
  logError('intents', new Error('Discord refused the Message Content intent (4014). Logging in again without it: automatic TTS is off.'));
  stopScheduler();
  await old.destroy().catch(() => undefined);
  await start(null).catch((err) => {
    console.error('❌ Login without Message Content failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

// Every feature depends on the database, so don't come online without it.
connectDatabase()
  .then(async () => {
    setHealthSource(() => client);
    checkCrashLoop();
    startAudioServer();
    watchEngineDefault();
    // Once ever: activity records from the coin log, before anyone's next command updates them
    await backfillActivity();
    // Collection book: what players already found (once; services/bookBackfill.ts)
    await backfillBook();
    // Starting skill levels from past stats, capped at 25 (once; services/skillsBackfill.ts)
    await seedSkills();
    await start(await fetchAppFlags(env.DISCORD_TOKEN));
    startDisconnectWatch();
    startDiskWatch();
    // top.gg votes (only when TOPGG_WEBHOOK_AUTH is set); the thank-you goes by DM
    startVoteWebhook(() => client, thankVoter);
    // The web dashboard's private API (only when DASHBOARD_API_SECRET is set)
    startDashboardApi(() => client);
  })
  .catch(async (err) => {
    console.error('❌ Startup failed:', err instanceof Error ? err.message : err);
    await alert(`❌ OctBot failed to start: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
