/**
 * Collection book backfill report (services/bookBackfill.ts), read-only:
 *   node dist/book-backfill.js --dry-run
 * Prints how many players would have rewards due, the total coins and the top 5 payouts.
 */
import mongoose from 'mongoose';
import { env } from './config/env';
import { computeBookBackfill } from './services/bookBackfill';

async function main(): Promise<void> {
  if (!process.argv.includes('--dry-run')) throw new Error('Only --dry-run is supported here; the bot runs the backfill itself at startup.');
  await mongoose.connect(env.MONGODB_URI);
  const { report } = await computeBookBackfill();
  console.log(JSON.stringify(report, null, 2));
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
