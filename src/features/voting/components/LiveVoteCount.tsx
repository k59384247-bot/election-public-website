'use client';

import { useQuery } from '@tanstack/react-query';
import { getElectionLiveVoteCount } from '@/features/election/api';
import { useTenant } from '@/features/tenant/TenantContext';
import type { PublicElectionStatus } from '@/lib/types';

const STATUSES_TO_POLL = new Set<PublicElectionStatus>([
  'voting_open',
  'voting_paused',
]);

function isLiveStatus(status: PublicElectionStatus | undefined): boolean {
  return status === 'voting_open' || status === 'voting_paused';
}

export function useLiveVoteCountQuery(electionId: string, status: PublicElectionStatus) {
  const { tenantId } = useTenant();
  const shouldPoll = STATUSES_TO_POLL.has(status);
  return useQuery({
    queryKey: ['public-election-live-tallies', tenantId, electionId],
    queryFn: () => getElectionLiveVoteCount(tenantId, electionId),
    enabled: (query) => shouldPoll && (
      !query.state.data || STATUSES_TO_POLL.has(query.state.data.status)
    ),
    retry: false,
    staleTime: 0,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
}

function formatVoteCount(value: number): string {
  return new Intl.NumberFormat('en-NG').format(value);
}

export function LiveVoteCount({
  electionId,
  status,
  showUnavailable = false,
}: {
  electionId: string;
  status: PublicElectionStatus;
  showUnavailable?: boolean;
}) {
  const query = useLiveVoteCountQuery(electionId, status);
  const { data, isError, isLoading, refetch } = query;
  const shouldPoll = STATUSES_TO_POLL.has(status);
  const responseIsLive = isLiveStatus(data?.status);

  if (showUnavailable && isError && !data) {
    return (
      <section className="live-vote-count live-vote-count--state" role="status">
        <h2 className="live-vote-count__title">Live vote count unavailable</h2>
        <p>Live votes could not be loaded right now. Please try again.</p>
        <button className="live-vote-count__retry" type="button" onClick={() => void refetch()}>
          Try again
        </button>
      </section>
    );
  }

  if (showUnavailable && isLoading) {
    return (
      <section className="live-vote-count live-vote-count--state" role="status" aria-busy="true">
        <h2 className="live-vote-count__title">Loading live votes…</h2>
      </section>
    );
  }

  if (!shouldPoll || !data?.enabled || !data.positions || !responseIsLive) {
    if (!showUnavailable) return null;
    const message = !shouldPoll || (data && !responseIsLive)
      ? 'Live votes are available while voting is open or paused.'
      : 'Public live vote counts are not enabled for this election.';
    return (
      <section className="live-vote-count live-vote-count--state" role="status">
        <h2 className="live-vote-count__title">Live votes unavailable</h2>
        <p>{message}</p>
      </section>
    );
  }

  const isPaused = data.status === 'voting_paused';

  return (
    <section className="live-vote-count" aria-labelledby="live-vote-count-title">
      <div className="live-vote-count__header">
        <h2 className="live-vote-count__title" id="live-vote-count-title">
          Live vote count
        </h2>
        <span className={isPaused
          ? 'live-vote-count__badge live-vote-count__badge--paused'
          : 'live-vote-count__badge'}
        >
          {isPaused ? 'Voting paused' : (
            <>
              <span className="live-vote-count__dot" aria-hidden="true" />
              Live
            </>
          )}
        </span>
      </div>

      <p className="live-vote-count__note">
        {isError
          ? 'Showing the last available counts; refresh is temporarily unavailable.'
          : 'Unofficial counts refresh about every 30 seconds.'}
      </p>
      <p className="live-vote-count__legend">
        Percentages show each candidate&apos;s share of candidate votes. Withheld votes are listed separately.
      </p>

      <div className="live-vote-count__positions">
        {data.positions.map((position) => {
          const totalVotes = position.candidates.reduce((sum, candidate) => sum + candidate.votes, 0);

          return (
            <section
              className="live-vote-count__position"
              key={position.id}
              aria-labelledby={'live-vote-position-' + position.id}
            >
              <h3 className="live-vote-count__position-title" id={'live-vote-position-' + position.id}>
                {position.title}
              </h3>
              <ul className="live-vote-count__candidates" role="list">
                {position.candidates.map((candidate) => {
                  const share = totalVotes > 0 ? (candidate.votes / totalVotes) * 100 : 0;
                  return (
                    <li className="live-vote-count__candidate" key={candidate.id}>
                      <div className="live-vote-count__candidate-main">
                        <span className="live-vote-count__candidate-name">{candidate.name}</span>
                        <span className="live-vote-count__values">
                          <span className="live-vote-count__votes">
                            {formatVoteCount(candidate.votes)} votes
                          </span>
                          <span className="live-vote-count__share">{share.toFixed(1)}%</span>
                        </span>
                      </div>
                      <div className="live-vote-count__bar" aria-hidden="true">
                        <span
                          className="live-vote-count__bar-fill"
                          style={{ width: share + '%' }}
                        />
                      </div>
                    </li>
                  );
                })}
                <li className="live-vote-count__withheld">
                  <span>Withheld votes</span>
                  <strong>{formatVoteCount(position.withheldVotes ?? 0)}</strong>
                </li>
              </ul>
            </section>
          );
        })}
      </div>
    </section>
  );
}
