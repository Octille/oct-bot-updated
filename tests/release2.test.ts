import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { ChannelType, PermissionsBitField, type Guild } from 'discord.js';
import { useTestDatabase } from './helpers/db';
import { User } from '../src/models/User';
import { GuildSettings } from '../src/models/GuildSettings';
import * as eco from '../src/services/economy';
import { assertRewardsUnlocked, lockedReward, lockedRewards } from '../src/services/antiAlt';
import { giveCoins } from '../src/services/trade';
import { chestDue, claimChest, offerChest } from '../src/services/welcomeBack';
import { xpMultiplier } from '../src/services/progression';
import { welcomeChannel, welcomeServer, serverWelcomeMessage } from '../src/services/serverWelcome';
import { dayNumber } from '../src/game/streaks';
import { economyConfig } from '../src/content/economy';
import { env } from '../src/config/env';

const DAY = 86_400_000;
// Discord IDs from 2016: old enough for the anti-alt rules
const A = '180000000000000001';
const B = '180000000000000002';
const C = '180000000000000003';
const user = (id: string) => User.findById(id).lean();

/** An existing, old-enough profile (3+ days, level high enough to send coins). */
async function veteranish(id: string, extra: Record<string, unknown> = {}) {
  await eco.loadProfile(id);
  await User.collection.updateOne({ _id: id as never }, { $set: { createdAt: new Date(Date.now() - 30 * DAY), 'account.xp': 50_000, 'account.level': 20, ...extra } });
}

describe('reward lock', () => {
  useTestDatabase();

  it('ends after 7 days or 3 active days', () => {
    const now = new Date();
    const p = { rewardLock: { coins: 1000, items: { crate_common: 1 }, until: new Date(now.getTime() + DAY) }, activity: { daysActive: 1 } } as never;
    expect(lockedRewards(p, now)).toMatchObject({ coins: 1000, items: { crate_common: 1 } });
    expect(lockedRewards({ ...(p as object), activity: { daysActive: 3 } } as never, now).coins).toBe(0);
    expect(lockedRewards(p, new Date(now.getTime() + 2 * DAY)).coins).toBe(0);
    // A new reward adds to what's still locked and restarts the 7 days
    const pay = lockedReward(p, { wallet: 500, items: { crate_common: 1 } }, now);
    expect(pay.set).toMatchObject({ 'rewardLock.coins': 1500, 'rewardLock.items': { crate_common: 2 } });
  });

  it('only the locked part is held back: the rest can be sent', () => {
    const p = { wallet: 3000, bank: 0, inventory: { crate_common: 2 }, rewardLock: { coins: 1000, items: { crate_common: 1 }, until: new Date(Date.now() + DAY) }, activity: { daysActive: 1 } } as never;
    expect(() => assertRewardsUnlocked(p, { coins: 2000 })).not.toThrow();
    expect(() => assertRewardsUnlocked(p, { coins: 2001 })).toThrow('starter rewards');
    expect(() => assertRewardsUnlocked(p, { items: { crate_common: 1 } })).not.toThrow();
    expect(() => assertRewardsUnlocked(p, { items: { crate_common: 2 } })).toThrow('starter reward');
  });

  it('/give refuses locked coins', async () => {
    await veteranish(A, { wallet: 1500, rewardLock: { coins: 1000, items: {}, until: new Date(Date.now() + DAY) } });
    await veteranish(B);
    await expect(giveCoins(A, B, 1000)).rejects.toThrow('starter rewards');
    await giveCoins(A, B, 500);
    expect((await user(B))!.wallet).toBeGreaterThan(economyConfig.startingWallet);
  });
});

describe('welcome back', () => {
  useTestDatabase();
  const today = dayNumber(new Date());
  const seen = (prev: number) => ({ lastSeenDay: today, prevSeenDay: prev, daysActive: 5 });
  const base = { _id: A, createdAt: new Date(Date.now() - 100 * DAY), migratedFromV2: false } as const;

  it('offers a chest by days away, not after a short break, not twice in 14 days, not to alts', () => {
    expect(chestDue({ ...base, activity: seen(today - 2) } as never)).toBeNull();
    expect(chestDue({ ...base, activity: seen(today - 3) } as never)?.tier).toBe('common');
    expect(chestDue({ ...base, activity: seen(today - 10) } as never)?.tier).toBe('rare');
    expect(chestDue({ ...base, activity: seen(today - 45) } as never)).toMatchObject({ tier: 'epic', daysAway: 45 });
    expect(chestDue({ ...base, activity: seen(today - 45), welcomeBack: { lastChestAt: new Date(Date.now() - 5 * DAY) } } as never)).toBeNull();
    expect(chestDue({ ...base, activity: seen(today - 45), welcomeBack: { offeredDay: today } } as never)).toBeNull();
    // A brand-new profile is blocked by the anti-alt rules (the real thresholds, whatever .env says)
    const saved = { d: env.ANTI_ALT_DISCORD_DAYS, p: env.ANTI_ALT_PROFILE_DAYS };
    Object.assign(env, { ANTI_ALT_DISCORD_DAYS: undefined, ANTI_ALT_PROFILE_DAYS: undefined });
    expect(chestDue({ ...base, createdAt: new Date(), activity: seen(today - 45) } as never)).toBeNull();
    Object.assign(env, { ANTI_ALT_DISCORD_DAYS: saved.d, ANTI_ALT_PROFILE_DAYS: saved.p });
    // Veterans: on their first visit, once ever
    expect(chestDue({ ...base, migratedFromV2: true } as never)?.tier).toBe('veteran');
    expect(chestDue({ ...base, migratedFromV2: true, welcomeBack: { veteranChest: true }, activity: seen(today - 1) } as never)).toBeNull();
  });

  it('the veteran chest pays once, unlocked, with +25% XP for 3 days', async () => {
    await veteranish(C, { migratedFromV2: true });
    expect(await offerChest(C, { tier: 'veteran', daysAway: null })).toBe(true);
    expect(await offerChest(C, { tier: 'veteran', daysAway: null })).toBe(false);
    const claims = await Promise.allSettled([claimChest(C), claimChest(C), claimChest(C)]);
    expect(claims.filter((c) => c.status === 'fulfilled')).toHaveLength(1);
    const p = (await user(C))!;
    expect(p.inventory).toMatchObject({ crate_epic: 1 });
    expect(p.welcomeBack?.veteranChest).toBe(true);
    expect(lockedRewards(p as never).coins).toBe(0);
    expect(xpMultiplier(p as never)).toBeCloseTo(1.25);
  });

  it('other chests are locked like starter rewards', async () => {
    await veteranish(A);
    await offerChest(A, { tier: 'rare', daysAway: 10 });
    await claimChest(A);
    const p = (await user(A))!;
    expect(p.inventory).toMatchObject({ crate_rare: 1, streak_freeze: 1 });
    expect(lockedRewards(p as never)).toMatchObject({ coins: 15_000, items: { crate_rare: 1, streak_freeze: 1 } });
  });

  it('a profile remembers the day it was last seen before today', async () => {
    await eco.loadProfile(B);
    await User.updateOne({ _id: B }, { $set: { 'activity.lastSeenDay': today - 6 } });
    await eco.loadProfileDetailed(B, 'play');
    expect((await user(B))!.activity).toMatchObject({ lastSeenDay: today, prevSeenDay: today - 6 });
    await eco.loadProfileDetailed(B, 'play');
    expect((await user(B))!.activity?.prevSeenDay).toBe(today - 6);
  });
});

describe('server welcome', () => {
  useTestDatabase();
  const can = new PermissionsBitField(['ViewChannel', 'SendMessages', 'EmbedLinks']);
  const cannot = new PermissionsBitField(['ViewChannel']);
  function fakeGuild(id: string, opts: { system?: boolean } = {}) {
    const sent: unknown[] = [];
    const chan = (cid: string, pos: number, perms: PermissionsBitField) => ({ id: cid, type: ChannelType.GuildText, rawPosition: pos, permissionsFor: () => perms, send: async (m: unknown) => void sent.push(m) });
    const general = chan('c2', 1, can);
    const rules = chan('c1', 0, cannot);
    const guild = {
      id, members: { me: {} }, systemChannel: opts.system ? chan('sys', 5, can) : null,
      channels: { cache: new Map([['c1', rules], ['c2', general]]) },
      roles: { cache: new Map() },
    };
    return { guild: guild as unknown as Guild, sent };
  }

  it('picks the system channel, else the first channel it can post in', () => {
    expect(welcomeChannel(fakeGuild('g1', { system: true }).guild)?.id).toBe('sys');
    expect(welcomeChannel(fakeGuild('g1').guild)?.id).toBe('c2');
  });

  it('posts once per server ever, with no pings, the checklist and both buttons', async () => {
    const { guild, sent } = fakeGuild('190000000000000001');
    await welcomeServer(guild);
    await welcomeServer(guild);
    expect(sent).toHaveLength(1);
    const msg = sent[0] as ReturnType<typeof serverWelcomeMessage>;
    expect(msg.allowedMentions).toEqual({ parse: [] });
    const text = JSON.stringify(msg.embeds[0]!.toJSON());
    expect(text).toContain('/menu');
    expect(text).toContain('Setup checklist');
    const buttons = msg.components[0]!.toJSON().components as { label?: string }[];
    expect(buttons.map((b) => b.label)).toEqual(['Open dashboard', 'Setup in Discord']);
    expect((await GuildSettings.findById('190000000000000001').lean())?.welcomedAt).toBeInstanceOf(Date);
  });
});
