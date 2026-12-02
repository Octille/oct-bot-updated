import type { Client } from 'discord.js';
import { env } from '../config/env';
import { voteRules } from '../content/votes';
import { logError } from '../lib/logger';
import { TOPGG_API } from '../services/votes';
import type { Job } from './index';

/**
 * Posts the server count to top.gg (shown on the bot's page). Only the real bot posts: the test bot
 * may have the token too, and its count would overwrite the real one.
 */
export async function postServerCount(client: Client<true>): Promise<void> {
  if (!env.TOPGG_TOKEN || client.user.id !== voteRules.botId) return;
  try {
    // top.gg v1: the token belongs to the project, so no bot id in the path
    const res = await fetch(`${TOPGG_API}/projects/@me/metrics`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${env.TOPGG_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ server_count: client.guilds.cache.size }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) logError('topgg stats', new Error(`top.gg answered ${res.status}`));
  } catch (err) {
    logError('topgg stats', err);
  }
}

/** Every 30 minutes (and once at startup, from the ready event). */
export const topggStatsJob: Job = {
  name: 'topgg-stats',
  schedule: '*/30 * * * *',
  run: postServerCount,
};
