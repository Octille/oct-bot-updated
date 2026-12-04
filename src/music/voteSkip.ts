/**
 * Vote skip (opt-in per server, music/musicSettings.ts): with at least minListeners people listening,
 * skipping a song someone else added needs votes from half of them (rounded up). Whoever added the
 * song and members with Manage Channels skip right away. Votes count for the current song only and
 * are kept in memory. The skip itself is the shared one (music/actions.ts), so karaoke keeps its rule.
 * Only people still in the voice channel count: votes are recounted on every press and whenever
 * someone joins or leaves (manager.checkAlone).
 */
export const voteSkipRules = { minListeners: 3 } as const;

/** Votes needed with `listeners` people listening (bots aside). */
export const votesNeeded = (listeners: number) => Math.ceil(listeners / 2);

export type SkipDecision = { kind: 'skip' } | { kind: 'vote'; votes: number; needed: number; already: boolean };

/** Whether this press skips now, or counts as a vote (pure: tests/music-commands.test.ts). */
export function decideSkip(o: { enabled: boolean; listeners: number; requester: boolean; manageChannels: boolean; voters: ReadonlySet<string>; voterId: string }): SkipDecision {
  if (!o.enabled || o.listeners < voteSkipRules.minListeners || o.requester || o.manageChannels) return { kind: 'skip' };
  const needed = votesNeeded(o.listeners);
  const already = o.voters.has(o.voterId);
  const votes = o.voters.size + (already ? 0 : 1);
  return votes >= needed ? { kind: 'skip' } : { kind: 'vote', votes, needed, already };
}

/** Per server: the song being voted on (its encoded id) and who voted. */
const tallies = new Map<string, { track: string; voters: Set<string>; needed: number }>();

/** The voters for this song so far (a new song starts from nobody). */
export function votersFor(guildId: string, track: string): Set<string> {
  const t = tallies.get(guildId);
  return t && t.track === track ? t.voters : new Set();
}

export function recordVote(guildId: string, track: string, voterId: string, needed: number): void {
  const t = tallies.get(guildId);
  if (t && t.track === track) {
    t.voters.add(voterId);
    t.needed = needed;
  } else tallies.set(guildId, { track, voters: new Set([voterId]), needed });
}

/** For the panel's Skip button: "2/3" while a vote is going on for this song. */
export function skipVotes(guildId: string, track: string | undefined): { votes: number; needed: number } | null {
  const t = tallies.get(guildId);
  return t && track && t.track === track && t.voters.size ? { votes: t.voters.size, needed: t.needed } : null;
}

export function clearVotes(guildId: string): void {
  tallies.delete(guildId);
}

/**
 * Drops the votes of people who left and recomputes how many are needed. Under minListeners vote
 * skip doesn't apply, so the tally goes. Returns the count (null: no vote going on).
 */
export function recountVotes(guildId: string, track: string | undefined, listenerIds: ReadonlySet<string>): { votes: number; needed: number } | null {
  const t = tallies.get(guildId);
  if (!t || !track || t.track !== track) return null;
  for (const v of [...t.voters]) if (!listenerIds.has(v)) t.voters.delete(v);
  if (listenerIds.size < voteSkipRules.minListeners || !t.voters.size) {
    tallies.delete(guildId);
    return null;
  }
  t.needed = votesNeeded(listenerIds.size);
  return { votes: t.voters.size, needed: t.needed };
}
