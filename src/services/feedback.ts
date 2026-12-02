import { UserLimiter } from '../tts/queue';

export const feedbackRules = {
  /** Reports per user per hour (counted when the form opens). */
  perHour: 3,
  maxLength: 1_000,
} as const;

export const feedbackLimiter = new UserLimiter(feedbackRules.perHour, 3_600_000);
