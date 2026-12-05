import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  // `token` / `MONGODB_SRV` are the v2 names, still accepted so existing .env files keep working
  DISCORD_TOKEN: z.string().min(1, 'DISCORD_TOKEN (or token) is required'),
  CLIENT_ID: z.string().min(1, 'CLIENT_ID is required'),
  OWNER_ID: z.string().default('460509056487129090'),
  DEV_GUILD_ID: z.string().optional(),
  /** The owner's own server: owner-only commands (/eco) are registered there and nowhere else. */
  OWNER_GUILD_ID: z.string().optional(),
  /** Comma-separated servers for `npm run deploy:guild` (falls back to DEV_GUILD_ID). */
  DEV_GUILD_IDS: z.string().optional(),
  /** Spotify links work only when both are set (Lavalink reads them too, via lavalink server/start.sh). */
  SPOTIFY_CLIENT_ID: z.string().optional(),
  SPOTIFY_CLIENT_SECRET: z.string().optional(),
  /** The test bot's application id. deploy:global refuses to run for it without --force. */
  TEST_CLIENT_ID: z.string().default('816413181793665056'),
  ERROR_LOG_CHANNEL_ID: z.string().optional(),
  /** Winter event dates (content/winter.ts); only set on the test bot to try it early. */
  WINTER_START: z.string().optional(),
  WINTER_END: z.string().optional(),
  /** A Discord webhook for monitoring alerts (services/monitor.ts). */
  ALERT_WEBHOOK_URL: z.string().url().optional(),
  /** Spotify playlists past the embed page's 100 songs, through LavaSrc's partner API (spotify-tokener); false = the 100 only. */
  SPOTIFY_FULL_PLAYLISTS: z.enum(['true', 'false']).default('true'),
  /** Karaoke's vocal filter: "level,monoLevel,filterBand,filterWidth" (music/karaoke.ts); unset = 1,1,220,100. */
  KARAOKE_FILTER: z.string().regex(/^\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*$/).optional(),
  /** false: on shutdown, exit without closing the Discord connection cleanly (music/restore.ts, docs/DEPLOY.md). */
  SHUTDOWN_CLEAN_CLOSE: z.enum(['true', 'false']).default('true'),
  /** Lyrics from LRCLIB (music/lyrics.ts); false turns /lyrics and the dashboard's lyrics off. */
  LYRICS_ENABLED: z.enum(['true', 'false']).default('true'),
  /** The website (octbot.xyz): /dashboard and /help link to it. */
  SITE_URL: z.string().url().default('https://octbot.xyz'),
  /** /feedback reports are posted here. */
  FEEDBACK_CHANNEL_ID: z.string().optional(),

  MONGODB_URI: z.string().min(1, 'MONGODB_URI (or MONGODB_SRV) is required'),
  MONGODB_DEV_URI: z.string().optional(),
  ALLOW_LIVE_DB: z.enum(['true', 'false']).default('false'),

  /** Override the anti-alt thresholds in content/social.ts (e.g. 0 profile days on the test bot). */
  ANTI_ALT_PROFILE_DAYS: z.coerce.number().min(0).optional(),
  ANTI_ALT_DISCORD_DAYS: z.coerce.number().min(0).optional(),

  /** Relaunch date (ISO). Old v2 profiles nobody imported are deleted 12 months after it; unset = never. */
  LAUNCH_DATE: z.string().optional(),

  /** When Season 1 starts (ISO date). Unset = seasons haven't started. */
  SEASON_1_START: z.string().optional(),
  /** Season length in days (default 30; shorter on the test bot to see a season end). */
  SEASON_LENGTH_DAYS: z.coerce.number().positive().optional(),

  LAVALINK_HOST: z.string().default('localhost'),
  LAVALINK_PORT: z.coerce.number().int().default(2333),
  LAVALINK_PASSWORD: z.string().default('youshallnotpass'),

  /** top.gg votes (docs/TOPGG.md): the API token (for "Check vote"), the webhook's Authorization secret and port. */
  TOPGG_TOKEN: z.string().optional(),
  TOPGG_WEBHOOK_AUTH: z.string().optional(),
  TOPGG_WEBHOOK_PORT: z.coerce.number().int().default(8093),

  /** TTS (docs/TTS.md): the speech container (tts-engine/), and where Lavalink fetches clips from the bot's audio server. */
  // Local default 5055: port 5000 is AirPlay on macOS (compose sets the production URL)
  TTS_ENGINE_URL: z.string().default('http://localhost:5055'),
  TTS_AUDIO_URL: z.string().default('http://localhost:8091'),
  TTS_AUDIO_HOST: z.string().default('127.0.0.1'),
  TTS_AUDIO_PORT: z.coerce.number().int().default(8091),

  /**
   * The web dashboard's private API (services/dashboardApi.ts): off unless the secret is set. The same
   * value goes in the website's DASHBOARD_API_SECRET. The port is never published (compose sets the
   * host to 0.0.0.0 inside the private `web` network).
   */
  DASHBOARD_API_SECRET: z.string().min(32, 'DASHBOARD_API_SECRET must be at least 32 characters').optional(),
  DASHBOARD_API_PORT: z.coerce.number().int().default(8094),
  DASHBOARD_API_HOST: z.string().default('127.0.0.1'),
});

export type Env = z.infer<typeof schema>;

function load(): Env {
  const raw = {
    ...process.env,
    DISCORD_TOKEN: process.env.DISCORD_TOKEN ?? process.env.token,
    MONGODB_URI: process.env.MONGODB_URI ?? process.env.MONGODB_SRV,
  };
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  • ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment:\n${problems}`);
  }
  return parsed.data;
}

export const env = load();

/** Servers that development commands are registered to. */
export function devGuildIds(e: Env = env): string[] {
  const raw = e.DEV_GUILD_IDS ?? e.DEV_GUILD_ID ?? '';
  return [...new Set(raw.split(',').map((s) => s.trim()).filter(Boolean))];
}

/** True when running as the test bot rather than the real Oct Bot. */
export function isTestBot(e: Env = env): boolean {
  return e.CLIENT_ID === e.TEST_CLIENT_ID;
}

/** True for hosted (Atlas) connection strings. */
export function isRemoteMongo(uri: string): boolean {
  return uri.startsWith('mongodb+srv://') || uri.includes('.mongodb.net');
}

/**
 * The database the bot should use. Outside production this refuses to touch a hosted
 * database unless ALLOW_LIVE_DB=true, so development can never write to live data.
 */
export function resolveMongoUri(e: Env = env): string {
  if (e.NODE_ENV === 'production') return e.MONGODB_URI;
  if (e.MONGODB_DEV_URI) return e.MONGODB_DEV_URI;
  if (isRemoteMongo(e.MONGODB_URI) && e.ALLOW_LIVE_DB !== 'true') {
    throw new Error(
      'Refusing to use the live database outside production.\n' +
      'Set MONGODB_DEV_URI to a local database, or NODE_ENV=production / ALLOW_LIVE_DB=true if you really mean it.',
    );
  }
  return e.MONGODB_URI;
}
