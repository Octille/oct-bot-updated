import { GatewayIntentBits, REST, Routes, type APIApplication } from 'discord.js';
import { logError } from '../lib/logger';

/** Application flags for the Message Content intent: approved (verified bots), or "limited" (under 100 servers). */
export const MESSAGE_CONTENT_FLAGS = (1 << 18) | (1 << 19);

/** Message Content is only requested when the app has it: asking without it fails login (4014) and takes the bot offline. */
export function hasMessageContent(flags: number | null | undefined): boolean {
  return ((flags ?? 0) & MESSAGE_CONTENT_FLAGS) !== 0;
}

/**
 * The gateway intents for the app's flags (null when they couldn't be read: then no privileged intent
 * at all). OctBot never asks for Server Members or Presence. Without Message Content, messages
 * arrive without their text (chat XP and AFK mentions don't need it; automatic TTS does).
 */
export function buildIntents(flags: number | null): GatewayIntentBits[] {
  return [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildVoiceStates,
    // Reactions on old messages arrive as partials (the original bot's reaction roles)
    GatewayIntentBits.GuildMessageReactions,
    // Audit log entries, for the mod log (not privileged)
    GatewayIntentBits.GuildModeration,
    ...(hasMessageContent(flags) ? [GatewayIntentBits.MessageContent] : []),
  ];
}

/** The application's flags, or null when Discord couldn't be asked (fail closed: no Message Content). */
export async function fetchAppFlags(token: string): Promise<number | null> {
  try {
    const app = (await new REST().setToken(token).get(Routes.currentApplication())) as APIApplication;
    return app.flags ?? 0;
  } catch (err) {
    logError('intents', err);
    return null;
  }
}
