import { baseOfShiny, FIND_EXCLUDED_SOURCES, isBookItem } from '../content/collection';
import { dayNumber } from '../game/streaks';
import mongoose, { type ClientSession, type FlattenMaps } from 'mongoose';
import { User, type UserData } from '../models/User';
import { refreshBoard } from './boardStats';
import { findLegacy, insertImported } from './legacyImport';
import { Transaction } from '../models/Transaction';
import { EconomyError } from '../lib/errors';
import { coins } from '../lib/format';
import { bankCapacity, economyConfig } from '../content/economy';
import { perkEffect } from '../content/prestige';

/**
 * The only place that changes balances or inventories.
 * Every change is one conditional update, so concurrent commands can never overspend,
 * go negative or overfill the bank. Multi-player changes run in a Mongo transaction.
 */

/** A profile as read from the database (maps become plain objects). */
export type Profile = FlattenMaps<UserData> & { _id: string };

export interface Change {
  wallet?: number;
  bank?: number;
  /** itemId → quantity delta */
  items?: Record<string, number>;
  /** Other numeric fields to $inc in the same update (stats, XP, durability). Not logged. */
  inc?: Record<string, number>;
  /** Fields to $set in the same update. */
  set?: Record<string, unknown>;
  /** Fields to $max in the same update. */
  max?: Record<string, number>;
  /** Values to add to array fields (no duplicates). */
  addToSet?: Record<string, unknown[]>;
  /** Extra conditions that must hold, e.g. the tool hasn't changed since we read it. */
  where?: Record<string, unknown>;
}

/** Paths `inc`/`set`/`max`/`where` may not touch, because they bypass the guarded fields above. */
const GUARDED = /^(wallet|bank|inventory)(\.|$)/;

function assertSafePaths(paths: string[]): void {
  for (const path of paths) {
    if (path.includes('$') || GUARDED.test(path)) throw new Error(`Unsafe update path "${path}"`);
  }
}

export interface ApplyOptions {
  source: string;
  meta?: Record<string, unknown>;
  session?: ClientSession;
  /** Log rows as value moving between balances/players rather than being created or destroyed. */
  transfer?: boolean;
  /** Skip writing transaction rows (the caller logs them itself). */
  skipLog?: boolean;
}

const ITEM_ID = /^[a-z0-9_]+$/;
const DUPLICATE_KEY = 11000;

function assertWhole(n: number, label: string): void {
  if (!Number.isSafeInteger(n)) throw new EconomyError('INVALID_AMOUNT', `${label} must be a whole number.`);
}

function assertPositive(n: number, label = 'Amount'): void {
  assertWhole(n, label);
  if (n <= 0) throw new EconomyError('INVALID_AMOUNT', `${label} must be more than zero.`);
}

const BANK_PERKS: string[] = ['deep_pockets', 'deeper_pockets'];

/** Bank capacity computed inside MongoDB, so the cap check is part of the atomic update. */
const bankCapExpr = {
  $floor: {
    $multiply: [
      {
        $add: [
          economyConfig.bank.base,
          { $multiply: [{ $ifNull: ['$account.level', 0] }, economyConfig.bank.perLevel] },
          { $multiply: [{ $ifNull: ['$bankNotes', 0] }, economyConfig.bank.perNote] },
        ],
      },
      // Bank perks from the prestige shop
      { $add: [1, { $multiply: [perkEffect.bankMult, { $size: { $setIntersection: [{ $ifNull: ['$prestige.perks', []] }, BANK_PERKS] } }] }] },
    ],
  },
};


export function bankPerkMult(user: Partial<Pick<Profile, 'prestige'>>): number {
  const owned = user.prestige?.perks ?? [];
  return 1 + perkEffect.bankMult * BANK_PERKS.filter((p) => owned.includes(p)).length;
}

export function capacityOf(user: Pick<Profile, 'account' | 'bankNotes'> & Partial<Pick<Profile, 'prestige'>>): number {
  return bankCapacity(user.account?.level ?? 0, user.bankNotes ?? 0, bankPerkMult(user));
}

function isDuplicateKey(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: number }).code === DUPLICATE_KEY;
}

/**
 * Creates the profile if it doesn't exist: imported from v2 when they played the original bot
 * (services/legacyImport.ts), blank otherwise. One atomic upsert, so concurrent callers can't
 * import twice. Returns true when this call created it.
 */
async function createProfile(userId: string, session?: ClientSession): Promise<boolean> {
  const legacy = await findLegacy(userId, session);
  if (legacy) return insertImported(userId, legacy, session);
  try {
    const res = await User.updateOne({ _id: userId }, { $setOnInsert: { _id: userId } }, { upsert: true, session });
    if (!res.upsertedCount) return false;
  } catch (err) {
    if (!isDuplicateKey(err)) throw err; // another request created it first
    return false;
  }
  await refreshBoard(userId, session);
  return true;
}

/** Creates the profile if it doesn't exist. Safe to call concurrently. */
export async function ensureUser(userId: string, session?: ClientSession): Promise<void> {
  if (await User.exists({ _id: userId }).session(session ?? null)) return;
  await createProfile(userId, session);
}

/**
 * Marks the player active (one write): last active, and the activity record behind the Reach report:
 * first seen, a new day counted once, and the last command or button (`used`, when given).
 */
const touch = (userId: string, used?: string, now = new Date()) => {
  const today = dayNumber(now);
  return User.findOneAndUpdate({ _id: userId }, [{
    $set: {
      lastActiveAt: now,
      'activity.firstSeenAt': { $ifNull: ['$activity.firstSeenAt', now] },
      'activity.daysActive': { $cond: [{ $eq: ['$activity.lastSeenDay', today] }, { $ifNull: ['$activity.daysActive', 0] }, { $add: [{ $ifNull: ['$activity.daysActive', 0] }, 1] }] },
      // On a new day, the day before it (all expressions here read the document as it was)
      'activity.prevSeenDay': { $cond: [{ $eq: ['$activity.lastSeenDay', today] }, '$activity.prevSeenDay', '$activity.lastSeenDay'] },
      'activity.lastSeenDay': today,
      ...(used ? { 'activity.lastCommand': { $literal: used } } : {}),
    },
  }], { new: true, lean: true });
};

/**
 * Loads (creating silently if needed) a profile and marks the user as active.
 * Used by the interaction wrapper for every command and button press.
 */
export async function loadProfile(userId: string, used?: string): Promise<Profile> {
  return (await loadProfileDetailed(userId, used)).profile;
}

/** Like loadProfile, but also says whether the profile was just created (a brand-new player). */
export async function loadProfileDetailed(userId: string, used?: string): Promise<{ profile: Profile; created: boolean }> {
  let user: Profile | null = await touch(userId, used);
  let created = false;
  if (!user) {
    created = await createProfile(userId);
    user = await touch(userId, used);
  }
  if (!user) throw new EconomyError('NO_PROFILE', 'Could not load your profile.');
  return { profile: user, created };
}

export async function getProfile(userId: string, session?: ClientSession): Promise<Profile> {
  await ensureUser(userId, session);
  const user = await User.findById(userId, null, { session, lean: true });
  if (!user) throw new EconomyError('NO_PROFILE', 'Profile not found.');
  return user;
}

/** Works out which guard made a conditional update fail, for a helpful error message. */
async function explainFailure(userId: string, change: Change, session?: ClientSession): Promise<EconomyError> {
  const user: Profile | null = await User.findById(userId, null, { session, lean: true });
  if (!user) return new EconomyError('NO_PROFILE', 'Profile not found.');

  if (change.wallet && change.wallet < 0 && user.wallet < -change.wallet) {
    return new EconomyError('INSUFFICIENT_WALLET', `You need ${coins(-change.wallet)} in your wallet but only have ${coins(user.wallet)}.`);
  }
  if (change.bank && change.bank < 0 && user.bank < -change.bank) {
    return new EconomyError('INSUFFICIENT_BANK', `You need ${coins(-change.bank)} in your bank but only have ${coins(user.bank)}.`);
  }
  if (change.bank && change.bank > 0) {
    const cap = capacityOf(user);
    if (user.bank + change.bank > cap) {
      return new EconomyError('BANK_FULL', `Your bank can only hold ${coins(cap)} (it has ${coins(user.bank)}). Level up or use a bank note to raise the limit.`);
    }
  }
  const inventory: Record<string, number> = user.inventory ?? {};
  for (const [itemId, qty] of Object.entries(change.items ?? {})) {
    if (qty < 0 && (inventory[itemId] ?? 0) < -qty) {
      return new EconomyError('INSUFFICIENT_ITEMS', `You need ${-qty}× \`${itemId}\` but only have ${inventory[itemId] ?? 0}.`);
    }
  }
  // Nothing obviously wrong: something changed between the update and this check.
  return new EconomyError('CONFLICT', 'That changed while it was happening. Try again.');
}

/**
 * Applies a change to one user atomically. Throws EconomyError (and changes nothing) if any
 * part of it can't be afforded. Returns the updated profile.
 */
export async function apply(userId: string, change: Change, opts: ApplyOptions): Promise<Profile> {
  const filter: Record<string, unknown> = { _id: userId };
  const inc: Record<string, number> = {};
  const rows: { kind: 'wallet' | 'bank' | 'item'; itemId?: string; delta: number }[] = [];

  if (change.wallet) {
    assertWhole(change.wallet, 'Wallet change');
    inc.wallet = change.wallet;
    if (change.wallet < 0) filter.wallet = { $gte: -change.wallet };
    rows.push({ kind: 'wallet', delta: change.wallet });
  }
  if (change.bank) {
    assertWhole(change.bank, 'Bank change');
    inc.bank = change.bank;
    if (change.bank < 0) filter.bank = { $gte: -change.bank };
    else filter.$expr = { $lte: [{ $add: ['$bank', change.bank] }, bankCapExpr] };
    rows.push({ kind: 'bank', delta: change.bank });
  }
  const zeroed: string[] = [];
  for (const [itemId, qty] of Object.entries(change.items ?? {})) {
    if (!ITEM_ID.test(itemId)) throw new Error(`Invalid item id "${itemId}"`);
    assertWhole(qty, 'Item quantity');
    if (qty === 0) continue;
    const path = `inventory.${itemId}`;
    inc[path] = qty;
    if (qty < 0) {
      filter[path] = { $gte: -qty };
      zeroed.push(path);
    }
    rows.push({ kind: 'item', itemId, delta: qty });
  }

  assertSafePaths([
    ...Object.keys(change.inc ?? {}),
    ...Object.keys(change.set ?? {}),
    ...Object.keys(change.max ?? {}),
    ...Object.keys(change.addToSet ?? {}),
    ...Object.keys(change.where ?? {}),
  ]);
  for (const [path, value] of Object.entries(change.inc ?? {})) {
    assertWhole(value, path);
    if (value !== 0) inc[path] = value;
  }
  Object.assign(filter, change.where);

  const update: Record<string, unknown> = {};
  if (Object.keys(inc).length) update.$inc = inc;
  if (change.set && Object.keys(change.set).length) update.$set = change.set;
  if (change.max && Object.keys(change.max).length) update.$max = change.max;
  const addToSet = Object.entries(change.addToSet ?? {}).filter(([, values]) => values.length);
  // Collection book: items you got yourself count as found (content/collection.ts), in the same update
  if (!opts.transfer && !FIND_EXCLUDED_SOURCES.has(opts.source)) {
    const found = new Set<string>();
    const shiny = new Set<string>();
    for (const r of rows) {
      if (r.kind !== 'item' || r.delta <= 0) continue;
      const base = baseOfShiny(r.itemId!);
      if (base) {
        found.add(base);
        shiny.add(base);
      } else if (isBookItem(r.itemId!)) found.add(r.itemId!);
    }
    if (found.size) addToSet.push(['book.found', [...found]]);
    if (shiny.size) addToSet.push(['book.shiny', [...shiny]]);
  }
  if (addToSet.length) update.$addToSet = Object.fromEntries(addToSet.map(([path, values]) => [path, { $each: values }]));

  await ensureUser(userId, opts.session);
  if (Object.keys(update).length === 0) return getProfile(userId, opts.session);

  const updated = await User.findOneAndUpdate(filter, update, { new: true, session: opts.session, lean: true });
  if (!updated) throw await explainFailure(userId, change, opts.session);

  // Remove items that reached zero so inventories stay tidy
  for (const path of zeroed) {
    await User.updateOne({ _id: userId, [path]: 0 }, { $unset: { [path]: '' } }, { session: opts.session });
  }

  if (!opts.skipLog && rows.length) {
    await Transaction.insertMany(
      rows.map((r) => ({ ...r, userId, source: opts.source, meta: opts.meta, transfer: opts.transfer ?? false })),
      { session: opts.session },
    );
  }
  // Keep the stored leaderboard values in step with this change
  await refreshBoard(userId, opts.session);
  return updated;
}

/** Runs `fn` in a Mongo transaction; everything inside commits or rolls back together. */
export async function inTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result: T | undefined;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result as T;
  } finally {
    await session.endSession();
  }
}

export async function addCoins(userId: string, amount: number, opts: ApplyOptions): Promise<Profile> {
  assertPositive(amount);
  return apply(userId, { wallet: amount }, opts);
}

export async function removeCoins(userId: string, amount: number, opts: ApplyOptions): Promise<Profile> {
  assertPositive(amount);
  return apply(userId, { wallet: -amount }, opts);
}

export async function addItem(userId: string, itemId: string, qty: number, opts: ApplyOptions): Promise<Profile> {
  assertPositive(qty, 'Quantity');
  return apply(userId, { items: { [itemId]: qty } }, opts);
}

export async function removeItem(userId: string, itemId: string, qty: number, opts: ApplyOptions): Promise<Profile> {
  assertPositive(qty, 'Quantity');
  return apply(userId, { items: { [itemId]: -qty } }, opts);
}

type BankRequest = number | 'all';

/** Moves coins wallet → bank, up to the bank's capacity. `all` deposits as much as fits. */
export async function deposit(userId: string, request: BankRequest): Promise<{ amount: number; profile: Profile }> {
  for (let attempt = 0; ; attempt++) {
    const user = await getProfile(userId);
    const room = capacityOf(user) - user.bank;
    const amount = request === 'all' ? Math.min(user.wallet, room) : request;
    if (request === 'all' && user.wallet <= 0) throw new EconomyError('INSUFFICIENT_WALLET', 'Your wallet is empty.');
    if (request === 'all' && room <= 0) throw new EconomyError('BANK_FULL', `Your bank is full (${coins(capacityOf(user))}).`);
    assertPositive(amount);
    try {
      const profile = await apply(userId, { wallet: -amount, bank: amount }, { source: 'bank.deposit', transfer: true });
      return { amount, profile };
    } catch (err) {
      // With `all` the balance may have changed underneath us; recompute and retry
      if (request !== 'all' || !(err instanceof EconomyError) || attempt >= 2) throw err;
    }
  }
}

/** Moves coins bank → wallet. `all` withdraws everything. */
export async function withdraw(userId: string, request: BankRequest): Promise<{ amount: number; profile: Profile }> {
  for (let attempt = 0; ; attempt++) {
    const user = await getProfile(userId);
    const amount = request === 'all' ? user.bank : request;
    if (request === 'all' && user.bank <= 0) throw new EconomyError('INSUFFICIENT_BANK', 'Your bank is empty.');
    assertPositive(amount);
    try {
      const profile = await apply(userId, { wallet: amount, bank: -amount }, { source: 'bank.withdraw', transfer: true });
      return { amount, profile };
    } catch (err) {
      if (request !== 'all' || !(err instanceof EconomyError) || attempt >= 2) throw err;
    }
  }
}

export interface TransferResult {
  sent: number;
  received: number;
  tax: number;
}

/**
 * Sends wallet coins from one player to another, with an optional tax that is destroyed.
 * Both sides commit together or not at all.
 */
export async function transfer(
  fromId: string,
  toId: string,
  amount: number,
  opts: { source: string; taxRate?: number; meta?: Record<string, unknown>; inside?: (session: ClientSession) => Promise<void> },
): Promise<TransferResult> {
  assertPositive(amount);
  if (fromId === toId) throw new EconomyError('SELF_TRANSFER', "You can't send coins to yourself.");
  const tax = Math.floor(amount * (opts.taxRate ?? 0));
  const received = amount - tax;

  await inTransaction(async (session) => {
    await apply(fromId, { wallet: -amount }, { source: opts.source, session, skipLog: true });
    if (received > 0) await apply(toId, { wallet: received }, { source: opts.source, session, skipLog: true });
    // Extra checks that must commit (or fail) with the transfer, e.g. the daily giving limit
    await opts.inside?.(session);

    const meta = { ...opts.meta, from: fromId, to: toId };
    const rows = [
      { userId: fromId, kind: 'wallet', delta: -received, source: opts.source, transfer: true, meta },
      { userId: toId, kind: 'wallet', delta: received, source: opts.source, transfer: true, meta },
    ];
    if (tax > 0) rows.push({ userId: fromId, kind: 'wallet', delta: -tax, source: `${opts.source}.tax`, transfer: false, meta });
    await Transaction.insertMany(rows.filter((r) => r.delta !== 0), { session });
  });

  return { sent: amount, received, tax };
}

export interface Settlement {
  userId: string;
  change: Change;
  /** Overrides the shared source for this player's rows. */
  source?: string;
  transfer?: boolean;
}

/**
 * Applies several players' changes in one transaction (trades, duels, heist payouts, robberies).
 * If any player can't afford their part, nothing happens.
 */
export async function settle(entries: Settlement[], opts: { source: string; meta?: Record<string, unknown> }): Promise<Profile[]> {
  return inTransaction(async (session) => {
    const results: Profile[] = [];
    for (const entry of entries) {
      results.push(await apply(entry.userId, entry.change, {
        source: entry.source ?? opts.source,
        meta: opts.meta,
        transfer: entry.transfer,
        session,
      }));
    }
    return results;
  });
}
