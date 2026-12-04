import { describe, expect, it } from 'vitest';
import type { Track } from 'lavalink-client';
import { nowPlayingPanel, panelState } from '../src/music/panel';
import { infoCard } from '../src/ui/infoCard';
import { INVITE_URL, SUPPORT_SERVER } from '../src/content/support';
import { VOTE_URL } from '../src/content/votes';
import { env } from '../src/config/env';
import { getCommandList } from '../src/framework/commandList';
import '../src/framework/registry';

const track = { encoded: 'e', info: { title: 'F.N', author: 'Lil Tjay', duration: 224_000, uri: 'https://soundcloud.com/x', sourceName: 'soundcloud', isStream: false, isSeekable: true, artworkUrl: 'https://img/a.jpg' }, requester: { id: 'u1' }, userData: {} } as unknown as Track;
const player = { guildId: 'g1', paused: false, repeatMode: 'off', volume: 80, queue: { current: track, tracks: [] }, position: 30_000, voiceChannelId: 'vc1', getData: () => undefined } as never;

describe('cleaner cards', () => {
  it('/music nowplaying: the panel card without its buttons', () => {
    const full = JSON.stringify(nowPlayingPanel(panelState(player), track).components);
    const plain = JSON.stringify(nowPlayingPanel(panelState(player), track, undefined, { buttons: false }).components);
    expect(full).toContain('mp:*:skip');
    expect(plain).not.toContain('mp:*:');
    expect(plain).toContain('F.N');
    expect(plain).toContain('0:30 / 3:44');
  });

  it('info card: heading by the picture, details, roles, banner, ID small', () => {
    const json = JSON.stringify(infoCard({ heading: '### Test', picture: 'https://img/p.png', lines: ['👥 **5** members'], extra: '**Roles (1)**\n<@&1>', banner: 'https://img/b.png', footer: 'ID 42' }).components);
    for (const bit of ['### Test', 'https://img/p.png', '👥 **5** members', 'Roles (1)', 'https://img/b.png', '-# ID 42']) expect(json).toContain(bit);
  });

  it('one currency name: coins (no "Octs" in command descriptions)', () => {
    const descriptions = getCommandList().map((c) => c.data.toJSON().description).join(' ');
    expect(descriptions).not.toMatch(/\bOcts\b/);
    expect(descriptions).not.toContain('—');
  });

  it('invite, support and vote links go through the website (SITE_URL), like everywhere else', () => {
    const site = env.SITE_URL.replace(/\/$/, '');
    expect([INVITE_URL, SUPPORT_SERVER, VOTE_URL]).toEqual([`${site}/invite`, `${site}/support`, `${site}/vote`]);
  });
});
