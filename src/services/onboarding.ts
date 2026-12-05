import { STARTER_DONE, STARTER_STEPS } from '../content/starter';
import type { Profile } from './economy';
import { starterOpen } from './starter';

/**
 * The menu's "Getting started" card (ui/screens/hub.ts): the steps of content/starter.ts and which are done.
 * Each step pays when it's done (services/starter.ts); there's no crate at the end any more.
 */
export interface Step {
  label: string;
  done: boolean;
  /** Where to go to do it: an activity or a menu screen. */
  target: { activity: 'daily' | 'work' | 'fish' } | { screen: string };
}

const LABELS: Record<string, { label: string; target: Step['target'] }> = {
  work: { label: 'Work a shift', target: { activity: 'work' } },
  fish: { label: 'Go fishing', target: { activity: 'fish' } },
  daily: { label: 'Claim your daily reward', target: { activity: 'daily' } },
  shop: { label: 'Buy something in the shop', target: { screen: 'shop' } },
};

export function firstSteps(profile: Profile): Step[] {
  const step = profile.onboarding?.step ?? 0;
  return STARTER_STEPS.map((s, i) => ({ ...LABELS[s.command]!, done: step >= STARTER_DONE || i + 1 < step }));
}

/** The card shows while getting started is open (new players; not veterans, not once finished or skipped). */
export function onboardingVisible(profile: Profile): boolean {
  return starterOpen(profile);
}
