'use client';

import Link from 'next/link';
import { Activity, ArrowRight } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { getElectionLiveMonitoringStatus } from '@/features/election/api';
import { liveVotesHref } from '../routes';
import { useTenant } from '@/features/tenant/TenantContext';
import type { PublicElectionStatus } from '@/lib/types';

function isLiveStatus(status: PublicElectionStatus | undefined): boolean {
  return status === 'voting_open' || status === 'voting_paused';
}

export function LiveVoteCountLink({
  electionId,
  status,
  className = '',
}: {
  electionId: string;
  status: PublicElectionStatus;
  className?: string;
}) {
  const { tenantId } = useTenant();
  const { data, isError } = useQuery({
    queryKey: ['public-election-live-monitoring-status', tenantId, electionId],
    queryFn: () => getElectionLiveMonitoringStatus(tenantId, electionId),
    enabled: (query) => isLiveStatus(status) && (
      !query.state.data || isLiveStatus(query.state.data.status)
    ),
    retry: false,
    staleTime: 0,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });

  if (isError || !data?.enabled || !isLiveStatus(status) || !isLiveStatus(data.status)) {
    return null;
  }

  return (
    <Link className={`live-vote-link ${className}`.trim()} href={liveVotesHref(tenantId, electionId)}>
      <Activity className="live-vote-link__icon" aria-hidden="true" />
      <span>Live Monitoring</span>
      <ArrowRight className="live-vote-link__arrow" aria-hidden="true" />
    </Link>
  );
}
