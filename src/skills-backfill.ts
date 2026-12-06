/**
 * Starting skill levels report (services/skillsBackfill.ts), read-only:
 *   node dist/skills-backfill.js --dry-run
 */
import mongoose from 'mongoose';
import { env } from './config/env';
import { computeSkillsSeed } from './services/skillsBackfill';

async function main(): Promise<void> {
  if (!process.argv.includes('--dry-run')) throw new Error('Only --dry-run is supported here; the bot seeds skills itself at startup.');
  await mongoose.connect(env.MONGODB_URI);
  const { report } = await computeSkillsSeed();
  console.log(JSON.stringify(report, null, 2));
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
