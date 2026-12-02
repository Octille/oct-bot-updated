import { describe, expect, it, vi } from 'vitest';
import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import type { Guild, GuildMember } from 'discord.js';
import type { Player } from 'lavalink-client';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { missingPanelPermissions, panelNotice, panelPlan, placePanel } from '../src/music/preflight';
import { noteMusicChannel } from '../src/music/manager';
import { setupChecks } from '../src/services/setupChecks';

const ALL = new PermissionsBitField([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks]);
const NO_SEND = new PermissionsBitField([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.EmbedLinks]);
const NONE = new PermissionsBitField([]);

describe('where the music player (panel) goes, and what /play says about it', () => {
  it('the /play channel when OctBot can post there: no note', () => {
    expect(panelNotice(panelPlan(missingPanelPermissions(ALL), []), 'text1', 'vc1')).toBeNull();
  });

  it('otherwise the voice channel\'s chat, with a note naming the missing permission', () => {
    const plan = panelPlan(missingPanelPermissions(NO_SEND), missingPanelPermissions(ALL));
    expect(plan.where).toBe('voice');
    expect(panelNotice(plan, 'text1', 'vc1')).toBe("I can't post the player in <#text1> (missing **Send Messages**), so it's in <#vc1>'s chat. Ask an admin to give OctBot **Send Messages** there.");
  });

  it('nowhere: says which permissions to fix in both', () => {
    const plan = panelPlan(missingPanelPermissions(NONE), missingPanelPermissions(NO_SEND));
    expect(plan.where).toBe('none');
    expect(panelNotice(plan, 'text1', 'vc1')).toBe("I couldn't post the player anywhere: OctBot needs **View Channel**, **Send Messages** and **Embed Links** in <#text1>, or **Send Messages** in <#vc1>'s chat. The music still plays; use `/music` to control it.");
  });

  it('placePanel points a new player at the voice chat when the /play channel won\'t work', () => {
    const player = { textChannelId: 'text1' } as Player;
    const guild = { id: 'g1', members: { me: {} } } as unknown as Guild;
    const member = { voice: { channel: { id: 'vc1', permissionsFor: () => ALL } } } as unknown as GuildMember;
    expect(placePanel(player, guild, member, 'text1', NO_SEND)).toMatch(/it's in <#vc1>'s chat/);
    expect(player.textChannelId).toBe('vc1');
    // A player already posting elsewhere (music started from another channel) isn't moved
    const other = { textChannelId: 'text2' } as Player;
    expect(placePanel(other, guild, member, 'text1', NO_SEND)).toBeNull();
    expect(other.textChannelId).toBe('text2');
  });

  it('the dashboard\'s setup check lists recent music channels OctBot can\'t post in', () => {
    noteMusicChannel('g2', 'music-room');
    const guild = {
      id: 'g2',
      members: { me: {} },
      roles: { cache: new Map() },
      channels: { cache: new Map([['music-room', { id: 'music-room', name: 'music-room', permissionsFor: () => NO_SEND }]]) },
    } as unknown as Guild;
    const item = setupChecks(guild, { modLogChannelId: null }).find((i) => i.id === 'music-channel-music-room');
    expect(item).toMatchObject({ state: 'problem', section: 'music', label: 'Music player channel' });
    expect(item!.detail).toContain("can't post the music player in #music-room");
    expect(item!.detail).not.toMatch(/\*\*/); // plain text on the dashboard
  });
});
