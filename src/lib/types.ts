/**
 * Shared API types for the election data layer.
 * No React/JSX imports belong in this file.
 */

import type { HeadingFont } from '@/features/tenant/headingFont';

// ---------------------------------------------------------------------------
// Envelope
// ---------------------------------------------------------------------------

export interface ApiSuccess<T, M = undefined> {
  success: true;
  data: T;
  meta?: M;
}

export interface ApiFailure {
  success: false;
  error: {
    code: ApiErrorCode;
    message: string;
    receiptCode?: string;
  };
}

export type ApiEnvelope<T, M = undefined> = ApiSuccess<T, M> | ApiFailure;

// ---------------------------------------------------------------------------
// Error catalog
// ---------------------------------------------------------------------------

export type ApiErrorCode =
  | 'INVALID_ARGUMENT'
  | 'INVALID_REGISTRATION'
  | 'VALIDATION_ERROR'
  | 'DUPLICATE_VOTE'
  | 'TOO_MANY_VOTES_FOR_POSITION'
  | 'INVALID_CANDIDATE'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'VOTER_INELIGIBLE'
  | 'ALREADY_VOTED'
  | 'ELECTION_CLOSED'
  | 'INVALID_OTP'
  | 'OTP_EXPIRED'
  | 'OTP_LOCKED'
  | 'EMAIL_DELIVERY_FAILED'
  | 'LINK_INVALID'
  | 'LINK_USED'
  | 'LINK_EXPIRED'
  | 'TOKEN_EXPIRED'
  | 'INVALID_TENANT'
  | 'TENANT_NOT_FOUND'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'REPORT_NOT_READY'
  | 'INTERNAL';

// ---------------------------------------------------------------------------
// Elections
// ---------------------------------------------------------------------------

export type PublicElectionStatus =
  | 'voting_open'
  | 'voting_paused'
  | 'voting_closed'
  | 'results_published'
  | 'upcoming';

export type ElectionVisibility = 'private' | 'public';

export type RegistrationFieldType = 'text' | 'email' | 'number' | 'select' | 'checkbox';

export interface RegistrationField {
  id: string;
  key: string;
  label: string;
  type: RegistrationFieldType;
  required: boolean;
  options?: string[];
}

export interface CandidateSocialLinks {
  twitter?: string;
  instagram?: string;
  linkedin?: string;
  whatsapp?: string;
  [key: string]: string | undefined;
}

export interface Candidate {
  id: string;
  name: string;
  /** Optional future-facing display data; never included in ballot payloads. */
  matricNumber?: string;
  nickname: string | null;
  manifesto: string;
  photoUrl: string | null;
  campaignVideoUrl: string | null;
  manifestoDocumentUrl: string | null;
  socialLinks: CandidateSocialLinks;
}

export type OrganizationType = 'student' | 'general';

export interface Position {
  id: string;
  title: string;
  description: string;
  order: number;
  maxVotesPerVoter: number;
  candidates: Candidate[];
}

/** Full election payload — GET /active and GET /:electionId */
export interface Election {
  id: string;
  title: string;
  description: string;
  thumbnailUrl: string | null;
  status: PublicElectionStatus;
  /** Public elections collect registration answers; absent means legacy private flow. */
  visibility?: ElectionVisibility;
  registrationFields?: RegistrationField[];
  startDate: string;
  endDate: string;
  votesCast: number;
  contactEmail: string | null;
  contactWhatsapp: string | null;
  contactPhone: string | null;
  positions: Position[];
}

export type PublicAggregateValue = number;
export type LiveVoteDimension = 'byDepartment' | 'byLevel' | 'byGender' | 'byClass';

export interface LiveVoteCountCandidate {
  id: string;
  name: string;
  votes: number;
}

export interface LiveVoteCountDimensionRow {
  group: string;
  registered: PublicAggregateValue;
  voted: PublicAggregateValue;
  nonVoters: PublicAggregateValue;
  turnoutPercent: number | null;
}

export interface LiveVoteCountPosition {
  id: string;
  title: string;
  withheldVotes?: number;
  candidates: LiveVoteCountCandidate[];
}

export interface LiveVoteCountResponse {
  enabled: boolean;
  status: PublicElectionStatus;
  views?: {
    participation: boolean;
    voteBreakdown: boolean;
  };
  summary?: {
    registeredAtOpening?: number | null;
    addedDuringElection?: number | null;
    removedDuringElection?: number | null;
    registeredVoters?: PublicAggregateValue;
    verifiedVoters?: number;
    votesCast?: PublicAggregateValue;
    nonVoters?: PublicAggregateValue;
    turnoutPercent?: number | null;
  };
  turnout?: {
    summary: {
      registered: PublicAggregateValue;
      voted: PublicAggregateValue;
      nonVoters: PublicAggregateValue;
      turnoutPercent: number | null;
    };
    breakdowns?: Partial<Record<LiveVoteDimension, LiveVoteCountDimensionRow[]>>;
  };
  positions?: LiveVoteCountPosition[];
}

/**
 * Summary shape for GET /v1/elections (list endpoint, Appendix A).
 * Deliberately excludes positions/candidates — do not reuse `Election` here.
 */
export interface ElectionSummary {
  id: string;
  title: string;
  description: string;
  thumbnailUrl: string | null;
  status: PublicElectionStatus;
  visibility?: ElectionVisibility;
  startDate: string;
  endDate: string;
  votesCast: number;
}

/** Meta shape attached to paginated list responses. */
export interface PaginationMeta {
  hasMore: boolean;
  nextCursor: string | null;
}

// Public tenant configuration returned by GET /v1/tenants/:tenantId/public.
export interface TenantPublicInfo {
  id: string;
  tenantId: string;
  name: string;
  logoUrl: string | null;
  primaryColor: string | null;
  description: string | null;
  /** Optional for backwards compatibility with older tenant responses. */
  headingFont?: HeadingFont;
  /** Optional for backwards compatibility with older tenant responses. */
  organizationType?: OrganizationType;
}

// ---------------------------------------------------------------------------
// validate-voter
// ---------------------------------------------------------------------------

export interface ValidateVoterRequest {
  electionId: string;
  email: string;
  matricNumber?: string;
  registrationData?: Record<string, string | number | boolean>;
}

export interface ValidateVoterResponse {
  message: string;
  expiresInSeconds: number;
  deliveryQueued?: boolean;
}

// ---------------------------------------------------------------------------
// verify-otp
// ---------------------------------------------------------------------------

export interface VerifyOtpRequest {
  electionId: string;
  email: string;
  otp: string;
  matricNumber?: string;
}

export interface VerifyOtpResponse {
  customToken: string;
  expiresInSeconds: number;
}

// ---------------------------------------------------------------------------
// cast-vote
// ---------------------------------------------------------------------------

export interface CastVoteEntry {
  positionId: string;
  candidateId: string;
}

export interface CastVoteRequest {
  electionId: string;
  votes: CastVoteEntry[];
}

export interface CastVoteResponse {
  message: string;
  receiptCode: string;
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export interface CandidateResult {
  candidateId: string;
  candidateName: string;
  votes: number;
  winner: boolean;
  isTie: boolean;
  percent: number;
}

export interface PositionResult {
  positionId: string;
  positionTitle: string;
  maxVotesPerVoter: number;
  order?: number;
  withheldVotes: number;
  results: CandidateResult[];
}

export interface ElectionResults {
  electionId: string;
  title: string;
  totalVotesCast: number;
  publishedAt?: string | null;
  report?: {
    status: 'unavailable' | 'pending' | 'generating' | 'ready' | 'failed';
    filename: string | null;
    bytes: number | null;
  };
  positions: PositionResult[];
}

export interface ElectionReportDownload { downloadUrl: string; filename: string; bytes: number; }
