import { readFileSync, statfsSync, writeFileSync } from 'node:fs';
import { Status, type Client } from 'discord.js';
import { env } from '../config/env';
import { logError, logInfo } from '../lib/logger';
import { youtubeTrouble } from '../music/youtube';

/**
 * Health and alerts (PLAN.md §13.4). `/health` (on the audio and webhook servers) says whether the bot
 * is connected to Discord: the Docker health check and an external uptime monitor read it. Alerts go
 * to ALERT_WEBHOOK_URL (a Discord webhook): disconnected for 2+ minutes (and back), a failed start,
 * and a crash loop.
 */
export const monitorRules = {
  disconnectAlertMs: 2 * 60_000,
  checkEveryMs: 15_000,
  /** This many starts within the window is a crash loop. */
  crashStarts: 3,
  crashWindowMs: 15 * 60_000,
  /** Kept in the container's own filesystem: survives Docker's restarts, reset when it's recreated. */
  startsFile: '/tmp/octbot-starts.json',
} as const;

let getClient: (() => Client | undefined) | null = null;

/** Where /health looks. */
export function setHealthSource(source: () => Client | undefined): void {
  getClient = source;
}

/** Connected to Discord and ready. */
export function healthy(client = getClient?.()): boolean {
  return !!client?.isReady() && client.ws.status === Status.Ready;
}

/** The /health answer: 200 when connected, 503 otherwise. */
export function healthResponse(): { status: number; body: string } {
  const client = getClient?.();
  if (!healthy(client)) return { status: 503, body: 'not connected to Discord' };
  // Still up (200): music falls back to SoundCloud, but an uptime monitor can look for this text
  const yt = youtubeTrouble() ? ' · YouTube is having trouble' : '';
  const disk = lowDisk !== null ? ` · low disk: ${lowDisk.toFixed(1)} GB free` : '';
  return { status: 200, body: `ok ${client!.guilds.cache.size} servers, ping ${client!.ws.ping}ms${yt}${disk}` };
}

/** Posts an alert to ALERT_WEBHOOK_URL (if set). Never throws. */
export async function alert(text: string): Promise<void> {
  logInfo('alert', text);
  if (!env.ALERT_WEBHOOK_URL) return;
  try {
    await fetch(env.ALERT_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'OctBot monitor', content: text.slice(0, 1900), allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    logError('alert webhook', err);
  }
}

/** The disconnect watcher's state, pure so it can be tested: what to say (if anything) after a check. */
export class DisconnectWatch {
  private downSince: number | null = null;
  private alerted = false;
  check(connected: boolean, now = Date.now()): string | null {
    if (connected) {
      const was = this.downSince;
      const said = this.alerted;
      this.downSince = null;
      this.alerted = false;
      return said && was !== null ? `✅ OctBot is connected to Discord again (was down for ${Math.round((now - was) / 60_000)} min).` : null;
    }
    this.downSince ??= now;
    if (!this.alerted && now - this.downSince >= monitorRules.disconnectAlertMs) {
      this.alerted = true;
      return `⚠️ OctBot has been disconnected from Discord for ${Math.round((now - this.downSince) / 60_000)} minutes.`;
    }
    return null;
  }
}

/** Free GB on the server's disk while it's under LOW_DISK_GB (shown in /health), else null. */
let lowDisk: number | null = null;
const LOW_DISK_GB = 2;

/** Free space on the disk holding `path` (the container's disk is the VM's), in GB; null when unknown. */
export function freeDiskGb(path = '/'): number | null {
  try {
    const s = statfsSync(path);
    return (s.bavail * s.bsize) / 1024 ** 3;
  } catch {
    return null;
  }
}

/**
 * Notes when free disk drops under LOW_DISK_GB (TTS voices and Docker images share the VM's disk):
 * once when it happens (log and alert), again only after it recovered. Returns the new state.
 */
export function checkDisk(free: number | null, wasLow: boolean): boolean {
  const low = free !== null && free < LOW_DISK_GB;
  lowDisk = low ? free : null;
  if (low && !wasLow) void alert(`Low disk space on the server: ${free!.toFixed(1)} GB free (under ${LOW_DISK_GB} GB).`);
  return low;
}

export function startDiskWatch(): void {
  let low = checkDisk(freeDiskGb(), false);
  setInterval(() => (low = checkDisk(freeDiskGb(), low)), 30 * 60_000).unref();
}

/** Checks the connection every 15 s once the bot first logged in. */
export function startDisconnectWatch(): void {
  const watch = new DisconnectWatch();
  let seenReady = false;
  setInterval(() => {
    const ok = healthy();
    seenReady ||= ok;
    if (!seenReady) return; // still starting up
    const msg = watch.check(ok);
    if (msg) void alert(msg);
  }, monitorRules.checkEveryMs).unref();
}

/** Recent start times plus this one; returns how many fall in the crash window. Pure apart from the file. */
export function noteStart(now = Date.now(), file: string = monitorRules.startsFile): number {
  let starts: number[] = [];
  try {
    starts = (JSON.parse(readFileSync(file, 'utf8')) as number[]).filter((t) => now - t < monitorRules.crashWindowMs);
  } catch {
    // First start in this container
  }
  starts.push(now);
  try {
    writeFileSync(file, JSON.stringify(starts));
  } catch (err) {
    logError('monitor starts file', err);
  }
  return starts.length;
}

/** At startup: alert when the bot keeps restarting (Docker restarts it after each crash). */
export function checkCrashLoop(): void {
  const n = noteStart();
  if (n >= monitorRules.crashStarts) void alert(`🔁 OctBot has started ${n} times in the last ${monitorRules.crashWindowMs / 60_000} minutes: it may be crashing. Check \`docker compose logs --since 30m bot\`.`);
}
