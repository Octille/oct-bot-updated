import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import type { ChatInputCommandInteraction } from 'discord.js';
import { commandName } from '../src/framework/router';

const as = (options: unknown) => ({ options }) as unknown as ChatInputCommandInteraction;

describe('command names for the usage counter', () => {
  it('include the subcommand group and subcommand', () => {
    expect(commandName(as({ getSubcommandGroup: () => null, getSubcommand: () => 'say' }), 'tts')).toBe('tts say');
    expect(commandName(as({ getSubcommandGroup: () => 'pronounce', getSubcommand: () => 'add' }), 'tts')).toBe('tts pronounce add');
  });

  it("don't break commands launched from a button (no options; getSubcommand throws)", () => {
    // framework/launch.ts: the stand-in options have no getSubcommandGroup, and getSubcommand throws
    expect(commandName(as({ getUser: () => null, getSubcommand: () => { throw new Error('no options'); } }), 'work')).toBe('work');
  });
});
