import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import '../src/framework/registry';
import { getCommandList } from '../src/framework/commandList';
import { UserLimiter } from '../src/tts/queue';
import { feedbackRules } from '../src/services/feedback';

describe('/feedback', () => {
  it('is a public command anyone can use, in servers and DMs', () => {
    const cmd = getCommandList().find((c) => c.data.name === 'feedback')!;
    expect(cmd.defer).toBe(false); // the form must be the first response
    expect(cmd.guildOnly).toBeFalsy();
    expect(cmd.data.toJSON().default_member_permissions ?? null).toBeNull();
  });

  it('3 reports per user per hour', () => {
    const l = new UserLimiter(feedbackRules.perHour, 3_600_000);
    expect([0, 1, 2, 3].map((t) => l.allow('u', t))).toEqual([true, true, true, false]);
    expect(l.allow('other', 4)).toBe(true);
    expect(l.allow('u', 3_600_001)).toBe(true);
  });
});
