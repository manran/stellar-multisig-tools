import { displayTimestamp } from './stellar/displayFormat';
import { HumanTime, HumanDeadline } from './HumanTime';
/* Hallmark · pre-emit critique: P5 H4 E5 S5 R5 V4 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  CheckCircle2,
  CircleAlert,
  ClipboardCopy,
  RefreshCw,
  Share2,
  X,
} from 'lucide-react';
import ActivityRetentionNotice from './ActivityRetentionNotice';
import PrivateNoteCard from './PrivateNoteCard';
import { ActionButton, NetworkFact, PageHeader, RequestStatusBadge, WorkflowProgress } from './MultiSigUi';
import RequestAdvancedPanel from './RequestAdvancedPanel';
import RequestGateView from './RequestGateView';
import RequestSubmissionPanel from './RequestSubmissionPanel';
import ReviewTransactionSummary from './ReviewTransactionSummary';
import SaintSecurityTimeline from './SaintSecurityTimeline';
import SigningGuidance from './SigningGuidance';
import StellarWorkspaceShell from './StellarWorkspaceShell';
import { useStellarWallet } from './StellarWalletContext';
import { errorMessage } from './stellar/errorMessage';
import { horizonTransactionUrl } from '@multisig-tools/stellar-core/horizon';
import { fixedClientStellarDeploymentNetwork } from '@multisig-tools/stellar-core/deploymentNetwork';
import { isWalletUserRejected } from './stellar/walletKit';
import type { PrivateCommitmentRecord } from '@multisig-tools/stellar-core/privateCommitment';
import type { PrivateNoteRevision } from '@multisig-tools/stellar-core/privateNote';
import { privateSessionAddressHeaders } from '@multisig-tools/stellar-core/privateSessionTransport';
import {
  loadTransactionSourceAnalyses,
  projectTransactionReviewAuthorizationStatus,
} from '@multisig-tools/stellar-core/transactionReviewAnalysis';
import type { SourceAnalysis } from '@multisig-tools/stellar-core/transactionReviewAnalysis';
import { applyRequestLocalEffects } from './stellar/requestLocalEffects';
import { invalidateSignerAccountsCache } from '@multisig-tools/stellar-core/signerAccounts';
import type {
  AssignSigningRequestResponse,
  ContributeSigningRequestResponse,
  CreateSigningRequestResponse,
  RemindSigningRequestResponse,
  SigningRequestApiError,
  SigningRequestAssignment,
  SigningRequestNotificationSummary,
  SigningRequestSnapshot,
  SigningRequestStatus,
  SubmitSigningRequestResponse,
} from '@multisig-tools/stellar-core/requestTypes';
import type { StellarNetwork } from '@multisig-tools/stellar-core/types';
import type { SorobanEffectsDiff } from '@multisig-tools/stellar-core/sorobanEffects';
import { analyzeTransactionAuthorization } from '@multisig-tools/stellar-core/transactionAuthorization';
import { inspectTransactionXdr } from '@multisig-tools/stellar-core/transactionXdr';
import { proposalWorkflowStage } from './stellar/humanWorkflow';
import { describeInboxRequest, proposalNextStep } from './stellar/inboxRequestPresentation';
import { proposalWalletSigningState } from './stellar/proposalAuthorizationPresentation';
import type { TransactionXdrInspection } from '@multisig-tools/stellar-core/transactionXdr';
import { isCurrentWorkspaceNavigationState, navigateWorkspace, stellarHref } from './workspaceNavigation';

import {
  apiJson,
  displayRequestId,
  isClosedCapabilityStatus,
  parseRequestLocator,
  REQUEST_POLL_INTERVAL_MS,
  RequestApiError,
  requestHeaders,
  requestLocatorString,
  requestNavigationState,
  requestUrl,
  sameOriginReturnTarget,
  stellarExpertTransactionUrl,
} from './stellar/requestLocatorClient';
import type { ClosedCapability } from './stellar/requestLocatorClient';

export default function RequestApp() {
  const legacyId = new URLSearchParams(window.location.search).get('request') ?? '';
  const initialLocator = window.location.hash.slice(1) || (/^[0-9A-HJKMNP-TV-Z]{16}$/i.test(legacyId) ? legacyId : '');
  const initialRequest = parseRequestLocator(initialLocator);
  const navigation = useMemo(() => requestNavigationState(initialRequest.id), []);
  const returnTarget = useMemo(() => navigation.returnTarget ?? sameOriginReturnTarget(), [navigation]);
  const initialPreview = navigation.preview;
  const activeLoad = useRef<AbortController | null>(null);
  const activePoll = useRef<AbortController | null>(null);
  const snapshotRevision = useRef(0);
  const accessScopeRef = useRef({});
  const accessScope = accessScopeRef.current;
  const [requestLocator, setRequestLocator] = useState(initialLocator);
  const [capability, setCapability] = useState(initialRequest.capability);
  const [shareable, setShareable] = useState(Boolean(initialRequest.capability));
  const [activityBound, setActivityBound] = useState(navigation.activityBound);
  const [shareJustCreated, setShareJustCreated] = useState(navigation.justCreated);
  const [assignmentApiAvailable, setAssignmentApiAvailable] = useState(false);
  const [assignments, setAssignments] = useState<SigningRequestAssignment[]>([]);
  const [notifications, setNotifications] = useState<SigningRequestNotificationSummary[]>([]);
  const [storedSnapshot, setSnapshot] = useState<SigningRequestSnapshot | null>(initialPreview);
  const [privateNote, setPrivateNote] = useState<PrivateNoteRevision | null>(null);
  const [privateCommitment, setPrivateCommitment] = useState<PrivateCommitmentRecord | null>(null);
  const [inspection, setInspection] = useState<TransactionXdrInspection | null>(() =>
    initialPreview ? inspectTransactionXdr(initialPreview.mergedXdr, initialPreview.network) : null,
  );
  const [sourceAnalyses, setSourceAnalyses] = useState<SourceAnalysis[]>([]);
  const [signedXdr, setSignedXdr] = useState('');
  const [showXdrQr, setShowXdrQr] = useState(false);
  const [reviewComplete, setReviewComplete] = useState(() => Boolean(
    navigation.justCreated || navigation.focusSignerFollowup || (initialPreview && initialPreview.status !== 'awaiting_signatures'),
  ));
  const [loading, setLoading] = useState(Boolean(initialRequest.capability));
  const [requestNeedsUnlock, setRequestNeedsUnlock] = useState(Boolean(
    initialRequest.id && !initialRequest.capability && !initialPreview,
  ));
  const [contributing, setContributing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitArmed, setSubmitArmed] = useState(false);
  const [mainnetConfirmed, setMainnetConfirmed] = useState(false);
  const [submissionEffectsDiff, setSubmissionEffectsDiff] = useState<SorobanEffectsDiff | null>(null);
  const [requestAccessDenied, setRequestAccessDenied] = useState(false);
  const [closedCapability, setClosedCapability] = useState<ClosedCapability | null>(null);
  const [error, setError] = useState('');
  const [contributionMessage, setContributionMessage] = useState('');
  const [contributionGrantExpiresAt, setContributionGrantExpiresAt] = useState<number | null>(null);
  const [copied, setCopied] = useState<'link' | 'xdr' | null>(null);
  const [focusSection, setFocusSection] = useState<'review' | 'signatures' | 'submission' | 'confirmation' | 'issue' | null>(navigation.focusSignerFollowup ? 'signatures' : null);
  const [pendingRetention, setPendingRetention] = useState<{ id: string; address: string } | null>(null);
  const {
    address: walletAddress,
    network: walletNetwork,
    networkSource: walletNetworkSource,
    busy: walletBusy,
    error: walletError,
    connect: connectWallet,
    sign: signWithWallet,
    privateUnlocked,
    unlock,
    lock,
  } = useStellarWallet();

  const viewerRef = useRef({ address: walletAddress, network: walletNetwork, unlocked: privateUnlocked });
  if (viewerRef.current.address !== walletAddress || viewerRef.current.network !== walletNetwork || viewerRef.current.unlocked !== privateUnlocked) {
    viewerRef.current = { address: walletAddress, network: walletNetwork, unlocked: privateUnlocked };
  }
  const viewer = viewerRef.current;
  const [loadedViewer, setLoadedViewer] = useState<typeof viewer | null>(null);
  const snapshot = loadedViewer === viewer && (capability || privateUnlocked) ? storedSnapshot : null;

  function isCurrentView() {
    return viewerRef.current === viewer && accessScopeRef.current === accessScope;
  }

  const authorization = useMemo(() => {
    if (!snapshot || !inspection) return null;
    return analyzeTransactionAuthorization(snapshot.mergedXdr, snapshot.network, inspection, sourceAnalyses);
  }, [snapshot, inspection, sourceAnalyses]);
  const walletSigningState = proposalWalletSigningState(authorization, sourceAnalyses, walletAddress);
  const walletAlreadySigned = walletSigningState === 'signed';
  const signaturesComplete = Boolean(
    authorization?.coreAuthorizationValid
    || snapshot?.status === 'ready'
    || snapshot?.status === 'waiting_preconditions'
    || snapshot?.status === 'submitted',
  );
  const proposalDescription = useMemo(() => snapshot ? describeInboxRequest(snapshot) : null, [snapshot]);
  const authorizationStatus = projectTransactionReviewAuthorizationStatus(authorization);
  const isSorobanTransaction = Boolean(inspection?.operations.some((operation) => operation.type === 'invokeHostFunction'));
  const executionAlreadyRoutedToMst = snapshot?.execution?.mode === 'multisigtools' || isSorobanTransaction;
  const workflowStage = snapshot
    ? proposalWorkflowStage(snapshot.status, { reviewComplete, signaturesComplete })
    : 'sign';
  const requestNetwork = snapshot?.network ?? closedCapability?.network ?? null;
  const deploymentNetwork = fixedClientStellarDeploymentNetwork();
  const privateReadyForRequest = Boolean(privateUnlocked && requestNetwork && walletNetwork === requestNetwork);
  const isDelegatedProposer = Boolean(snapshot?.proposerAddress && walletAddress === snapshot.proposerAddress
    && privateReadyForRequest && walletSigningState !== 'can_sign' && walletSigningState !== 'signed');
  const canCoordinateSigners = Boolean(privateReadyForRequest && walletAddress && assignmentApiAvailable);
  const nextStep = isDelegatedProposer && reviewComplete && snapshot?.status === 'awaiting_signatures'
    ? {
        heading: 'Next step',
        title: 'Treasury signatures needed',
        detail: 'You requested this payment. Invite eligible Treasury signers or follow up with people you already asked.',
        action: { label: 'Invite or remind signers', target: 'signatures' as const },
      }
    : isDelegatedProposer && reviewComplete && snapshot?.status === 'ready'
      ? {
          heading: 'Current status',
          title: 'Approved · waiting for submission',
          detail: 'The required Stellar signatures are present. An authorized signer can submit this payment.',
          action: { label: 'View submission status', target: 'submission' as const },
        }
      : snapshot ? proposalNextStep(snapshot.status, {
    reviewComplete,
    walletAlreadySigned,
    isCreator: Boolean(walletAddress && (walletAddress === snapshot.creatorAddress || walletAddress === snapshot.proposerAddress)),
    canCoordinate: canCoordinateSigners,
    walletSigningState,
    executionMode: snapshot.execution?.mode,
    executionRoutedToMst: executionAlreadyRoutedToMst,
    statusReason: snapshot.statusReason,
  }) : null;
  const walletNetworkMismatch = Boolean(
    snapshot
    && walletAddress
    && walletNetwork
    && walletNetworkSource === 'wallet'
    && walletNetwork !== snapshot.network,
  );
  const reviewContinueLabel = snapshot?.status === 'submitted'
    ? 'Back to submitted transaction'
    : snapshot?.status === 'ready'
      ? 'Back to submission'
      : signaturesComplete
        ? 'Back to signature status'
        : 'Continue to signatures';
  const activeCapabilityNeedsActivity = Boolean(
    snapshot
    && capability
    && shareable
    && !activityBound
    && !walletAlreadySigned
    && !isClosedCapabilityStatus(snapshot.status),
  );
  const terminalCapability = Boolean(
    snapshot
    && capability
    && isClosedCapabilityStatus(snapshot.status),
  );

  async function applySnapshot(next: SigningRequestSnapshot) {
    if (!isCurrentView()) return false;
    const revision = ++snapshotRevision.current;
    const parsed = inspectTransactionXdr(next.mergedXdr, next.network);
    const sameRequest = snapshot?.id === next.id;
    const reviewedAtCreation = navigation.justCreated && viewer.unlocked
      && navigation.reviewedByAddress === viewer.address
      && viewer.network === next.network
      && initialPreview?.transactionHash === next.transactionHash
      && initialPreview.network === next.network;
    if (next.status !== 'awaiting_signatures') setReviewComplete(true);
    else if (!sameRequest) setReviewComplete(reviewedAtCreation);
    if (next.status !== 'awaiting_signatures' || !sameRequest) setContributionMessage('');
    setSnapshot(next);
    setLoadedViewer(viewer);
    setInspection(parsed);
    if (!sameRequest) setSourceAnalyses([]);
    window.history.replaceState({
      ...(window.history.state ?? {}),
      requestPreview: next,
    }, '');
    const analyses = await loadTransactionSourceAnalyses(parsed, next.network);
    if (!isCurrentView() || snapshotRevision.current !== revision) return false;
    setSourceAnalyses(analyses);
    return true;
  }

  function clearPrivateRequestView(invalidateAccess = true) {
    if (invalidateAccess) {
      accessScopeRef.current = {};
      activeLoad.current?.abort();
    }
    snapshotRevision.current += 1;
    activePoll.current?.abort();
    setLoading(false);
    setSnapshot(null);
    setInspection(null);
    setPrivateNote(null);
    setPrivateCommitment(null);
    setAssignmentApiAvailable(false);
    setAssignments([]);
    setNotifications([]);
    setSourceAnalyses([]);
  }

  function applyClosedCapabilityError(cause: RequestApiError) {
    const status = cause.requestStatus && isClosedCapabilityStatus(cause.requestStatus)
      ? cause.requestStatus
      : null;
    setClosedCapability({ network: cause.network ?? null, status });
    setRequestAccessDenied(false);
    setRequestNeedsUnlock(false);
    clearPrivateRequestView();
    setShareable(false);
    setError('');
  }

  async function load(locatorValue = requestLocator) {
    activeLoad.current?.abort();
    const locator = parseRequestLocator(locatorValue);
    if (!locator.id) return;
    if (snapshot?.id && snapshot.id !== locator.id) setContributionGrantExpiresAt(null);
    if (!locator.capability && !privateUnlocked) {
      setRequestLocator(locator.id);
      setCapability('');
      setShareable(false);
      setActivityBound(false);
      setRequestAccessDenied(false);
      setClosedCapability(null);
      setRequestNeedsUnlock(true);
      clearPrivateRequestView();
      setLoading(false);
      setError('');
      setContributionMessage('');
      return;
    }
    setRequestNeedsUnlock(false);
    setLoading(true);
    setRequestAccessDenied(false);
    setClosedCapability(null);
    setError('');
    setContributionMessage('');
    const controller = new AbortController();
    activeLoad.current = controller;
    try {
      const body = await apiJson<CreateSigningRequestResponse>(await fetch('/api/request', {
        cache: 'no-store',
        headers: requestHeaders(locator.id, locator.capability, walletAddress),
        signal: controller.signal,
      }));
      if (controller.signal.aborted || !isCurrentView()) return;
      if (
        locator.capability
        && body.access?.activityBound
        && isClosedCapabilityStatus(body.request.status)
      ) {
        navigateWorkspace('/activity');
        return;
      }
      if (!await applySnapshot(body.request) || controller.signal.aborted) return;
      setPrivateNote(body.context?.privateNote ?? null);
      setPrivateCommitment(body.context?.privateCommitment ?? null);
      setAssignmentApiAvailable(Boolean(body.coordination));
      setAssignments(body.coordination?.assignments ?? []);
      setNotifications(body.coordination?.notifications ?? []);
      const normalized = requestLocatorString(body.request.id, locator.capability);
      setRequestLocator(normalized);
      setCapability(locator.capability);
      setShareable(body.access?.shareable ?? Boolean(locator.capability));
      setActivityBound(body.access?.activityBound ?? false);
      setContributionGrantExpiresAt(body.access?.contributionGrantExpiresAt ?? null);
      window.history.replaceState(window.history.state ?? {}, '', requestUrl(body.request.id, locator.capability));
    } catch (cause) {
      if (controller.signal.aborted || !isCurrentView()) return;
      if (cause instanceof RequestApiError && cause.code === 'request_capability_closed') {
        applyClosedCapabilityError(cause);
        return;
      }
      const accessDenied = cause instanceof RequestApiError && cause.code === 'request_access_denied';
      setRequestNeedsUnlock(false);
      setRequestAccessDenied(accessDenied);
      if (accessDenied) {
        clearPrivateRequestView();
      } else if (!initialPreview) {
        setSnapshot(null);
        setInspection(null);
      }
      setPrivateNote(null);
      setPrivateCommitment(null);
      setSourceAnalyses([]);
      if (!accessDenied) {
        setError(errorMessage(cause, 'Unable to open this shared transaction.'));
      }
    } finally {
      if (activeLoad.current === controller && isCurrentView()) {
        setLoading(false);
        activeLoad.current = null;
      }
    }
  }

  useEffect(() => {
    if (loadedViewer !== viewer) {
      clearPrivateRequestView(false);
      setContributing(false);
      setSubmitting(false);
      setSubmitArmed(false);
      setMainnetConfirmed(false);
      setContributionMessage('');
      setSubmissionEffectsDiff(null);
    }
    if (requestLocator.trim()) void load(requestLocator);
    return () => activeLoad.current?.abort();
  }, [viewer]);

  useEffect(() => {
    if (!focusSection) return;
    const section = document.getElementById(`proposal-${focusSection}`);
    if (!section) return;
    section.focus({ preventScroll: true });
    section.scrollIntoView({ block: 'start' });
    setFocusSection(null);
  }, [focusSection, reviewComplete, snapshot?.id, inspection, sourceAnalyses.length]);

  useEffect(() => {
    if (!pendingRetention || !privateReadyForRequest || !snapshot) return;
    setPendingRetention(null);
    if (pendingRetention.id === snapshot.id && pendingRetention.address === walletAddress) void saveToActivity();
  }, [pendingRetention, privateReadyForRequest, snapshot?.id, walletAddress]);

  useEffect(() => {
    setSubmitArmed(false);
    setMainnetConfirmed(false);
    setSubmissionEffectsDiff(null);
    setShowXdrQr(false);
  }, [snapshot?.transactionHash, snapshot?.network]);

  useEffect(() => {
    if (!snapshot) return;
    if (snapshot.status !== 'awaiting_signatures' || walletAlreadySigned) setReviewComplete(true);
  }, [snapshot?.id, snapshot?.status, walletAlreadySigned]);

  useEffect(() => {
    if (!snapshot || snapshot.status !== 'submitted') return;
    applyRequestLocalEffects(sessionStorage, localStorage, snapshot.id, snapshot.network);
  }, [snapshot?.id, snapshot?.status, snapshot?.network]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), 2_000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!snapshot || (!capability && !privateUnlocked) || (
      snapshot.status !== 'awaiting_signatures'
      && snapshot.status !== 'waiting_preconditions'
    )) return;
    const id = snapshot.id;
    const currentMergedXdr = snapshot.mergedXdr;
    const currentStatus = snapshot.status;
    const controller = new AbortController();
    activePoll.current = controller;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void (async () => {
        try {
          const body = await apiJson<CreateSigningRequestResponse>(await fetch('/api/request', {
            cache: 'no-store',
            headers: requestHeaders(id, capability, walletAddress),
            signal: controller.signal,
          }));
          if (controller.signal.aborted || !isCurrentView()) return;
          const requestChanged = body.request.mergedXdr !== currentMergedXdr
            || body.request.status !== currentStatus;
          if (requestChanged) {
            if (!await applySnapshot(body.request) || controller.signal.aborted) return;
          }
          else setSnapshot(body.request);
          setPrivateNote(body.context?.privateNote ?? null);
          setPrivateCommitment(body.context?.privateCommitment ?? null);
          setAssignmentApiAvailable(Boolean(body.coordination));
          setAssignments(body.coordination?.assignments ?? []);
          setNotifications(body.coordination?.notifications ?? []);
          if (body.access) {
            setShareable(body.access.shareable);
            setActivityBound(body.access.activityBound ?? false);
            setContributionGrantExpiresAt(body.access.contributionGrantExpiresAt ?? null);
          }
        } catch (cause) {
          if (controller.signal.aborted || !isCurrentView()) return;
          if (cause instanceof RequestApiError && cause.code === 'request_capability_closed') {
            applyClosedCapabilityError(cause);
          } else if (cause instanceof RequestApiError && cause.code === 'request_access_denied') {
            clearPrivateRequestView();
            setRequestAccessDenied(true);
            setRequestNeedsUnlock(false);
          }
          // Keep the last known state for transient failures; explicit refresh surfaces them.
        }
      })();
    }, REQUEST_POLL_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
      controller.abort();
      if (activePoll.current === controller) activePoll.current = null;
    };
  }, [snapshot?.id, snapshot?.status, snapshot?.mergedXdr, capability, viewer]);

  function submitLookup(event: FormEvent) {
    event.preventDefault();
    setShareJustCreated(false);
    void load();
  }

  async function saveToActivity() {
    if (!snapshot || !walletAddress) return;
    setLoading(true);
    setError('');
    try {
      const body = await apiJson<CreateSigningRequestResponse>(await fetch('/api/request', {
        method: 'PATCH',
        headers: requestHeaders(snapshot.id, capability, walletAddress, true),
        body: JSON.stringify({ retainActivity: true }),
      }));
      if (!await applySnapshot(body.request)) return;
      setShareable(body.access?.shareable ?? shareable);
      setActivityBound(body.access?.activityBound ?? false);
    } catch (cause) {
      if (isCurrentView()) setError(errorMessage(cause, 'Unable to save this proposal to Activity.'));
    } finally {
      if (isCurrentView()) setLoading(false);
    }
  }

  async function addSignatureContribution(signedCopy: string) {
    if (!snapshot || !isCurrentView()) return;
    const body = await apiJson<ContributeSigningRequestResponse>(await fetch('/api/request', {
      method: 'PATCH',
      headers: requestHeaders(snapshot.id, capability, walletAddress, true),
      body: JSON.stringify({ signedXdr: signedCopy.trim() }),
    }));
    if (!await applySnapshot(body.request)) return;
    if (body.access?.contributionGrantExpiresAt) setContributionGrantExpiresAt(body.access.contributionGrantExpiresAt);
    setContributionMessage(body.request.status === 'awaiting_signatures'
      ? body.addedSignatureCount > 0
        ? `Added ${body.addedSignatureCount} signature${body.addedSignatureCount === 1 ? '' : 's'}.`
        : 'No new signature was added; this signed copy was already represented.'
      : '');
  }

  async function contribute(event: FormEvent) {
    event.preventDefault();
    if (!snapshot || snapshot.status !== 'awaiting_signatures' || contributing || !signedXdr.trim()) return;
    setContributing(true);
    setError('');
    setContributionMessage('');
    try {
      await addSignatureContribution(signedXdr);
      setSignedXdr('');
    } catch (cause) {
      if (isCurrentView()) setError(errorMessage(cause, 'Unable to add this signed copy.'));
    } finally {
      if (isCurrentView()) setContributing(false);
    }
  }

  async function signRequestWithWallet() {
    if (!snapshot || snapshot.status !== 'awaiting_signatures' || contributing || walletBusy) return;
    setContributing(true);
    setError('');
    setContributionMessage('');
    try {
      const signedCopy = await signWithWallet(snapshot.mergedXdr, snapshot.network);
      await addSignatureContribution(signedCopy);
    } catch (cause) {
      if (isCurrentView() && !isWalletUserRejected(cause)) setError(errorMessage(cause, 'The wallet could not sign this transaction.'));
    } finally {
      if (isCurrentView()) setContributing(false);
    }
  }

  async function submitRequest(acceptedEffectsDigest?: string) {
    if (!snapshot || snapshot.status !== 'ready' || submitting) return;
    if (snapshot.execution?.mode === 'external' || submissionEffectsDiff?.requiresReauthorization) return;
    if (!submitArmed && !executionAlreadyRoutedToMst) return;
    if (snapshot.network === 'public' && !mainnetConfirmed) return;
    setSubmitting(true);
    setError('');
    try {
      const body = await apiJson<SubmitSigningRequestResponse>(await fetch('/api/request', {
        method: 'PUT',
        headers: requestHeaders(snapshot.id, capability, walletAddress, Boolean(acceptedEffectsDigest)),
        ...(acceptedEffectsDigest ? { body: JSON.stringify({ acceptedEffectsDigest }) } : {}),
      }));
      if (!await applySnapshot(body.request)) return;
      if (body.request.status === 'submitted') setFocusSection('confirmation');
      if (
        body.request.status === 'submitted'
        && inspection?.operations.some((operation) => operation.type === 'setOptions' && operation.threshold === 'high')
      ) {
        invalidateSignerAccountsCache(body.request.network);
      }
      setShareable(false);
      setSubmitArmed(false);
      setMainnetConfirmed(false);
      setSubmissionEffectsDiff(null);
    } catch (cause) {
      if (!isCurrentView()) return;
      if (cause instanceof RequestApiError
        && (cause.code === 'soroban_effects_review_required' || cause.code === 'soroban_effects_reauthorization_required')
        && cause.details?.effectsDiff) {
        setSubmissionEffectsDiff(cause.details.effectsDiff);
        if (cause.code === 'soroban_effects_reauthorization_required') setSubmitArmed(false);
        return;
      }
      setError(errorMessage(cause, 'Unable to submit this transaction.'));
    } finally {
      if (isCurrentView()) setSubmitting(false);
    }
  }

  async function askSignerToSign(signerAddress: string): Promise<AssignSigningRequestResponse['notification']> {
    if (!snapshot || !canCoordinateSigners) {
      throw new Error('Confirm your current signer wallet before asking someone to sign.');
    }
    const body = await apiJson<AssignSigningRequestResponse>(await fetch('/api/request', {
      method: 'PATCH',
      headers: requestHeaders(snapshot.id, capability, walletAddress, true),
      body: JSON.stringify({ assignSigner: signerAddress }),
    }));
    if (!isCurrentView()) return undefined;
    setAssignments(body.coordination.assignments);
    setNotifications(body.coordination.notifications);
    return body.notification;
  }

  async function remindSignerToSign(signerAddress: string): Promise<RemindSigningRequestResponse['notification']> {
    if (!snapshot || !canCoordinateSigners) {
      throw new Error('Confirm the signer wallet that sent the original request before sending a reminder.');
    }
    const body = await apiJson<RemindSigningRequestResponse>(await fetch('/api/request', {
      method: 'PATCH',
      headers: requestHeaders(snapshot.id, capability, walletAddress, true),
      body: JSON.stringify({ remindSigner: signerAddress }),
    }));
    if (!isCurrentView()) throw new Error('The wallet changed. Open the proposal with the current signer to check the reminder.');
    setAssignments(body.coordination.assignments);
    setNotifications(body.coordination.notifications);
    return body.notification;
  }

  async function copyLink() {
    if (!snapshot || !shareable) return;
    setCopied(null);
    setError('');
    try {
      await navigator.clipboard.writeText(requestUrl(snapshot.id, capability));
      setCopied('link');
      setShareJustCreated(true);
    } catch {
      setError('Could not copy the private link. Allow clipboard access, then try again.');
    }
  }

  async function copySignerLink() {
    if (!snapshot || !isDelegatedProposer) return;
    setCopied(null);
    setError('');
    try {
      await navigator.clipboard.writeText(requestUrl(snapshot.id, ''));
      setCopied('link');
    } catch {
      setError('Could not copy the signer link. Allow clipboard access, then try again.');
    }
  }

  async function copyXdr() {
    if (!snapshot) return;
    setCopied(null);
    setError('');
    try {
      await navigator.clipboard.writeText(snapshot.mergedXdr);
      setCopied('xdr');
    } catch {
      setError('Could not copy the transaction. Allow clipboard access, then try again.');
    }
  }

  async function openTransactionReceipt() {
    if (!snapshot) return;
    setError('');
    try {
      const contributionGrantActive = Boolean(contributionGrantExpiresAt && contributionGrantExpiresAt * 1000 > Date.now());
      if (!privateReadyForRequest && !contributionGrantActive) await unlock(undefined, snapshot.network);
      const search = new URLSearchParams({
        request: snapshot.id,
        network: snapshot.network,
      }).toString();
      navigateWorkspace('/receipt', {
        search,
        state: { returnTo: window.location.href, returnLabel: 'Back to transaction' },
      });
    } catch (cause) {
      if (!isWalletUserRejected(cause)) setError(errorMessage(cause, 'Unable to confirm this wallet.'));
    }
  }

  async function openActivity() {
    setError('');
    try {
      if (!privateReadyForRequest) await unlock(undefined, requestNetwork ?? undefined);
      navigateWorkspace('/activity');
    } catch (cause) {
      if (!isWalletUserRejected(cause)) setError(errorMessage(cause, 'Unable to confirm this wallet.'));
    }
  }

  async function chooseSignerWallet() {
    setError('');
    try {
      if (requestAccessDenied && privateUnlocked) await lock();
      await connectWallet();
    } catch (cause) {
      if (!isWalletUserRejected(cause)) setError(errorMessage(cause, 'Unable to choose a signer wallet.'));
    }
  }

  function openCurrentStep() {
    if (!nextStep) return;
    if (nextStep.action.target === 'receipt') {
      void openTransactionReceipt();
      return;
    }
    setReviewComplete(nextStep.action.target !== 'review');
    setFocusSection(nextStep.action.target);
  }

  const closedLinkTitle = closedCapability?.status === 'submitted'
    ? 'Transaction confirmed'
    : closedCapability?.status === 'expired' ? 'This private link has expired' : 'This private link is closed';
  const closedLinkDescription = closedCapability?.status === 'submitted'
    ? 'Confirmed on Stellar. This private link is closed. An associated wallet can open the transaction receipt in Activity.'
    : 'This link no longer opens private details. An associated wallet can check the proposal and its latest network result in Activity.';

  return (
    <StellarWorkspaceShell active="detail" networkContext={requestNetwork}>
      <main className="mst-workbench-page">
        <div className="mx-auto max-w-5xl">

          {!snapshot && (
            <RequestGateView
              loading={loading}
              initialLocator={initialLocator}
              closedCapability={closedCapability}
              closedLinkTitle={closedLinkTitle}
              closedLinkDescription={closedLinkDescription}
              privateReadyForRequest={privateReadyForRequest}
              requestNeedsUnlock={requestNeedsUnlock}
              requestAccessDenied={requestAccessDenied}
              privateUnlocked={privateUnlocked}
              requestNetwork={requestNetwork}
              requestLocator={requestLocator}
              setRequestLocator={setRequestLocator}
              walletBusy={walletBusy}
              onChooseSignerWallet={() => void chooseSignerWallet()}
              onSubmitLookup={submitLookup}
            />
          )}

          {error && <div role="alert" className="mt-5 flex gap-3 rounded-2xl border border-[var(--color-danger)] p-4 text-sm text-[var(--color-danger)]"><CircleAlert className="h-5 w-5 shrink-0" />{error}</div>}

          {snapshot && inspection && (
            <div className="mst-proposal-workbench space-y-5">
              {returnTarget && (
                <a href={returnTarget.href} className="inline-flex min-h-11 items-center text-sm font-semibold text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white">← {returnTarget.label}</a>
              )}

              <PageHeader
                eyebrow={<div className="flex flex-wrap items-center gap-2"><span className="text-[var(--color-muted)]">Proposal</span><RequestStatusBadge status={snapshot.status} />{(!deploymentNetwork || deploymentNetwork !== snapshot.network) && <NetworkFact network={snapshot.network} />}</div>}
                title={proposalDescription?.title ?? 'Proposal'}
                description={proposalDescription?.summary}
                meta={<><span className="font-mono">ID {displayRequestId(snapshot.id)}</span>{!['submitted', 'expired', 'stale', 'blocked'].includes(snapshot.status) && <span>Signing closes <HumanDeadline value={snapshot.expiresAt} /></span>}</>}
                actions={
                  <>
                    <ActionButton variant="secondary" size="sm" className="min-h-11" onClick={() => void load(requestLocatorString(snapshot.id, capability))} disabled={loading}>
                      <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Refresh
                    </ActionButton>
                    {shareable && (
                      <ActionButton variant="secondary" size="sm" className="min-h-11" onClick={() => void copyLink()}>
                        <ClipboardCopy className="h-4 w-4" />{copied === 'link' ? 'Copied' : 'Copy private link'}
                      </ActionButton>
                    )}
                  </>
                }
              />

              {snapshot.submission && (
                <section id="proposal-confirmation" tabIndex={-1} aria-label="Transaction confirmed" className="scroll-mt-24 rounded-[var(--radius-panel)] border border-[var(--color-success)] bg-[var(--color-paper-2)] p-4 focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] sm:p-6">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="mt-1 h-5 w-5 shrink-0 text-[var(--color-success)]" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--color-success)]">Transaction confirmed</p>
                      <h2 className="mt-1 text-xl font-bold text-[var(--color-ink)]">Confirmed on Stellar</h2>
                      <p className="mt-2 text-sm text-[var(--color-ink-2)]">Ledger {snapshot.submission.ledger.toLocaleString()} · {displayTimestamp(snapshot.submission.submittedAt)}</p>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <ActionButton onClick={() => void openTransactionReceipt()}>View receipt</ActionButton>
                    {!returnTarget && <a href={stellarHref('/inbox')} className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--color-action)]">Back to Inbox</a>}
                  </div>
                  <details className="mt-4 border-t border-[var(--color-rule)] pt-3">
                    <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-[var(--color-ink-2)]">Transaction ID and network records</summary>
                    <p className="mt-2 break-all font-mono text-xs text-[var(--color-muted)]">{snapshot.submission.transactionHash}</p>
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm font-semibold">
                      <a href={horizonTransactionUrl(snapshot.submission.transactionHash, snapshot.network)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-[var(--color-action)]">View network record</a>
                      <a href={stellarExpertTransactionUrl(snapshot.submission.transactionHash, snapshot.network)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-[var(--color-action)]">View on StellarExpert</a>
                    </div>
                  </details>
                </section>
              )}

              {nextStep && !(snapshot.status === 'submitted' && snapshot.submission) && (
                <section aria-label="Current proposal step" className="mst-proposal-task">
                  <div className="mst-proposal-task__text">
                    <p className="mst-proposal-task__label">{nextStep.heading}</p>
                    <h2>{nextStep.title}</h2>
                    <p className="mst-proposal-task__detail">{nextStep.detail}</p>
                  </div>
                  <div className="mst-proposal-task__actions">
                    <ActionButton variant={nextStep.heading === 'Next step' && nextStep.action.target === 'review' ? 'primary' : 'secondary'} onClick={openCurrentStep}>{nextStep.action.target === 'signatures' && walletSigningState === 'can_sign' ? 'Go to signing' : nextStep.action.label}</ActionButton>
                    {walletAlreadySigned && !returnTarget && <a href={stellarHref('/inbox')} className="mst-proposal-task__back">Back to Inbox</a>}
                  </div>
                </section>
              )}

              <div className="mst-proposal-progress" aria-label="Transaction workflow">
                <WorkflowProgress current={workflowStage} />
              </div>

              {import.meta.env.VITE_SAINT_SECURITY_TIMELINE_ENABLED === 'true'
                && snapshot.network === 'testnet'
                && privateReadyForRequest
                && inspection.transactionSourceAccount.startsWith('G')
                && <SaintSecurityTimeline
                  key={snapshot.id + ':' + inspection.transactionSourceAccount}
                  address={inspection.transactionSourceAccount}
                  createdAt={snapshot.createdAt}
                />}

              {walletNetworkMismatch && (
                <section className="rounded-2xl border border-amber-500/30 bg-amber-500/[0.08] p-4 text-sm">
                  <div className="flex gap-3">
                    <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                    <div>
                      <div className="font-semibold">Wallet and proposal are on different networks</div>
                      <div className="mt-1 leading-6 text-neutral-600 dark:text-neutral-300">Your connected wallet is on {walletNetwork === 'public' ? 'Mainnet' : 'Testnet'}, while this proposal is on {snapshot.network === 'public' ? 'Mainnet' : 'Testnet'}. The proposal network is authoritative here; confirm the network shown by your wallet before signing.</div>
                    </div>
                  </div>
                </section>
              )}

              {isDelegatedProposer && (
                <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-rule)] bg-[var(--color-paper-2)] px-4 py-3 text-sm">
                  <div>
                    <div className="font-semibold">Share with signers</div>
                    <p className="mt-1 text-xs text-[var(--color-ink-2)]">Authorized Treasury signers can open this proposal with their own wallet.</p>
                  </div>
                  <button type="button" onClick={() => void copySignerLink()}
                    className="min-h-11 shrink-0 font-semibold text-[var(--color-action)]">{copied === 'link' ? 'Signer link copied' : 'Copy link for authorized signers'}</button>
                </section>
              )}

              {shareJustCreated && shareable && (
                <section className="flex items-start justify-between gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] px-4 py-3">
                  <div className="flex min-w-0 gap-3">
                    <Share2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" />
                    <div>
                      <div className="text-sm font-semibold text-[var(--color-success)]">Private link ready</div>
                      <p className="mt-0.5 text-xs leading-5 text-[var(--color-ink-2)]">Anyone with this private link can view the active Proposal and submit the transaction once it is fully signed. The link cannot add signatures or change the transaction.</p>
                    </div>
                  </div>
                  <button type="button" onClick={() => setShareJustCreated(false)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[var(--color-muted)] hover:bg-[var(--color-paper-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)]" aria-label="Dismiss private link reminder"><X className="h-4 w-4" /></button>
                </section>
              )}

              {activeCapabilityNeedsActivity && (
                privateReadyForRequest ? (
                  <section className="mst-request-context-row">
                    <div className="text-neutral-600 dark:text-neutral-300">Not saved to Activity. Private links close after submission or expiry.</div>
                    <button type="button" disabled={loading} onClick={() => void saveToActivity()} className="font-semibold text-emerald-700 disabled:opacity-50 dark:text-emerald-300">Save to Activity</button>
                  </section>
                ) : (
                  <ActivityRetentionNotice status={snapshot.status} network={snapshot.network} onUnlocked={(address) => setPendingRetention({ id: snapshot.id, address })} />
                )
              )}

              <div className="mst-proposal-desk">
                <div className="mst-proposal-desk__doc">
                  <section id="proposal-review" tabIndex={-1} className="scroll-mt-24 space-y-5 focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]">
                    {snapshot.statusReason === 'quorum_unreachable' && <div role="status" className="mb-4 rounded-xl border border-[var(--color-warning)] bg-[var(--color-paper-2)] p-4 text-sm"><div className="font-semibold">Not enough remaining approval weight</div><p className="mt-1 text-[var(--color-ink-2)]">{snapshot.statusDetail}</p></div>}
                    <ReviewTransactionSummary inspection={inspection} xdr={snapshot.mergedXdr} sourceAccount={sourceAnalyses.find((analysis) => analysis.accountId === inspection.transactionSourceAccount)?.account ?? null} privateCommitment={privateCommitment} />
                    {!privateCommitment && privateNote && <PrivateNoteCard note={privateNote} busy={false} locked />}
                  </section>

                  <RequestAdvancedPanel
                    snapshot={snapshot}
                    inspection={inspection}
                    authorization={authorization}
                    authorizationStatus={authorizationStatus}
                    sourceAnalyses={sourceAnalyses}
                    isDelegatedProposer={isDelegatedProposer}
                    copiedXdr={copied === 'xdr'}
                    showXdrQr={showXdrQr}
                    setShowXdrQr={setShowXdrQr}
                    signedXdr={signedXdr}
                    setSignedXdr={setSignedXdr}
                    contributing={contributing}
                    onCopyXdr={() => void copyXdr()}
                    onContribute={contribute}
                  />
                </div>

                <div className="mst-proposal-desk__rail">
                  {!reviewComplete ? (
                    <section className="mst-proposal-review-gate" aria-label="Review confirmation">
                      <div className="text-sm font-semibold text-[var(--color-ink)]">Confirm transaction details</div>
                      <p className="mt-1.5 text-sm leading-6 text-[var(--color-ink-2)]">Verify the recipient, amount, and account rules beside this panel before continuing to signatures or submission.</p>
                      <ActionButton onClick={() => setReviewComplete(true)} className="mt-4 w-full">{reviewContinueLabel}</ActionButton>
                    </section>
                  ) : (
                    <>
                      {contributionMessage && <div role="status" className="flex gap-2 rounded-xl border border-[var(--color-success)] p-4 text-sm text-[var(--color-success)]"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />{contributionMessage}</div>}

                      {!['ready', 'waiting_preconditions', 'submitted', 'expired', 'stale', 'blocked'].includes(snapshot.status) && <section id="proposal-signatures" tabIndex={-1} className="scroll-mt-24 focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]">
                      <SigningGuidance
                        inspection={inspection}
                        authorization={authorization}
                        sourceAnalyses={sourceAnalyses}
                        walletAddress={walletAddress}
                        creatorAddress={snapshot.creatorAddress}
                        proposerAddress={snapshot.proposerAddress}
                        readOnlyProposer={isDelegatedProposer}
                        walletBusy={walletBusy || contributing}
                        walletError={walletError}
                        onConnectWallet={() => void chooseSignerWallet()}
                        onSignWithWallet={() => void signRequestWithWallet()}
                        onShare={shareable ? () => requestUrl(snapshot.id, capability) : undefined}
                        onAsk={snapshot.status === 'awaiting_signatures' && canCoordinateSigners ? askSignerToSign : undefined}
                        onRemind={snapshot.status === 'awaiting_signatures' && canCoordinateSigners ? remindSignerToSign : undefined}
                        assignments={assignments}
                        notifications={notifications}
                        shareCreatesLink={shareable}
                        knownComplete={signaturesComplete}
                      />
                      </section>}

                      {snapshot.status === 'ready' && isDelegatedProposer && (
                        <section id="proposal-submission" className="rounded-xl border border-[var(--color-rule)] p-5 text-sm">
                          <h2 className="font-semibold">All signatures collected</h2>
                          <p className="mt-2 leading-6 text-[var(--color-ink-2)]">A Treasury signer can submit the approved transaction. Your payment request remains visible here until it is confirmed.</p>
                        </section>
                      )}

                      {snapshot.status === 'ready' && !isDelegatedProposer && (
                        <RequestSubmissionPanel
                          snapshot={snapshot}
                          executionAlreadyRoutedToMst={executionAlreadyRoutedToMst}
                          submissionEffectsDiff={submissionEffectsDiff}
                          submitArmed={submitArmed}
                          setSubmitArmed={setSubmitArmed}
                          mainnetConfirmed={mainnetConfirmed}
                          setMainnetConfirmed={setMainnetConfirmed}
                          submitting={submitting}
                          copiedXdr={copied === 'xdr'}
                          onCopyXdr={() => void copyXdr()}
                          onSubmit={(digest) => void submitRequest(digest)}
                        />
                      )}

                      {snapshot.status === 'waiting_preconditions' && (
                        <section id="proposal-issue" tabIndex={-1} className="scroll-mt-24 rounded-2xl border border-[var(--color-warning)] p-5 text-sm focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]">
                          <div className="flex gap-3"><CircleAlert className="h-5 w-5 shrink-0 text-[var(--color-warning)]" /><div><div className="font-semibold">Signatures are complete, but this transaction is still waiting.</div><div className="mt-1 opacity-65">{snapshot.statusDetail}</div></div></div>
                        </section>
                      )}

                      {(snapshot.status === 'expired' || snapshot.status === 'stale' || snapshot.status === 'blocked') && (
                        <section id="proposal-issue" tabIndex={-1} className="scroll-mt-24 rounded-2xl border border-[var(--color-danger)] p-5 text-sm focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]">
                          <div className="flex gap-3"><CircleAlert className="h-5 w-5 shrink-0 text-[var(--color-danger)]" /><div><div className="font-semibold">{snapshot.executionOutcome?.outcome === 'unknown' ? 'Payment outcome unknown' : snapshot.executionOutcome?.outcome === 'failed' ? 'Execution failed on Stellar' : snapshot.executionOutcome?.outcome === 'not_included' ? 'Verified not included' : 'This proposal cannot continue in MultiSigTools.'}</div><div className="mt-1 text-[var(--color-ink-2)]">{snapshot.statusDetail}</div>{snapshot.executionOutcome?.outcome === 'unknown' && <div className="mt-1 text-[var(--color-ink-2)]">The owning Integration must reconcile the original transaction before any replacement payment.</div>}</div></div>
                          <div className="mt-4 flex flex-wrap items-center gap-3">
                            <ActionButton variant="secondary" disabled={loading} onClick={() => void load(requestLocatorString(snapshot.id, capability))}><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Check latest status</ActionButton>
                            <a href={stellarExpertTransactionUrl(snapshot.transactionHash, snapshot.network)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-semibold text-[var(--color-action)]">Check network record</a>
                          </div>
                        </section>
                      )}

                      {terminalCapability && (
                        <section className="mst-request-context-row">
                          <div className="text-[var(--color-ink-2)]"><span className="font-semibold text-[var(--color-ink)]">Private link closed.</span> Finished proposals use retained wallet history instead of the old share link.</div>
                          <button type="button" onClick={() => void openActivity()} className="font-semibold text-[var(--color-action)]">View Activity</button>
                        </section>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </StellarWorkspaceShell>
  );
}
