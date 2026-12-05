/**
 * Getting started (docs/ECONOMY-REWORK.md 13.3): four steps for a new player, each paid once. Coins and the
 * crate are locked from /give, /gift, /trade and duels for 7 days (or 3 active days): services/antiAlt.ts.
 * About ₪9,000 in all, which buys the Wooden Pickaxe with room to spare.
 */
export interface StarterStep {
  /** The command that completes it (step 4: buying anything in the shop). */
  command: string;
  /** What the hint asks for. */
  ask: string;
  reward: { wallet?: number; items?: Record<string, number> };
  /** Step 4 is done by a purchase, not by opening /shop. */
  buy?: boolean;
}

export const STARTER_STEPS: readonly StarterStep[] = [
  { command: 'work', ask: 'Do a shift with `/work` for your first coins.', reward: { wallet: 1_000 } },
  { command: 'fish', ask: 'Cast a line with `/fish`: every catch sells, and fills your fishdex.', reward: { wallet: 1_500 } },
  { command: 'daily', ask: 'Claim `/daily`: it grows every day you come back.', reward: { items: { crate_common: 1 } } },
  { command: 'shop', ask: 'Open `/shop` and buy anything (a pickaxe makes `/mine` pay more).', reward: { wallet: 2_000 }, buy: true },
];

/** onboarding.step values: 0 not started, 1–4 waiting for that step, DONE finished, SKIPPED skipped or not for this player. */
export const STARTER_DONE = STARTER_STEPS.length + 1;
export const STARTER_SKIPPED = -1;
