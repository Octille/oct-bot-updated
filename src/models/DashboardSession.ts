import { Schema, model } from 'mongoose';

/**
 * Web dashboard sessions (services/dashboardApi.ts). The website keeps a random token in a cookie and
 * sends only its SHA-256 hash, which is the _id here, so this collection alone can't sign anyone in.
 * No Discord tokens are stored. MongoDB deletes each session at `expiresAt` (TTL index); the 24-hour
 * idle limit is checked on lookup.
 */
const dashboardSessionSchema = new Schema(
  {
    _id: { type: String, required: true }, // sha256(cookie token), hex
    userId: { type: String, required: true, index: true },
    username: { type: String, required: true },
    /** The Discord @handle (the account menu shows it under the name). */
    handle: { type: String, default: null },
    avatar: { type: String, default: null },
    /** Servers where the user could manage at login (Discord's list). Only candidates: every request re-checks live. */
    guildIds: { type: [String], default: [] },
    /** Names and icons of those servers (for "Add OctBot" cards on the ones without it). */
    managed: [{ id: { type: String, required: true }, name: { type: String, required: true }, icon: { type: String, default: null }, _id: false }],
    /** The user's other servers that OctBot was also in at login (music-only servers): IDs only. */
    sharedIds: { type: [String], default: [] },
    csrf: { type: String, required: true },
    lastSeenAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
  },
  { collection: 'dashboard_sessions', timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
dashboardSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const DashboardSession = model('DashboardSession', dashboardSessionSchema);
