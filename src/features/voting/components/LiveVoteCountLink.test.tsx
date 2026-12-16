// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicElectionStatus } from '@/lib/types';
import { LiveVoteCountLink } from './LiveVoteCountLink';

const api = vi.hoisted(() => ({ status: vi.fn(), counts: vi.fn() }));
vi.mock('@/features/election/api', () => ({
  getElectionLiveMonitoringStatus: api.status,
  getElectionLiveVoteCount: api.counts,
}));
vi.mock('@/features/tenant/TenantContext', () => ({ useTenant: () => ({ tenantId: 'asteron' }) }));

let client: QueryClient;
function mount(status: PublicElectionStatus = 'voting_open') {
  return render(<QueryClientProvider client={client}>
    <LiveVoteCountLink electionId="e1" status={status} />
  </QueryClientProvider>);
}
async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}
beforeEach(() => {
  vi.useFakeTimers();
  api.status.mockReset().mockResolvedValue({ enabled: true, status: 'voting_open' });
  api.counts.mockReset().mockResolvedValue({ enabled: true, status: 'voting_open', positions: [] });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  focusManager.setFocused(true);
});
afterEach(() => { cleanup(); client.clear(); focusManager.setFocused(undefined); vi.useRealTimers(); });

describe('Live Monitoring link request cost', () => {
  it('polls only monitoring metadata while leaving the full tally query unused', async () => {
    const view = mount();
    await advance(1);
    expect(screen.getByRole('link', { name: 'Live Monitoring' }).getAttribute('href')).toBe('/asteron/elections/e1/live-votes');
    expect(api.status).toHaveBeenCalledWith('asteron', 'e1');
    expect(api.status).toHaveBeenCalledTimes(1);
    await advance(30_000);
    expect(api.status).toHaveBeenCalledTimes(2);
    expect(api.counts).not.toHaveBeenCalled();
    expect(client.getQueryData(['public-election-live-tallies', 'asteron', 'e1'])).toBeUndefined();
    view.unmount();
    await advance(90_000);
    expect(api.status).toHaveBeenCalledTimes(2);
  });

  it('removes the link when the manager disables public monitoring', async () => {
    api.status.mockResolvedValueOnce({ enabled: true, status: 'voting_open' })
      .mockResolvedValue({ enabled: false, status: 'voting_open' });
    mount();
    await advance(1);
    expect(screen.getByRole('link', { name: 'Live Monitoring' })).toBeTruthy();
    await advance(30_000);
    expect(screen.queryByRole('link', { name: 'Live Monitoring' })).toBeNull();
    expect(api.counts).not.toHaveBeenCalled();
  });

  it.each(['upcoming', 'voting_closed', 'results_published'] as const)('makes no requests for %s', async (status) => {
    mount(status);
    await advance(90_000);
    expect(api.status).not.toHaveBeenCalled();
    expect(api.counts).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: 'Live Monitoring' })).toBeNull();
  });

  it('shows monitoring while voting is paused', async () => {
    api.status.mockResolvedValue({ enabled: true, status: 'voting_paused' });
    mount('voting_paused');
    await advance(1);
    expect(screen.getByRole('link', { name: 'Live Monitoring' })).toBeTruthy();
    expect(api.counts).not.toHaveBeenCalled();
  });
});
