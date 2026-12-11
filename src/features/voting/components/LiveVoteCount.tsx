'use client';

import { useQuery } from '@tanstack/react-query';
import { getElectionLiveVoteCount } from '@/features/election/api';
import { useTenant } from '@/features/tenant/TenantContext';
import type { PublicElectionStatus } from '@/lib/types';

const STATUSES_TO_POLL = new Set<PublicElectionStatus>([
  'voting_open',
  'voting_paused',
]);

function formatVoteCount(value: number): string {
  return new Intl.NumberFormat('en-NG').format(value);
}

export function LiveVoteCount({
  electionId,
  status,
}: {
  electionId: string;
  status: PublicElectionStatus;
}) {
  const { tenantId } = useTenant();
  const shouldPoll = STATUSES_TO_POLL.has(status);
  const { data, isError } = useQuery({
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

  if (
    isError ||
    !shouldPoll ||
    !data?.enabled ||
    !data.positions ||
    (data.status !== 'voting_open' && data.status !== 'voting_paused')
  ) {
    return null;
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
        Unofficial counts refresh about every 30 seconds.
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
