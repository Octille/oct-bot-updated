import { Schema, model } from 'mongoose';

/**
 * How many karaoke songs earned a member XP today in a server (music/karaokeLive.ts; at most
 * karaokeRules.rewardsPerDay). Only the IDs, the UTC day and the count: no song, score or name.
 * MongoDB deletes each record when its day is over (TTL on expiresAt). Data requests:
 * src/tools/karaoke-rewards.ts (docs/DEPLOY.md, "Data requests").
 */
const karaokeRewardSchema = new Schema(
  {
    guildId: { type: String, required: true },
    userId: { type: String, required: true, index: true },
    day: { type: String, required: true }, // UTC, "2026-12-04"
    count: { type: Number, required: true, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { collection: 'karaoke_rewards', versionKey: false },
);
karaokeRewardSchema.index({ guildId: 1, userId: 1, day: 1 }, { unique: true });
karaokeRewardSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const KaraokeReward = model('KaraokeReward', karaokeRewardSchema);
