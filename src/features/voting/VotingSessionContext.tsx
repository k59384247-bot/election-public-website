'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import { signInWithCustomToken, getIdToken, setPersistence, inMemoryPersistence } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { ApiRequestError } from '@/lib/apiClient';
import { getErrorDescriptor } from '@/lib/errors';
import {
  initialVotingSessionState,
  votingSessionReducer,
  type OtpFailureCode,
  type VotingSessionAction,
  type VotingSessionState,
} from './votingSessionReducer';
import { validateVoter, verifyOtp, type EmailLinkSession } from './api';
import { clearEmailBrowserToken } from './emailLinkStorage';
import { clearBallotDraft } from './useBallotDraft';

const OTP_FAILURE_CODES: readonly string[] = ['INVALID_OTP', 'OTP_LOCKED', 'OTP_EXPIRED'];
const EMPTY_OTP_DRAFT = ['', '', '', '', '', ''];

function isOtpFailureCode(code: string): code is OtpFailureCode {
  return OTP_FAILURE_CODES.includes(code);
}

export interface VotingSessionContextValue {
  state: VotingSessionState;
  dispatch: Dispatch<VotingSessionAction>;
  submitIdentity: (electionId: string, matricNumber: string, email: string) => Promise<void>;
  submitPublicRegistration: (
    electionId: string,
    email: string,
    registrationData: Record<string, string | number | boolean>
  ) => Promise<void>;
  submitOtpAndExchangeToken: (electionId: string, matricNumber: string, otp: string) => Promise<void>;
  submitPublicOtpAndExchangeToken: (electionId: string, email: string, otp: string) => Promise<void>;
  /**
   * Returns a freshly-minted Firebase ID token for the current voter,
   * refreshed at call time. cast-vote MUST use this rather than the
   * state.idToken captured at OTP-verify time: that frozen string can be
   * well over Firebase's 1-hour expiry by the time the voter reaches
   * "Submit Vote" (ballot paging + review), and the server rejects an
   * expired token with a 401. Throws if there is no live auth session.
   */
  getFreshIdToken: () => Promise<string>;
  reset: () => void;
  /**
   * Not part of the reducer's state machine (it gates no transition) — just
   * the OTP-expiry countdown from validate-voter's response, refreshed by
   * both the initial submit and the OTP screen's resend (same function).
   */
  otpExpiresInSeconds: number | null;
  otpExpiresAt: number | null;
  /** Kept in app memory only; never persisted to browser storage. */
  otpDraft: string[];
  setOtpDraft: Dispatch<SetStateAction<string[]>>;
  clearOtpDraft: () => void;
  /**
   * Increments every time submitIdentity succeeds (initial send or resend).
   * The OTP screen's countdown must restart on resend even when the server
   * returns the same expiresInSeconds value as before (e.g. always 300) —
   * comparing otpExpiresInSeconds alone can't detect that a new send just
   * happened, so this generation counter is what the countdown actually
   * keys its reset off of.
   */
  otpSendCount: number;
  otpDeliveryQueued: boolean | null;
  /**
   * Also not reducer state — OTP_LOCKED clears the reducer back to idle
   * immediately, which unmounts the OTP screen before it could show why.
   * This carries that one-time explanation to whatever renders next (the
   * identity form) so the "show a message explaining why" requirement
   * still lands on the user, just one screen later.
   */
  lockoutNotice: string | null;
  dismissLockoutNotice: () => void;
  acceptEmailLinkSession: (electionId: string, session: EmailLinkSession) => Promise<void>;
  emailLinkExpiresAt: number | null;
}

const VotingSessionContext = createContext<VotingSessionContextValue | null>(null);

export function VotingSessionProvider({
  tenantId,
  children,
}: {
  tenantId: string;
  children: ReactNode;
}) {
  const [state, dispatch] = useReducer(votingSessionReducer, initialVotingSessionState);
  const [otpExpiresInSeconds, setOtpExpiresInSeconds] = useState<number | null>(null);
  const [otpExpiresAt, setOtpExpiresAt] = useState<number | null>(null);
  const [otpDraft, setOtpDraft] = useState<string[]>(EMPTY_OTP_DRAFT);
  const [otpSendCount, setOtpSendCount] = useState(0);
  const clearOtpDraft = useCallback(() => setOtpDraft(EMPTY_OTP_DRAFT), []);
  const [otpDeliveryQueued, setOtpDeliveryQueued] = useState<boolean | null>(null);
  const [lockoutNotice, setLockoutNotice] = useState<string | null>(null);
  const [emailLinkExpiresAt, setEmailLinkExpiresAt] = useState<number | null>(null);
  const emailLinkElectionRef = useRef<string | null>(null);

  const acceptEmailLinkSession = useCallback(async (electionId: string, session: EmailLinkSession) => {
    if (!Number.isFinite(session.expiresAt) || session.expiresAt <= Date.now()) throw new ApiRequestError('TOKEN_EXPIRED', 'Your voting session has expired.', 401);
    await setPersistence(auth, inMemoryPersistence);
    const userCredential = await signInWithCustomToken(auth, session.customToken);
    const idToken = await getIdToken(userCredential.user);
    if (session.expiresAt <= Date.now()) { await auth.signOut(); throw new ApiRequestError('TOKEN_EXPIRED', 'Your voting session has expired.', 401); }
    emailLinkElectionRef.current = electionId;
    setEmailLinkExpiresAt(session.expiresAt);
    setLockoutNotice(null);
    dispatch({ type: 'EMAIL_LINK_SUCCESS', idToken, matricNumber: session.matricNumber, email: session.email });
  }, []);

  const submitIdentity = useCallback(async (electionId: string, matricNumber: string, email: string) => {
    // Failure here has no reducer transition (build spec §8 only defines a
    // success edge out of idle) — the caller catches and shows the
    // VOTER_INELIGIBLE/ALREADY_VOTED/etc. state itself via errors.ts.
    const result = await validateVoter({ tenantId, electionId, matricNumber, email });
    clearOtpDraft();
    setOtpExpiresInSeconds(result.expiresInSeconds);
    setOtpExpiresAt(Date.now() + result.expiresInSeconds * 1000);
    setOtpDeliveryQueued(result.deliveryQueued ?? true);
    setOtpSendCount((count) => count + 1);
    // Guarded to a no-op by the reducer when step isn't 'idle' — this same
    // function doubles as the OTP screen's "resend code" action, which
    // still needs the validateVoter() call and the refreshed countdown
    // above without re-triggering the idle -> otp_pending transition.
    dispatch({ type: 'SUBMIT_IDENTITY_SUCCESS', matricNumber, email });
  }, [tenantId, clearOtpDraft]);

  const submitPublicRegistration = useCallback(
    async (
      electionId: string,
      email: string,
      registrationData: Record<string, string | number | boolean>
    ) => {
      const result = await validateVoter({ tenantId, electionId, email, registrationData });
      clearOtpDraft();
      setOtpExpiresInSeconds(result.expiresInSeconds);
      setOtpExpiresAt(Date.now() + result.expiresInSeconds * 1000);
      setOtpDeliveryQueued(result.deliveryQueued ?? true);
      setOtpSendCount((count) => count + 1);
      dispatch({
        type: 'SUBMIT_IDENTITY_SUCCESS',
        matricNumber: null,
        email,
        registrationData,
      });
    },
    [tenantId, clearOtpDraft]
  );

  const submitOtpAndExchangeToken = useCallback(async (electionId: string, matricNumber: string, otp: string) => {
    let customToken: string;
    try {
      const result = await verifyOtp({
        tenantId,
        electionId,
        matricNumber,
        email: state.email ?? '',
        otp,
      });
      customToken = result.customToken;
    } catch (err) {
      if (err instanceof ApiRequestError && isOtpFailureCode(err.code)) {
        clearOtpDraft();
        if (err.code !== 'INVALID_OTP') {
          setOtpExpiresAt(null);
          setOtpExpiresInSeconds(null);
        }
        if (err.code === 'OTP_LOCKED') {
          setLockoutNotice(getErrorDescriptor(err.code).userMessage);
        }
        dispatch({ type: 'VERIFY_OTP_FAILURE', code: err.code });
      }
      // RATE_LIMITED / NETWORK_ERROR / INTERNAL etc. are not modeled by the
      // reducer at all — rethrow so the form shows them locally instead.
      throw err;
    }

    // The custom-token -> ID-token exchange: this phase's riskiest piece.
    // A failure here is a Firebase/auth-layer problem, not a wrong or
    // expired code, so it must not burn an OTP attempt or move the step —
    // just rethrow for the form to show a generic retry.
    const userCredential = await signInWithCustomToken(auth, customToken);
    const idToken = await getIdToken(userCredential.user);
    clearOtpDraft();
    setOtpExpiresAt(null);
    setOtpExpiresInSeconds(null);
    dispatch({ type: 'VERIFY_OTP_SUCCESS', idToken });
  }, [tenantId, state.email, clearOtpDraft]);

  const submitPublicOtpAndExchangeToken = useCallback(
    async (electionId: string, email: string, otp: string) => {
      let customToken: string;
      try {
        const result = await verifyOtp({ tenantId, electionId, email, otp });
        customToken = result.customToken;
      } catch (err) {
        if (err instanceof ApiRequestError && isOtpFailureCode(err.code)) {
          clearOtpDraft();
          if (err.code !== 'INVALID_OTP') {
            setOtpExpiresAt(null);
            setOtpExpiresInSeconds(null);
          }
          if (err.code === 'OTP_LOCKED') {
            setLockoutNotice(getErrorDescriptor(err.code).userMessage);
          }
          dispatch({ type: 'VERIFY_OTP_FAILURE', code: err.code });
        }
        throw err;
      }

      const userCredential = await signInWithCustomToken(auth, customToken);
      const idToken = await getIdToken(userCredential.user);
      clearOtpDraft();
      setOtpExpiresAt(null);
      setOtpExpiresInSeconds(null);
      dispatch({ type: 'VERIFY_OTP_SUCCESS', idToken });
    },
    [tenantId, clearOtpDraft]
  );

  const getFreshIdToken = useCallback(async () => {
    if (emailLinkExpiresAt !== null && emailLinkExpiresAt <= Date.now()) throw new ApiRequestError('TOKEN_EXPIRED', 'Your voting session has expired.', 401);
    const user = auth.currentUser;
    if (!user) {
      // Unreachable on the normal path — signInWithCustomToken above
      // established this session and we only signOut on terminal steps — but
      // fail loud instead of sending an empty bearer if the invariant breaks.
      throw new Error('No authenticated voter session');
    }
    // forceRefresh: true — always exchange for a brand-new token rather than
    // trusting the SDK's cached one, so clock skew or a token that expired
    // mid-session can never reach cast-vote's verifyIdToken.
    return getIdToken(user, true);
  }, [emailLinkExpiresAt]);

  const reset = useCallback(() => {
    if (emailLinkElectionRef.current) clearEmailBrowserToken(tenantId, emailLinkElectionRef.current);
    emailLinkElectionRef.current = null;
    setEmailLinkExpiresAt(null);
    dispatch({ type: 'RESET' });
    clearOtpDraft();
    setOtpExpiresAt(null);
    setOtpExpiresInSeconds(null);
    setOtpSendCount(0);
    setOtpDeliveryQueued(null);
  }, [tenantId, clearOtpDraft]);

  useEffect(() => {
    if (state.step !== 'otp_pending' || otpExpiresAt === null) return;
    const timer = window.setTimeout(clearOtpDraft, Math.max(0, otpExpiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [clearOtpDraft, otpExpiresAt, state.step]);

  useEffect(() => {
    if (emailLinkExpiresAt === null || !['token_acquired', 'ballot_in_progress'].includes(state.step)) return;
    const timer = window.setTimeout(() => {
      if (emailLinkElectionRef.current) clearBallotDraft(emailLinkElectionRef.current);
      reset();
      setLockoutNotice('Your 30-minute voting session has ended. Reopen your email link or verify with a code to start again.');
      void auth.signOut().catch(() => {});
    }, Math.max(0, emailLinkExpiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [emailLinkExpiresAt, state.step, reset]);

  const dismissLockoutNotice = useCallback(() => {
    setLockoutNotice(null);
  }, []);

  // Build spec §5: no lingering authenticated Firebase session should
  // outlive one voting attempt. Fires once per terminal step reached —
  // fire-and-forget, since there is no recovery UI for a signOut failure at
  // this point (the voting outcome is already final either way).
  useEffect(() => {
    if (state.step === 'voted' || state.step === 'rejected_election_state') {
      if (emailLinkElectionRef.current) clearEmailBrowserToken(tenantId, emailLinkElectionRef.current);
      void auth.signOut().catch(() => {});
    }
  }, [state.step, tenantId]);

  const value = useMemo<VotingSessionContextValue>(
    () => ({
      state,
      dispatch,
      submitIdentity,
      submitPublicRegistration,
      submitOtpAndExchangeToken,
      submitPublicOtpAndExchangeToken,
      getFreshIdToken,
      reset,
      otpExpiresInSeconds,
      otpExpiresAt,
      otpDraft,
      setOtpDraft,
      clearOtpDraft,
      otpSendCount,
      otpDeliveryQueued,
      lockoutNotice,
      dismissLockoutNotice,
      acceptEmailLinkSession,
      emailLinkExpiresAt,
    }),
    [
      state,
      submitIdentity,
      submitPublicRegistration,
      submitOtpAndExchangeToken,
      submitPublicOtpAndExchangeToken,
      getFreshIdToken,
      reset,
      otpExpiresInSeconds,
      otpExpiresAt,
      otpDraft,
      setOtpDraft,
      clearOtpDraft,
      otpSendCount,
      otpDeliveryQueued,
      lockoutNotice,
      dismissLockoutNotice,
      acceptEmailLinkSession,
      emailLinkExpiresAt,
    ]
  );

  return <VotingSessionContext.Provider value={value}>{children}</VotingSessionContext.Provider>;
}

export function useVotingSession(): VotingSessionContextValue {
  const ctx = useContext(VotingSessionContext);
  if (!ctx) {
    throw new Error('useVotingSession must be used within a VotingSessionProvider');
  }
  return ctx;
}
