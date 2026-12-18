// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
      summary: { registeredAtOpening: 2000, addedDuringElection: 15, removedDuringElection: 0, registeredVoters: 2015, votesCast: 1200, nonVoters: 815, turnoutPercent: 59.6 },
    });
    mount('voting_open');
    await advance(1);
    for (const [label, value] of [['Registered at opening', '2,000'], ['Added during election', '15'],
      ['Current registered voters', '2,015'], ['Votes cast', '1,200']]) {
      const cardLabel = screen.getByText(label);
      expect(cardLabel.previousElementSibling?.textContent).toBe(value);
    }
    expect(screen.getByText('59.6%')).toBeTruthy();
    const progress = screen.getByRole('progressbar', { name: 'Current turnout' });
    expect(progress.getAttribute('aria-valuenow')).toBe('59.6');
    expect((progress.firstElementChild as HTMLElement).style.width).toBe('59.6%');
    expect(screen.getByText('1,200 votes cast ÷ 2,015 current registered voters.')).toBeTruthy();
    expect(screen.queryByText(/Removed during election:/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Participation' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'President' })).toBeTruthy();
  });

  it('shows actual small counts in Participation and keeps candidate totals in Vote breakdown', async () => {
    api.liveCount.mockResolvedValue({
      ...response('voting_open'),
      views: { participation: true, voteBreakdown: true },
      summary: { registeredAtOpening: 2, addedDuringElection: 1, removedDuringElection: 0, registeredVoters: 3, votesCast: 1, nonVoters: 2, turnoutPercent: 33.3 },
      turnout: {
        summary: { registered: 3, voted: 1, nonVoters: 2, turnoutPercent: 33.3 },
        breakdowns: {
          byGender: [{ group: 'Female', registered: 3, voted: 1, nonVoters: 2, turnoutPercent: 33.3 }],
          byLevel: [{ group: '100L', registered: 3, voted: 1, nonVoters: 2, turnoutPercent: 33.3 }],
        },
      },
    });
    mount('voting_open');
    await advance(1);
    expect(screen.getByRole('heading', { name: 'Participation by Gender' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Participation by Level' })).toBeTruthy();
    expect(screen.getByText('100L')).toBeTruthy();
    for (const group of ['Female', '100L']) {
      const bar = screen.getByRole('progressbar', { name: `${group} participation` });
      expect(bar.getAttribute('aria-valuenow')).toBe('33.3');
      expect(bar.getAttribute('aria-valuetext')).toBe('1 of 3 registered voters (33.3%)');
    }
    expect(screen.getAllByText('1 / 3 (33.3%)')).toHaveLength(2);
    expect(screen.queryByRole('table')).toBeNull();
    const summary = screen.getByLabelText('Election participation summary');
    expect(within(summary).getByText('3')).toBeTruthy();
    expect(within(summary).getByText('2')).toBeTruthy();
    expect(within(summary).getAllByText('1')).toHaveLength(2);
    expect(screen.getByRole('progressbar', { name: 'Current turnout' }).getAttribute('aria-valuenow')).toBe('33.3');
    expect(screen.queryByText('<5')).toBeNull();
    expect(screen.queryByText(/suppressed/i)).toBeNull();
    expect(screen.getByText('Female')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vote breakdown' }));
    expect(screen.getByRole('heading', { name: 'President' })).toBeTruthy();
    expect(screen.queryByText('Female')).toBeNull();
    expect(screen.queryByRole('group', { name: /vote breakdown filter/i })).toBeNull();
  });
});


describe('registration history and turnout summary', () => {
  it('keeps all additions visible and shows removals separately', async () => {
    api.liveCount.mockResolvedValue({
      ...response('voting_open'),
      summary: { registeredAtOpening: 2000, addedDuringElection: 15, removedDuringElection: 5,
        registeredVoters: 2010, votesCast: 1200, turnoutPercent: 59.7 },
    });
    mount('voting_open');
    await advance(1);
    expect(screen.getByText('Added during election').previousElementSibling?.textContent).toBe('15');
    expect(screen.getByText('Current registered voters').previousElementSibling?.textContent).toBe('2,010');
    expect(screen.getByText(/Removed during election:/).textContent).toContain('5');
    expect(screen.getByText('1,200 votes cast ÷ 2,010 current registered voters.')).toBeTruthy();
  });

  it('marks unavailable history without inventing an opening count or additions', async () => {
    api.liveCount.mockResolvedValue({
      ...response('voting_open'),
      summary: { registeredAtOpening: null, addedDuringElection: null, removedDuringElection: null,
        registeredVoters: 14, votesCast: 9, turnoutPercent: 64.3 },
    });
    mount('voting_open');
    await advance(1);
    for (const label of ['Registered at opening', 'Added during election']) {
      expect(screen.getByText(label).previousElementSibling?.textContent).toBe('—');
    }
    expect(screen.getByText(/historical registration totals are unavailable/)).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Current turnout' }).getAttribute('aria-valuenow')).toBe('64.3');
  });

  it('shows zero registration and turnout without an invalid percentage', async () => {
    api.liveCount.mockResolvedValue({
      ...response('voting_open'),
      summary: { registeredAtOpening: 0, addedDuringElection: 0, removedDuringElection: 0,
        registeredVoters: 0, votesCast: 0, turnoutPercent: 0 },
    });
    mount('voting_open');
    await advance(1);
    expect(screen.getByRole('progressbar', { name: 'Current turnout' }).getAttribute('aria-valuenow')).toBe('0');
    expect(screen.getByText('0%')).toBeTruthy();
    expect(screen.getByText('0 votes cast ÷ 0 current registered voters.')).toBeTruthy();
    expect(screen.queryByText(/historical registration totals are unavailable/)).toBeNull();
  });

  it('keeps verified registration counts without claiming turnout for public-registration elections', async () => {
    api.liveCount.mockResolvedValue({
      ...response('voting_open'), summary: { verifiedVoters: 42, votesCast: 25 },
    });
    mount('voting_open');
    await advance(1);
    expect(screen.getByText('Verified voters').previousElementSibling?.textContent).toBe('42');
    expect(screen.getByText('Votes cast').previousElementSibling?.textContent).toBe('25');
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText('Registered at opening')).toBeNull();
  });
});


describe('election-specific voter register explanation', () => {
  const historicalResponse = () => ({
    ...response('voting_open'),
    summary: { registeredAtOpening: 2000, addedDuringElection: 15, removedDuringElection: 5,
      registeredVoters: 2010, votesCast: 1200, turnoutPercent: 59.7 },
  });

  it('explains this election in prose and updates the figures with live polling', async () => {
    api.liveCount.mockResolvedValue(historicalResponse());
    mount('voting_open');
    await advance(1);
    const trigger = screen.getByRole('button', { name: 'About this voter register' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(trigger);
    const panel = screen.getByRole('region', { name: 'About this voter register' });
    expect(panel.id).toBe(trigger.getAttribute('aria-controls'));
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(within(panel).getByText(/contained 2,000 eligible voters when voting commenced/)).toBeTruthy();
    expect(within(panel).getByText(/An additional 15 voters have since been approved and added by the Electoral Committee/)).toBeTruthy();
    expect(within(panel).getByText('5 voters have since been removed from the register.')).toBeTruthy();
    expect(within(panel).getByText(/current register contains 2,010 eligible voters. 1,200 voters have successfully submitted a ballot/)).toBeTruthy();
    expect(within(panel).queryByText('All additions are recorded in the election audit log.')).toBeNull();
    expect(within(panel).queryByRole('table')).toBeNull();
    expect(panel.textContent).not.toMatch(/turnout/i);
    expect(api.liveCount).toHaveBeenCalledTimes(1);

    api.liveCount.mockResolvedValue({ ...historicalResponse(), summary: {
      registeredAtOpening: 2000, addedDuringElection: 16, removedDuringElection: 5,
      registeredVoters: 2011, votesCast: 1201, turnoutPercent: 59.7,
    } });
    await advance(30_000);
    expect(within(panel).getByText(/An additional 16 voters have/)).toBeTruthy();
    expect(within(panel).getByText(/current register contains 2,011 eligible voters. 1,201 voters have/)).toBeTruthy();
  });

  it('dismisses with Escape, an outside tap, or the close button and restores focus', async () => {
    api.liveCount.mockResolvedValue(historicalResponse());
    mount('voting_open');
    await advance(1);
    const trigger = screen.getByRole('button', { name: 'About this voter register' });
    fireEvent.click(trigger);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'About this voter register' })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(trigger);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('region', { name: 'About this voter register' })).toBeNull();
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: 'Close voter register explanation' }));
    expect(screen.queryByRole('region', { name: 'About this voter register' })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('does not substitute example figures when historical data is unavailable', async () => {
    api.liveCount.mockResolvedValue({ ...response('voting_open'), summary: {
      registeredAtOpening: null, addedDuringElection: null, removedDuringElection: null,
      registeredVoters: 14, votesCast: 9, turnoutPercent: 64.3,
    } });
    mount('voting_open');
    await advance(1);
    fireEvent.click(screen.getByRole('button', { name: 'About this voter register' }));
    const panel = screen.getByRole('region', { name: 'About this voter register' });
    expect(within(panel).getByText(/when voting commenced is unavailable/)).toBeTruthy();
    expect(within(panel).getByText(/number of voters added since opening is unavailable/)).toBeTruthy();
    expect(within(panel).getByText(/current register contains 14 eligible voters. 9 voters have/)).toBeTruthy();
    expect(panel.textContent).not.toContain('2,000');
  });

  it('uses singular wording for one voter and distinguishes zero additions from missing history', async () => {
    api.liveCount.mockResolvedValue({ ...response('voting_open'), summary: {
      registeredAtOpening: 1, addedDuringElection: 0, removedDuringElection: 0,
      registeredVoters: 1, votesCast: 1, turnoutPercent: 100,
    } });
    mount('voting_open');
    await advance(1);
    fireEvent.click(screen.getByRole('button', { name: 'About this voter register' }));
    const panel = screen.getByRole('region', { name: 'About this voter register' });
    expect(within(panel).getByText(/contained 1 eligible voter when voting commenced/)).toBeTruthy();
    expect(within(panel).getByText(/No additional voters have been approved and added/)).toBeTruthy();
    expect(within(panel).getByText(/current register contains 1 eligible voter. 1 voter has successfully submitted a ballot/)).toBeTruthy();
    expect(panel.textContent).not.toMatch(/unavailable|removed/);
  });
});


describe('dashboard-style participation bars', () => {
  it('uses each group denominator and handles zero registration while preserving other breakdown tables', async () => {
    api.liveCount.mockResolvedValue({
      ...response('voting_open'),
      views: { participation: true, voteBreakdown: true },
      turnout: {
        summary: { registered: 105, voted: 25, nonVoters: 80, turnoutPercent: 23.8 },
        breakdowns: {
          byLevel: [
            { group: '100L', registered: 100, voted: 20, nonVoters: 80, turnoutPercent: 20 },
            { group: '200L', registered: 5, voted: 5, nonVoters: 0, turnoutPercent: 100 },
            { group: '300L', registered: 0, voted: 0, nonVoters: 0, turnoutPercent: 0 },
          ],
          byGender: [{ group: 'Female', registered: 105, voted: 25, nonVoters: 80, turnoutPercent: 23.8 }],
          byDepartment: [{ group: 'Medicine', registered: 105, voted: 25, nonVoters: 80, turnoutPercent: 23.8 }],
          byClass: [{ group: 'Alpha', registered: 105, voted: 25, nonVoters: 80, turnoutPercent: 23.8 }],
        },
      },
    });
    mount('voting_open');
    await advance(1);
    for (const [label, percentage, metrics] of [
      ['100L', '20', '20 / 100 (20.0%)'],
      ['200L', '100', '5 / 5 (100.0%)'],
      ['300L', '0', '0 / 0 (0.0%)'],
    ]) {
      const bar = screen.getByRole('progressbar', { name: `${label} participation` });
      expect(bar.getAttribute('aria-valuenow')).toBe(percentage);
      expect((bar.firstElementChild as HTMLElement).style.width).toBe(`${percentage}%`);
      expect(screen.getByText(metrics)).toBeTruthy();
    }
    expect(screen.getByRole('progressbar', { name: 'Female participation' }).getAttribute('aria-valuenow')).toBe('23.8');
    expect(screen.getByRole('columnheader', { name: 'Department' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Class' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Participation by Level' })).queryByRole('table')).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Participation by Gender' })).queryByRole('table')).toBeNull();
  });
});
