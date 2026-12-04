import { Schema, model } from 'mongoose';

/**
 * A short-lived copy of a server's music player, so music carries on through a restart
 * (music/snapshot.ts): the queue, recently played, who added each song (IDs), the voice and text
 * channel, the panel message, and during karaoke the singer line and scores. No lyrics, messages or
 * searches. Deleted when the music stops or OctBot leaves; MongoDB also deletes it an hour after its
 * last save (TTL on expiresAt, refreshed on every save). `_id` is the server ID; `lavalink-session`
 * keeps the Lavalink session to resume.
 */
const playerSnapshotSchema = new Schema(
  {
    _id: { type: String, required: true },
    data: { type: Schema.Types.Mixed, required: true },
    savedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
  },
  { collection: 'player_snapshots', versionKey: false, minimize: false },
);
playerSnapshotSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const PlayerSnapshot = model('PlayerSnapshot', playerSnapshotSchema);
