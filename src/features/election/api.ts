/**
 * The ONLY module allowed to know that election summaries live at
 * GET /v1/elections. Everything else (hooks, components) goes through
 * `getElections` or the complete-snapshot helper below.
 */

import { apiRequest } from '@/lib/apiClient';
import type {
  Election,
  ElectionSummary,
  PaginationMeta,
  ElectionResults,
  ElectionReportDownload,
  LiveVoteCountResponse,
} from '@/lib/types';
import { fetchAllCursorPages } from './pagination';

const DEFAULT_LIMIT = 12;

export interface GetElectionsParams {
  tenantId: string;
  cursor?: string;
  limit?: number;
  /** Forwarded to apiRequest for ISR on the initial server-rendered fetch. */
  revalidate?: number;
}

export interface GetElectionsResult {
  data: ElectionSummary[];
  meta: PaginationMeta;
}

export async function getElections({
  tenantId,
  cursor,
  limit = DEFAULT_LIMIT,
  revalidate,
}: GetElectionsParams): Promise<GetElectionsResult> {
  const { data, meta } = await apiRequest<ElectionSummary[], PaginationMeta>(
    '/v1/elections',
    {
      query: { limit, cursor },
      tenantId,
      revalidate,
    }
  );

  return {
    data,
    meta: meta ?? { hasMore: false, nextCursor: null },
  };
}

/** Fetch a complete list snapshot by following the API cursor. */
export async function getAllElections({
  tenantId,
  limit,
  revalidate,
}: {
  tenantId: string;
  /** API page size used while building the complete snapshot. */
  limit?: number;
  revalidate?: number;
}): Promise<GetElectionsResult> {
  return fetchAllCursorPages(
    ({ cursor, limit: pageLimit }) =>
      getElections({ tenantId, cursor, limit: pageLimit, revalidate }),
    { limit }
  );
}

/**
 * Full election detail — positions (each with maxVotesPerVoter) and their
 * candidates. Used by the ballot/review/receipt screens, which need data
 * `ElectionSummary` deliberately excludes.
 */
export async function getElectionById(tenantId: string, electionId: string): Promise<Election> {
  const { data } = await apiRequest<Election>(`/v1/elections/${encodeURIComponent(electionId)}`, {
    tenantId, cache: 'no-store',
  });
  return data;
}

/**
 * Current candidate and withheld totals are returned only when the election
 * manager has enabled public live counts and voting is open or paused.
 */
export async function getElectionLiveVoteCount(
  tenantId: string,
  electionId: string,
): Promise<LiveVoteCountResponse> {
  const { data } = await apiRequest<LiveVoteCountResponse>(
    '/v1/elections/' + encodeURIComponent(electionId) + '/live-tallies',
    { tenantId, cache: 'no-store' }
  );
  return data;
}

/** Visibility check for voting-page links; does not load any live tally documents. */
export async function getElectionLiveMonitoringStatus(
  tenantId: string,
  electionId: string,
): Promise<Pick<LiveVoteCountResponse, 'enabled' | 'status'>> {
  const { data } = await apiRequest<Pick<LiveVoteCountResponse, 'enabled' | 'status'>>(
    '/v1/elections/' + encodeURIComponent(electionId) + '/live-tallies',
    { tenantId, query: { metadataOnly: 'true' }, cache: 'no-store' }
  );
  return data;
}

/** Published aggregates only; never requests or downloads a PDF. */
export async function getElectionResults(tenantId: string, electionId: string): Promise<ElectionResults> {
  const { data } = await apiRequest<ElectionResults>(`/v1/elections/${encodeURIComponent(electionId)}/results`, {
    tenantId, cache: 'no-store',
  });
  return data;
}

/** Called on explicit download only. The API returns a short-lived Storage URL. */
export async function getElectionReportDownload(tenantId: string, electionId: string): Promise<ElectionReportDownload> {
  const { data } = await apiRequest<ElectionReportDownload>(`/v1/elections/${encodeURIComponent(electionId)}/results/report`, {
    tenantId, cache: 'no-store',
  });
  return data;
}
