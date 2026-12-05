import { STARTER_DONE, STARTER_SKIPPED, STARTER_STEPS, type StarterStep } from '../content/starter';
import { User } from '../models/User';
import { lockedReward } from './antiAlt';
import { apply, type Profile } from './economy';

/**
 * Getting started (content/starter.ts): after a new player's economy command, the next step to do, or the
 * step they just finished with its reward. Veterans skip it. Each step pays once: the step number is
 * checked in the same write that pays it.
 */
export type StarterNote =
  | { kind: 'start'; step: number; next: StarterStep }
  | { kind: 'done'; step: number; reward: StarterStep['reward']; next: StarterStep | null };

type Who = Pick<Profile, '_id' | 'migratedFromV2' | 'onboarding' | 'rewardLock' | 'activity'>;

/** Whether getting started may still show for this profile (cheap check on the profile the router has). */
export function starterOpen(p: Partial<Who> | null | undefined): boolean {
  // Veterans skip it; players who finished the old "First steps" (its crate) count as done
  if (!p || p.migratedFromV2 || p.onboarding?.crateClaimed) return false;
  const step = p.onboarding?.step ?? 0;
  return step >= 0 && step < STARTER_DONE;
}

/**
 * After a command or button: starts the chain on a new player's first economy command, and pays the step
 * `used` completes (the command's name; step 4 needs a purchase, flagged by the shop).
 */
export async function starterAfter(userId: string, used: string, economy: boolean): Promise<StarterNote | null> {
  const p = (await User.findById(userId, { migratedFromV2: 1, onboarding: 1, rewardLock: 1, activity: 1 }).lean()) as Who | null;
  if (!p) return null;
  if (p.migratedFromV2 || p.onboarding?.crateClaimed) {
    if ((p.onboarding?.step ?? 0) === 0) await User.updateOne({ _id: userId, 'onboarding.step': 0 }, { $set: { 'onboarding.step': p.migratedFromV2 ? STARTER_SKIPPED : STARTER_DONE } });
    return null;
  }
  let step = p.onboarding?.step ?? 0;
  if (step < 0 || step >= STARTER_DONE) return null;
  let started = false;
  if (step === 0) {
    if (!economy) return null;
    const res = await User.updateOne({ _id: userId, 'onboarding.step': { $in: [0, null] } }, { $set: { 'onboarding.step': 1 } });
    if (!res.modifiedCount) return null;
    step = 1;
    started = true;
  }
  const current = STARTER_STEPS[step - 1]!;
  const top = used.split(' ')[0];
  const done = current.buy ? !!p.onboarding?.bought : top === current.command;
  if (!done) return started ? { kind: 'start', step, next: current } : null;
  const pay = lockedReward(p, current.reward);
  try {
    await apply(userId, { ...pay, set: { ...pay.set, 'onboarding.step': step + 1, 'onboarding.bought': false }, where: { 'onboarding.step': step } }, { source: 'onboarding', meta: { step } });
  } catch {
    return null; // paid already (another interaction got there first)
  }
  return { kind: 'done', step, reward: current.reward, next: STARTER_STEPS[step] ?? null };
}

/** The shop calls this after a purchase: step 4 is paid on the next interaction (the purchase's own). */
export async function noteStarterPurchase(userId: string): Promise<void> {
  await User.updateOne({ _id: userId, 'onboarding.step': STARTER_STEPS.length }, { $set: { 'onboarding.bought': true } });
}

export async function skipStarter(userId: string): Promise<void> {
  await User.updateOne({ _id: userId, 'onboarding.step': { $gte: 0, $lt: STARTER_DONE } }, { $set: { 'onboarding.step': STARTER_SKIPPED } });
}
