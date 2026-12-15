'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getElectionLiveVoteCount } from '@/features/election/api';
import { useTenant } from '@/features/tenant/TenantContext';
import type {
  LiveVoteCountDimensionRow,
  LiveVoteCountPosition,
  LiveVoteDimension,
  PublicAggregateValue,
  PublicElectionStatus,
} from '@/lib/types';

const STATUSES_TO_POLL = new Set<PublicElectionStatus>([
  'voting_open',
  'voting_paused',
]);

const DIMENSIONS: { key: LiveVoteDimension; label: string }[] = [
  { key: 'byDepartment', label: 'Department' },
  { key: 'byLevel', label: 'Level' },
  { key: 'byGender', label: 'Gender' },
  { key: 'byClass', label: 'Class' },
];

type MonitoringView = 'participation' | 'voteBreakdown';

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

function formatAggregate(value: PublicAggregateValue | undefined): string {
  if (typeof value === 'number') return new Intl.NumberFormat('en-NG').format(value);
  return value ?? '—';
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="live-monitoring__summary-card">
      <span className="live-monitoring__summary-label">{label}</span>
      <strong className="live-monitoring__summary-value">{value}</strong>
    </div>
  );
}

function TurnoutBreakdown({
  breakdowns,
}: {
  breakdowns: Partial<Record<LiveVoteDimension, LiveVoteCountDimensionRow[]>>;
}) {
  const availableDimensions = DIMENSIONS.filter(({ key }) => (breakdowns[key]?.length ?? 0) > 0);
  if (availableDimensions.length === 0) {
    return <p className="live-monitoring__empty">No participation breakdowns are available for this election.</p>;
  }

  return (
    <div className="live-monitoring__participation-breakdowns">
      {availableDimensions.map(({ key, label }) => (
        <section className="live-monitoring__dimension" key={key}>
          <h4 className="live-monitoring__dimension-title">By {label.toLowerCase()}</h4>
          <div className="live-monitoring__table-wrap">
            <table className="live-monitoring__table">
              <thead>
                <tr>
                  <th scope="col">{label}</th>
                  <th scope="col">Registered</th>
                  <th scope="col">Voted</th>
                  <th scope="col">Non-voters</th>
                  <th scope="col">Turnout</th>
                </tr>
              </thead>
              <tbody>
                {(breakdowns[key] ?? []).map((row) => (
                  <tr key={row.group}>
                    <th scope="row">{row.group}</th>
                    <td>{formatAggregate(row.registered)}</td>
                    <td>{formatAggregate(row.voted)}</td>
                    <td>{formatAggregate(row.nonVoters)}</td>
                    <td>{row.turnoutPercent === null ? '—' : String(row.turnoutPercent) + '%'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}

function PositionVoteBreakdown({ position }: { position: LiveVoteCountPosition }) {
  const totalCandidateVotes = position.candidates.reduce((sum, candidate) => sum + candidate.votes, 0);

  return (
    <section
      className="live-vote-count__position"
      aria-labelledby={'live-vote-position-' + position.id}
    >
      <h3 className="live-vote-count__position-title" id={'live-vote-position-' + position.id}>
        {position.title}
      </h3>

      <ul className="live-vote-count__candidates" role="list">
        {position.candidates.map((candidate) => {
          const share = totalCandidateVotes > 0 ? (candidate.votes / totalCandidateVotes) * 100 : 0;
          return (
            <li className="live-vote-count__candidate" key={candidate.id}>
              <div className="live-vote-count__candidate-main">
                <span className="live-vote-count__candidate-name">{candidate.name}</span>
                <span className="live-vote-count__values">
                  <span className="live-vote-count__votes">
                    {new Intl.NumberFormat('en-NG').format(candidate.votes)} votes
                  </span>
                  <span className="live-vote-count__share">{share.toFixed(1)}%</span>
                </span>
              </div>
              <div className="live-vote-count__bar" aria-hidden="true">
                <span className="live-vote-count__bar-fill" style={{ width: share + '%' }} />
              </div>
            </li>
          );
        })}
        <li className="live-vote-count__withheld">
          <span>Withheld votes</span>
          <strong>{new Intl.NumberFormat('en-NG').format(position.withheldVotes ?? 0)}</strong>
        </li>
      </ul>
    </section>
  );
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
  const [selectedView, setSelectedView] = useState<MonitoringView>('participation');

  if (showUnavailable && isError && !data) {
    return (
      <section className="live-vote-count live-vote-count--state" role="status">
        <h2 className="live-vote-count__title">Live Monitoring unavailable</h2>
        <p>Live monitoring could not be loaded right now. Please try again.</p>
        <button className="live-vote-count__retry" type="button" onClick={() => void refetch()}>
          Try again
        </button>
      </section>
    );
  }

  if (showUnavailable && isLoading) {
    return (
      <section className="live-vote-count live-vote-count--state" role="status" aria-busy="true">
        <h2 className="live-vote-count__title">Loading Live Monitoring…</h2>
      </section>
    );
  }

  const views = data?.views ?? {
    participation: false,
    voteBreakdown: Array.isArray(data?.positions),
  };
  const hasParticipation = views.participation && !!data?.turnout;
  const hasVoteBreakdown = views.voteBreakdown && Array.isArray(data?.positions);
  if (!shouldPoll || !data?.enabled || !responseIsLive || (!hasParticipation && !hasVoteBreakdown)) {
    if (!showUnavailable) return null;
    const message = !shouldPoll || (data && !responseIsLive)
      ? 'Live Monitoring is available while voting is open or paused.'
      : 'Public Live Monitoring is not enabled for this election.';
    return (
      <section className="live-vote-count live-vote-count--state" role="status">
        <h2 className="live-vote-count__title">Live Monitoring unavailable</h2>
        <p>{message}</p>
      </section>
    );
  }

  const isPaused = data.status === 'voting_paused';
  const viewOptions = [
    ...(hasParticipation ? [{ id: 'participation' as const, label: 'Participation' }] : []),
    ...(hasVoteBreakdown ? [{ id: 'voteBreakdown' as const, label: 'Vote breakdown' }] : []),
  ];
  const defaultView: MonitoringView = hasParticipation ? 'participation' : 'voteBreakdown';
  const activeView = viewOptions.some((view) => view.id === selectedView) ? selectedView : defaultView;
  const turnout = data.turnout?.summary;
  const isPublicRegistration = typeof data.summary?.verifiedVoters === 'number';
  const hasRosterSummary = data.summary?.registeredVoters !== undefined || hasParticipation;
  const summaryTurnoutPercent = data.summary?.turnoutPercent ?? turnout?.turnoutPercent;
  const sectionHeading = activeView === 'voteBreakdown' ? 'Vote breakdown' : 'Participation';

  return (
    <section className="live-vote-count live-monitoring" aria-labelledby="live-vote-count-title">
      <div className="live-vote-count__header">
        <h2 className="live-vote-count__title" id="live-vote-count-title">
          Live Monitoring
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
          : 'Unofficial aggregates refresh about every 30 seconds.'}
      </p>
      {hasVoteBreakdown ? (
        <p className="live-vote-count__legend">
          Percentages show each candidate&apos;s share of candidate votes. Withheld votes are listed separately.
        </p>
      ) : null}

      {(hasRosterSummary || isPublicRegistration) ? (
        <div className="live-monitoring__summary" aria-label="Election participation summary">
          {hasRosterSummary ? (
            <>
              <SummaryCard label="Registered voters" value={formatAggregate(data.summary?.registeredVoters ?? turnout?.registered)} />
              <SummaryCard label="Voted" value={formatAggregate(data.summary?.votesCast ?? turnout?.voted)} />
              <SummaryCard label="Non-voters" value={formatAggregate(data.summary?.nonVoters ?? turnout?.nonVoters)} />
              <SummaryCard
                label="Turnout"
                value={summaryTurnoutPercent === null || summaryTurnoutPercent === undefined ? '—' : String(summaryTurnoutPercent) + '%'}
              />
            </>
          ) : (
            <>
              <SummaryCard label="Verified voters" value={formatAggregate(data.summary?.verifiedVoters)} />
              <SummaryCard label="Votes cast" value={formatAggregate(data.summary?.votesCast)} />
            </>
          )}
        </div>
      ) : null}

      {viewOptions.length > 1 ? (
        <div className="live-monitoring__view-switch" role="group" aria-label="Live Monitoring sections">
          {viewOptions.map((view) => (
            <button
              type="button"
              key={view.id}
              className={activeView === view.id ? 'is-active' : ''}
              aria-pressed={activeView === view.id}
              onClick={() => setSelectedView(view.id)}
            >
              {view.label}
            </button>
          ))}
        </div>
      ) : null}

      <section className="live-monitoring__section" aria-labelledby="live-monitoring-section-title">
        <h3 className="live-monitoring__section-title" id="live-monitoring-section-title">{sectionHeading}</h3>
        {activeView === 'participation' ? (
          hasParticipation
            ? <TurnoutBreakdown breakdowns={data.turnout?.breakdowns ?? {}} />
            : <p className="live-monitoring__empty">Participation details are unavailable for this election.</p>
        ) : (
          <div className="live-vote-count__positions">
            {(data.positions ?? []).map((position) => (
              <PositionVoteBreakdown key={position.id} position={position} />
            ))}
            {(data.positions?.length ?? 0) === 0 ? (
              <p className="live-monitoring__empty">No vote positions are available.</p>
            ) : null}
          </div>
        )}
      </section>
    </section>
  );
}
