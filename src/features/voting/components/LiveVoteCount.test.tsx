// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveVoteCountResponse, PublicElectionStatus } from '@/lib/types';
import { LiveVoteCount } from './LiveVoteCount';

const api = vi.hoisted(() => ({ liveCount: vi.fn() }));
vi.mock('@/features/election/api', () => ({ getElectionLiveVoteCount: api.liveCount }));
vi.mock('@/features/tenant/TenantContext', () => ({ useTenant: () => ({ tenantId: 'amsul' }) }));

const inactiveStatuses: PublicElectionStatus[] = ['upcoming', 'voting_closed', 'results_published'];
const activeStatuses: PublicElectionStatus[] = ['voting_open', 'voting_paused'];
const response = (status: PublicElectionStatus): LiveVoteCountResponse => ({
  enabled: true,
  status,
  positions: [{ id: 'p1', title: 'President', withheldVotes: 2, candidates: [{ id: 'c1', name: 'Candidate', votes: 5 }] }],
});
let client: QueryClient;
function mount(status: PublicElectionStatus) {
  const ui = (nextStatus: PublicElectionStatus) => (
    <QueryClientProvider client={client}>
      <LiveVoteCount electionId="e1" status={nextStatus} />
    </QueryClientProvider>
  );
  const view = render(ui(status));
  return { ...view, setStatus: (nextStatus: PublicElectionStatus) => view.rerender(ui(nextStatus)) };
}
async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}
beforeEach(() => {
  vi.useFakeTimers();
  api.liveCount.mockReset().mockResolvedValue(response('voting_open'));
  client = new QueryClient({ defaultOptions: { queries: { retry: 3, retryDelay: 1_000 } } });
  focusManager.setFocused(true);
});
afterEach(() => {
  cleanup();
  client.clear();
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

describe('public live vote count polling', () => {
  it.each(inactiveStatuses)('makes no requests and stays hidden for %s', async (status) => {
    mount(status);
    await advance(90_000);
    expect(api.liveCount).not.toHaveBeenCalled();
    expect(screen.queryByText('Live vote count')).toBeNull();
  });

  it.each(activeStatuses)('displays counts and polls every 30 seconds for %s', async (status) => {
    api.liveCount.mockResolvedValue(response(status));
    mount(status);
    await advance(1);
    expect(screen.getByText('Live vote count')).toBeTruthy();
    expect(screen.getByText('Withheld votes')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(api.liveCount).toHaveBeenCalledTimes(1);
    await advance(29_999);
    expect(api.liveCount).toHaveBeenCalledTimes(2);
  });

  it.each(inactiveStatuses)('stops polling and hides cached counts when the page changes to %s', async (status) => {
    const view = mount('voting_open');
    await advance(1);
    view.setStatus(status);
    await advance(90_000);
    expect(api.liveCount).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Live vote count')).toBeNull();
  });

  it.each(inactiveStatuses)('stops interval and focus requests when the API reports %s', async (status) => {
    api.liveCount.mockResolvedValueOnce(response('voting_open'))
      .mockResolvedValue({ enabled: false, status });
    mount('voting_open');
    await advance(30_001);
    expect(api.liveCount).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Live vote count')).toBeNull();
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await act(async () => { await client.invalidateQueries(); });
    await advance(90_000);
    expect(api.liveCount).toHaveBeenCalledTimes(2);
  });

  it('waits for the next scheduled poll after a failed request', async () => {
    api.liveCount.mockRejectedValue(new Error('Request failed'));
    mount('voting_open');
    await advance(29_999);
    expect(api.liveCount).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(api.liveCount).toHaveBeenCalledTimes(2);
  });
});
