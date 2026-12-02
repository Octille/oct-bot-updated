/**
 * Data requests for the settings history (docs/PRIVACY.md, "Your choices"; docs/DEPLOY.md, "Data requests").
 * On the VM:
 *   docker compose exec -T bot node dist/tools/settings-history.js user <discord user id>     anonymise their rows
 *   docker compose exec -T bot node dist/tools/settings-history.js server <discord server id> delete the server's rows
 */
import mongoose from 'mongoose';
import { connectDatabase } from '../db';
import { anonymiseSettingsHistory, deleteServerSettingsHistory } from '../models/SettingsAudit';

async function main(): Promise<void> {
  const [what, id] = process.argv.slice(2);
  if ((what !== 'user' && what !== 'server') || !id || !/^\d{17,20}$/.test(id)) {
    console.error('Usage: node dist/tools/settings-history.js user <user id> | server <server id>');
    process.exit(2);
  }
  await connectDatabase();
  if (what === 'user') console.log(`Anonymised ${await anonymiseSettingsHistory(id)} settings-history row(s) for that user.`);
  else console.log(`Deleted ${await deleteServerSettingsHistory(id)} settings-history row(s) for that server.`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
