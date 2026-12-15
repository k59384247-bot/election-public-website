// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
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
    expect(screen.queryByText('Live Monitoring')).toBeNull();
  });

  it.each(activeStatuses)('displays counts and polls every 30 seconds for %s', async (status) => {
    api.liveCount.mockResolvedValue(response(status));
    mount(status);
    await advance(1);
    expect(screen.getByText('Live Monitoring')).toBeTruthy();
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
    expect(screen.queryByText('Live Monitoring')).toBeNull();
  });

  it.each(inactiveStatuses)('stops interval and focus requests when the API reports %s', async (status) => {
    api.liveCount.mockResolvedValueOnce(response('voting_open'))
      .mockResolvedValue({ enabled: false, status });
    mount('voting_open');
    await advance(30_001);
    expect(api.liveCount).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Live Monitoring')).toBeNull();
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


describe('public leaderboard detail', () => {
  it('ignores cached candidate demographics and shows overall position totals', async () => {
    const payload = response('voting_open');
    api.liveCount.mockResolvedValue({
      ...payload,
      views: { participation: false, voteBreakdown: true, demographicFilters: true },
      positions: payload.positions?.map((position) => ({
        ...position,
        breakdowns: {
          byGender: [{ group: 'Female', candidates: { c1: 4 }, withheldVotes: 1 }],
          byDepartment: [{ group: 'Medicine', candidates: { c1: 4 }, withheldVotes: 1 }],
          byLevel: [{ group: '200', candidates: { c1: 4 }, withheldVotes: 1 }],
          byClass: [{ group: 'Alpha', candidates: { c1: 4 }, withheldVotes: 1 }],
        },
      })),
    });
    mount('voting_open');
    await advance(1);
    expect(screen.getByRole('heading', { name: 'President' })).toBeTruthy();
    expect(screen.getByText('Candidate')).toBeTruthy();
    expect(screen.getByText('5 votes')).toBeTruthy();
    expect(screen.getByText('Withheld votes')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.queryByRole('group', { name: /vote breakdown filter/i })).toBeNull();
    for (const group of ['Female', 'Medicine', '200', 'Alpha']) expect(screen.queryByText(group)).toBeNull();
  });

  it('shows summary cards while Participation and its tab are off', async () => {
    api.liveCount.mockResolvedValue({
      ...response('voting_open'),
      views: { participation: false, voteBreakdown: true },
      summary: { registeredVoters: 14, votesCast: 9, nonVoters: 5, turnoutPercent: 64.3 },
    });
    mount('voting_open');
    await advance(1);
    for (const label of ['Registered voters', 'Voted', 'Non-voters', 'Turnout']) expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByText('14')).toBeTruthy();
    expect(screen.getByText('64.3%')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Participation' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'President' })).toBeTruthy();
  });

  it('keeps demographic participation details in Participation', async () => {
    api.liveCount.mockResolvedValue({
      ...response('voting_open'),
      views: { participation: true, voteBreakdown: true },
      turnout: {
        summary: { registered: 40, voted: 20, nonVoters: 20, turnoutPercent: 50 },
        breakdowns: {
          byGender: [{ group: 'Female', registered: 20, voted: 10, nonVoters: 10, turnoutPercent: 50 }],
          byLevel: [{ group: '100L', registered: '<5', voted: '<5', nonVoters: '<5', turnoutPercent: null }],
        },
      },
    });
    mount('voting_open');
    await advance(1);
    expect(screen.getByRole('columnheader', { name: 'Gender' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Level' })).toBeTruthy();
    expect(screen.getByText('100L')).toBeTruthy();
    expect(screen.getAllByText('<5')).toHaveLength(3);
    expect(screen.getByText('Female')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vote breakdown' }));
    expect(screen.getByRole('heading', { name: 'President' })).toBeTruthy();
    expect(screen.queryByText('Female')).toBeNull();
    expect(screen.queryByRole('group', { name: /vote breakdown filter/i })).toBeNull();
  });
});
