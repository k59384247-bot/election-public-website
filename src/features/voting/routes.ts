export function voteHref(tenantId: string, electionId: string): string {
  return `/${encodeURIComponent(tenantId)}/elections/${encodeURIComponent(electionId)}/vote`;
}

export function liveVotesHref(tenantId: string, electionId: string): string {
  return `/${encodeURIComponent(tenantId)}/elections/${encodeURIComponent(electionId)}/live-votes`;
}
