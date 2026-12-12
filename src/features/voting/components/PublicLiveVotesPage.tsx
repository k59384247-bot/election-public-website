'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { getElectionById } from '@/features/election/api';
import { useTenant } from '@/features/tenant/TenantContext';
import { ElectionHead } from './ElectionHead';
import { LiveVoteCount } from './LiveVoteCount';
import { VotePageShell } from './VotePageShell';
import { voteHref } from '../routes';

export function PublicLiveVotesPage() {
  const { electionId } = useParams<{ tenantId: string; electionId: string }>();
  const { tenantId } = useTenant();
  const detail = useQuery({
    queryKey: ['public-election-detail', tenantId, electionId],
    queryFn: () => getElectionById(tenantId, electionId),
    staleTime: 0,
    retry: false,
  });
  const election = detail.data;

  return (
    <VotePageShell mobileCenteredLogo className="vote--live-votes">
      <Link className="live-votes-back" href={voteHref(tenantId, electionId)}>
        <ArrowLeft className="live-votes-back__icon" aria-hidden="true" />
        Back to voting
      </Link>

      {election && <ElectionHead election={election} showVoterDetails={false} />}

      {detail.isError ? (
        <section className="card status-card live-votes-page__state" role="status">
          <h2 className="card__title">Live votes unavailable</h2>
          <p className="status-card__subtitle">We couldn&apos;t load this election. Please try again.</p>
          <button
            className="btn btn--gold"
            type="button"
            disabled={detail.isFetching}
            onClick={() => void detail.refetch()}
          >
            Try again
          </button>
        </section>
      ) : detail.isLoading || !election ? (
        <section className="card status-card live-votes-page__state" role="status" aria-busy="true">
          <h2 className="card__title">Loading live votes…</h2>
        </section>
      ) : (
        <LiveVoteCount electionId={electionId} status={election.status} showUnavailable />
      )}
    </VotePageShell>
  );
}
