import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));
vi.mock('../src/config/env', async (orig) => ({ env: { ...(await orig<{ env: object }>()).env, TOPGG_TOKEN: 'token' } }));

import { postServerCount } from '../src/scheduler/topgg';

const client = (id: string, servers: number) => ({ user: { id }, guilds: { cache: { size: servers } } }) as never;

describe('top.gg server count', () => {
  it('the real bot posts its server count; the test bot never does', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    await postServerCount(client('816413181793665056', 3));
    expect(fetchMock).not.toHaveBeenCalled();
    await postServerCount(client('741776473613926490', 89));
    expect(fetchMock).toHaveBeenCalledWith('https://top.gg/api/v1/projects/@me/metrics', expect.objectContaining({ method: 'PATCH', body: '{"server_count":89}', headers: expect.objectContaining({ authorization: 'Bearer token' }) }));
    fetchMock.mockRestore();
  });
});
