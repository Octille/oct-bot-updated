import { claimBookRewards } from '../services/collection';
import { getProfile } from '../services/economy';
import { buttonIcon } from '../lib/icons';
import type { IconKey } from '../content/icons';
import { activities, nextReady, statusOf, type ActivityId } from './activities';
import { btn, ids, MAIN, NAV, row, type Row } from './kit';
import { timeLeft } from '../lib/format';
import { achievementText, checkAchievements } from '../services/achievements';
import { voiceNote } from '../services/townsfolk';
import { wishNote } from '../services/wishlist';
import { noteUse } from '../services/commandStats';

export interface AfterAction {
  /** [Menu] [next ready activity] [this activity again]. */
  row: Row;
  /** Set when finishing this action completed the First steps checklist. */
  note: string | null;
}

/** The next-step row shown under every activity result. */
export async function afterAction(userId: string, current: ActivityId): Promise<AfterAction> {
  let profile = await getProfile(userId);
  let note: string | null = null;
  // Collection book sets and page steps (including ones from the backfill), paid once
  const book = await claimBookRewards(userId, profile);
  if (book.length) {
    note = book.join('\n');
    profile = await getProfile(userId);
  }
  const unlocked = achievementText(await checkAchievements(userId, profile));
  if (unlocked) note = [note, unlocked].filter(Boolean).join('\n');
  // Story voice (content/townsfolk.ts): the area's townsperson has a word, and wishlist items found here
  const wish = wishNote(profile, current);
  if (wish) noteUse('wishlist.here', { userId });
  const voice = [voiceNote(profile, current), wish].filter(Boolean).join('\n');
  if (voice) note = [note, voice].filter(Boolean).join('\n');

  const now = new Date();
  const buttons = [btn(ids.go(userId, 'menu'), 'Menu', NAV)];
  const next = nextReady(profile, current, now);
  if (next) {
    const a = activities.find((x) => x.id === next)!;
    buttons.push(btn(ids.go(userId, a.id), a.ready, MAIN, { emoji: buttonIcon(a.id as IconKey) }));
  }
  const self = activities.find((x) => x.id === current)!;
  const status = statusOf(current, profile, now);
  if (status.state === 'ready') buttons.push(btn(ids.go(userId, current), `${self.name} again`, NAV));
  else if (status.state === 'cooldown') {
    buttons.push(btn(ids.go(userId, current), `${self.name} again · ${timeLeft(status.readyAt.getTime() - now.getTime())}`, NAV, { disabled: true }));
  }
  return { row: row(...buttons), note };
}
