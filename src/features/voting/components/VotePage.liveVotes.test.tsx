// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Election, TenantPublicInfo } from '@/lib/types';

const scenario = vi.hoisted(() => ({ step: 'idle', enabled: true, status: 'voting_open' }));
const election: Election = {
  id: 'election-1', title: 'Demo Election', description: '', thumbnailUrl: null,
  status: 'voting_open', startDate: '2026-12-11T12:10:00.000Z',
  endDate: '2026-12-31T17:00:00.000Z', votesCast: 0, positions: [],
  contactEmail: null, contactWhatsapp: null, contactPhone: null,
};
const tenant: TenantPublicInfo = {
  id: 'tenant-id', tenantId: 'tenant-a', name: 'Tenant A', logoUrl: null,
  primaryColor: null, description: null, organizationType: 'student',
};
vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantId: 'tenant-a', electionId: 'election-1' }),
  useRouter: () => ({ replace: vi.fn() }),
}));
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: queryKey[0] === 'public-election-live-tallies'
      ? { enabled: scenario.enabled, status: scenario.status, positions: [] }
      : { ...election, status: scenario.status },
    isError: false, isLoading: false,
  }),
}));
vi.mock('@/features/election/useElection', () => ({
  useElection: () => ({ election: { ...election, status: scenario.status } }),
}));
vi.mock('@/features/tenant/TenantContext', () => ({
  useTenant: () => ({ tenantId: 'tenant-a', tenant }),
}));
vi.mock('@/features/tenant/components/TenantLogo', () => ({
  TenantLogo: () => <span>Tenant logo</span>,
}));
vi.mock('@/features/voting/VotingSessionContext', () => ({
  useVotingSession: () => ({ state: { step: scenario.step } }),
}));
vi.mock('@/features/voting/emailLinkStorage', () => ({ readEmailBrowserToken: () => null }));
vi.mock('./VerifyIdentityForm', () => ({
  VerifyIdentityForm: () => <h2>Verify your identity</h2>,
}));
vi.mock('./OtpEntryForm', () => ({ OtpEntryForm: () => <h2>Verify your email</h2> }));
vi.mock('./AssistanceCard', () => ({ AssistanceCard: () => null }));
vi.mock('./EmailLinkEntryForm', () => ({ EmailLinkEntryForm: () => null }));
vi.mock('./MainVotingPage', () => ({ MainVotingPage: () => null }));
vi.mock('./VoteReviewPage', () => ({ VoteReviewPage: () => null }));
vi.mock('./ConfirmSubmissionModal', () => ({ ConfirmSubmissionModal: () => null }));
vi.mock('./VoteSuccessPage', () => ({ VoteSuccessPage: () => null, RejectedElectionState: () => null }));

const { default: VotePage } = await import('@/app/[tenantId]/elections/[electionId]/vote/page');

beforeEach(() => {
  scenario.step = 'idle';
  scenario.enabled = true;
  scenario.status = 'voting_open';
});
afterEach(cleanup);

describe('public live votes entry point', () => {
  it.each(['idle', 'otp_pending'])('shows the public link in the %s verification step', async (step) => {
    scenario.step = step;
    render(<VotePage />);
    const link = await screen.findByRole('link', { name: 'View live votes' });
    expect(link.getAttribute('href')).toBe('/tenant-a/elections/election-1/live-votes');
    expect(screen.queryByText('Live vote count')).toBeNull();
  });

  it('shows the link before verification while voting is paused', async () => {
    scenario.status = 'voting_paused';
    render(<VotePage />);
    expect(await screen.findByRole('link', { name: 'View live votes' })).toBeTruthy();
  });

  it('hides the link when the manager disables public live counts', () => {
    scenario.enabled = false;
    render(<VotePage />);
    expect(screen.queryByRole('link', { name: 'View live votes' })).toBeNull();
  });

  it.each(['upcoming', 'voting_closed'])('hides the link for %s elections', (status) => {
    scenario.status = status;
    render(<VotePage />);
    expect(screen.queryByRole('link', { name: 'View live votes' })).toBeNull();
  });
});
