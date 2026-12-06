import { ButtonBuilder, ButtonStyle, type BaseMessageOptions } from 'discord.js';
import { getCosmetic } from '../content/cosmetics';
import { itemLabel } from '../content/items';
import { monthKey, VOTE_URL, voteRules } from '../content/votes';
import { nextVoteAt } from '../game/votes';
import type { VoteOutcome } from '../game/votes';
import { makeId } from '../lib/customId';
import { embed } from '../lib/embeds';
import { timeLeft } from '../lib/format';
import { icon, titleIcon } from '../lib/icons';
import { btn, MAIN, NAV, row, rows } from './kit';

/** The vote link button: "Vote · 5-day streak" when a vote is open, a countdown (disabled) after voting. */
export function voteButton(vote: { lastAt?: Date | null; streak?: number | null } | null | undefined, now = new Date()): ButtonBuilder {
  const next = nextVoteAt(vote?.lastAt, now);
  const b = new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(VOTE_URL);
  if (next) return b.setLabel(`Vote again in ${timeLeft(next.getTime() - now.getTime())}`).setDisabled(true);
  const streak = vote?.streak ?? 0;
  return b.setLabel(streak > 0 ? `Vote ready · ${streak}-day streak` : 'Vote ready');
}

/** What a counted vote earned, one line each (thank-you DM, "Check vote", /vote). */
export function describeVote(o: VoteOutcome): string {
  const crates = o.items.crate_vote ?? 0;
  const lines = [
    `${icon('success')} **${crates}× ${itemLabel('crate_vote')}**${o.weekend ? ' (double on weekends!)' : ''}`,
    ...Object.entries(o.items).filter(([id, n]) => id !== 'crate_vote' && n > 0).map(([id, n]) => `${icon('success')} **${n}× ${itemLabel(id)}**`),
    ...o.cosmetics.map((id) => `${icon('success')} **${getCosmetic(id)?.name ?? id}** (${getCosmetic(id)?.kind ?? 'cosmetic'}, voters only)`),
    o.milestones.length ? `-# ${o.milestones.map((d) => `${d}-day vote streak reached!`).join(' ')}` : null,
    o.freezesUsed ? `-# ${o.freezesUsed} streak freeze${o.freezesUsed === 1 ? '' : 's'} saved your vote streak.` : null,
    `**Vote streak:** ${o.streak} day${o.streak === 1 ? '' : 's'} · **This month:** ${Math.min(o.monthDays.length, voteRules.monthlyDays)}/${voteRules.monthlyDays} days${o.monthBadge ? ' · badge earned!' : ''}`,
  ];
  return lines.filter(Boolean).join('\n');
}

export interface VoteView {
  userId: string;
  vote: { lastAt?: Date | null; streak?: number | null; best?: number | null; month?: string | null; monthDays?: number[] | null; total?: number | null } | null | undefined;
  remindersOn: boolean;
  voteCrates: number;
  party?: { votes: number; target: number; rewarded: boolean } | null;
  note?: string;
}

/** /vote: streak, next vote, this month's badge, this server's party, and the buttons. */
export function voteScreen(v: VoteView, now = new Date()): BaseMessageOptions {
  const next = nextVoteAt(v.vote?.lastAt, now);
  const days = v.vote?.month === monthKey(now) ? (v.vote?.monthDays?.length ?? 0) : 0;
  const milestones = Object.keys(voteRules.streakRewards).map(Number).sort((a, b) => a - b);
  const nextMilestone = milestones.find((d) => d > (v.vote?.streak ?? 0));
  const lines = [
    v.note ? `${v.note}\n` : null,
    next ? `You can vote again <t:${Math.floor(next.getTime() / 1000)}:R>.` : `${icon('success')} **You can vote now.** Every vote gives a Vote Crate (two on weekends).`,
    `**Vote streak:** ${v.vote?.streak ?? 0} day${v.vote?.streak === 1 ? '' : 's'} (best ${v.vote?.best ?? 0})${nextMilestone ? ` · next reward at ${nextMilestone} days` : ''}`,
    `**This month:** ${Math.min(days, voteRules.monthlyDays)}/${voteRules.monthlyDays} voting days${days >= voteRules.monthlyDays ? ' · badge earned' : ` for this month's badge`}`,
    v.party ? `**Server vote party:** ${v.party.rewarded ? 'reached this week, crates handed out!' : `${v.party.votes}/${v.party.target} votes this week`}` : null,
    '',
    '-# 7 days: Rare Crate · 14 days: Loyal Voter title · 30 days: Epic Crate and a card background. Streak freezes protect your vote streak too.',
    '-# Voting is optional: it only adds bonuses.',
  ];
  const buttons: ButtonBuilder[] = [voteButton(v.vote, now), btn(makeId('vt', v.userId, 'check'), 'Check vote', NAV)];
  if (v.voteCrates > 0) buttons.push(btn(makeId('vt', v.userId, 'open'), `Open ${Math.min(v.voteCrates, 10)} Vote Crate${v.voteCrates === 1 ? '' : 's'}`, MAIN));
  buttons.push(btn(makeId('vt', v.userId, 'remind'), v.remindersOn ? 'Reminders: On' : 'Reminders: Off', v.remindersOn ? MAIN : NAV));
  return {
    embeds: [embed('economy').setTitle(`${titleIcon('badge_vote')} Vote for OctBot`).setDescription(lines.filter((l) => l !== null).join('\n'))],
    components: rows(...buttons),
    allowedMentions: { parse: [] },
  };
}

/** The Vote Crate's own opening: a ballot box filling up. */
export const voteCrateFrames = ['🗳️ ⬜ ⬜ ⬜', '🗳️ ✉️ ⬜ ⬜', '🗳️ ✉️ ✉️ ⬜', '🗳️ ✉️ ✉️ ✉️'];

/** The thank-you DM after a webhook vote. */
export function thanksMessage(userId: string, body: string): BaseMessageOptions {
  return {
    embeds: [embed('success').setTitle(`${titleIcon('badge_vote')} Thanks for voting!`).setDescription(`${body}\n-# You can vote again in 12 hours.`)],
    components: [row(btn(makeId('vt', userId, 'open'), 'Open Vote Crate', MAIN))],
  };
}
