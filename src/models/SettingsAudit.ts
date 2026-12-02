import { Schema, model } from 'mongoose';

/**
 * Who changed which server setting, from what to what, and when (services/guildSettings.ts), from
 * the web dashboard or from /settings and /levels. Shown to the server's admins on the dashboard
 * ("Recent changes") and posted to its mod-log channel. Kept 180 days (TTL on `at`); no IPs.
 */
const settingsAuditSchema = new Schema(
  {
    guildId: { type: String, required: true },
    userId: { type: String, required: true },
    /** The name shown at the time (the bot can't look members up later without the members intent). */
    userName: { type: String, required: true },
    source: { type: String, enum: ['web', 'discord'], required: true },
    /** The change's key (services/guildSettings.ts), e.g. 'drops.perHour' or 'levels.rewards.add'. */
    key: { type: String, required: true },
    /** For reward roles: the level that changed. */
    level: { type: Number, default: null },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    at: { type: Date, required: true },
  },
  { collection: 'settings_audit', versionKey: false },
);
settingsAuditSchema.index({ guildId: 1, at: -1 });
settingsAuditSchema.index({ at: 1 }, { expireAfterSeconds: 180 * 86_400 });

export const SettingsAudit = model('SettingsAudit', settingsAuditSchema);

/**
 * A data-deletion request (docs/PRIVACY.md, "Your choices"): the server keeps its settings history,
 * but this user's rows no longer say who they were.
 */
export async function anonymiseSettingsHistory(userId: string): Promise<number> {
  const res = await SettingsAudit.updateMany({ userId }, { $set: { userId: 'deleted', userName: 'Deleted user' } });
  return res.modifiedCount;
}

/** A server owner's request to delete the server's records: its whole settings history goes. */
export async function deleteServerSettingsHistory(guildId: string): Promise<number> {
  const res = await SettingsAudit.deleteMany({ guildId });
  return res.deletedCount;
}
