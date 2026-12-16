import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getElectionLiveMonitoringStatus, getElectionLiveVoteCount } from './api';

const api = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/lib/apiClient', () => ({ apiRequest: api.request }));
beforeEach(() => api.request.mockReset().mockResolvedValue({ data: { enabled: true, status: 'voting_open' } }));

describe('Live Monitoring request modes', () => {
  it('requests metadata only for the link', async () => {
    await getElectionLiveMonitoringStatus('asteron', 'e1');
    expect(api.request).toHaveBeenCalledExactlyOnceWith('/v1/elections/e1/live-tallies', {
      tenantId: 'asteron', query: { metadataOnly: 'true' }, cache: 'no-store',
    });
  });

  it('continues requesting full aggregates for the monitoring page', async () => {
    await getElectionLiveVoteCount('asteron', 'e1');
    expect(api.request).toHaveBeenCalledExactlyOnceWith('/v1/elections/e1/live-tallies', {
      tenantId: 'asteron', cache: 'no-store',
    });
  });
});
