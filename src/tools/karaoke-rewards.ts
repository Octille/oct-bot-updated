/**
 * Data requests for karaoke XP records (models/KaraokeReward.ts; docs/PRIVACY.md, "Your choices";
 * docs/DEPLOY.md, "Data requests"). Records also delete themselves when their UTC day ends.
 * On the VM:
 *   docker compose exec -T bot node dist/tools/karaoke-rewards.js export user <discord user id>     print them as JSON
 *   docker compose exec -T bot node dist/tools/karaoke-rewards.js delete user <discord user id>
 *   docker compose exec -T bot node dist/tools/karaoke-rewards.js delete server <discord server id>
 */
import mongoose from 'mongoose';
import { connectDatabase } from '../db';
import { KaraokeReward } from '../models/KaraokeReward';

/** A user's records, as handed over for a data request. */
export async function exportKaraokeRewards(userId: string) {
  return KaraokeReward.find({ userId }, { _id: 0, guildId: 1, day: 1, count: 1 }).lean();
}

export async function deleteKaraokeRewards(by: 'user' | 'server', id: string): Promise<number> {
  return (await KaraokeReward.deleteMany(by === 'user' ? { userId: id } : { guildId: id })).deletedCount;
}

async function main(): Promise<void> {
  const [action, by, id] = process.argv.slice(2);
  const ok = (action === 'export' && by === 'user') || (action === 'delete' && (by === 'user' || by === 'server'));
  if (!ok || !id || !/^\d{17,20}$/.test(id)) {
    console.error('Usage: node dist/tools/karaoke-rewards.js export user <user id> | delete user <user id> | delete server <server id>');
    process.exit(2);
  }
  await connectDatabase();
  if (action === 'export') console.log(JSON.stringify(await exportKaraokeRewards(id), null, 2));
  else console.log(`Deleted ${await deleteKaraokeRewards(by as 'user' | 'server', id)} karaoke record(s).`);
  await mongoose.disconnect();
}

// Only when run as a script (tests import the functions)
if (require.main === module) {
  main().catch((err) => {
    console.error('Failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
