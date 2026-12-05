import { blobAgentCredentialStore } from '../../server/blobAgentCredentialStore.js';
import { blobAuthStore } from '../../server/blobAuthStore.js';
import { RequestStorageUnavailableError } from '../../server/blobRequestStore.js';
import {
  ClassicManagedExecutionStorageUnavailableError,
  ReusableTemplateStorageUnavailableError,
  runtimeClassicManagedChannelStore,
  runtimeSigningRequestStore,
  runtimeSorobanIntentStore,
} from '../../server/coordinationStores.js';
import { authConfigForRequest } from '../../server/authConfig.js';
import { AgentCredentialServiceError, requireAgentAccess } from '../../server/agentCredentialService.js';
import type { StoredSignerAgentCredential } from '../../server/agentCredentialStore.js';
import { projectClassicAgentTask } from '../../server/agentTaskProjection.js';
import { IntegrationCredentialServiceError } from '../../server/integrationCredentialService.js';
import type { ConfiguredIntegrationCredential } from '../../server/integrationCredentialService.js';
import {
  CallerAuthenticationError,
  machineCallerFromRequest,
  verifiedSignerSessionFromRequest,
} from '../../server/callerAuthentication.js';
import { ClassicManagedChannelServiceError } from '../../server/classicManagedChannelService.js';
import { ClassicManagedChannelConfigurationError } from '../../server/classicManagedChannelConfig.js';
import { ClassicPaymentPrepareError } from '@multisig-tools/stellar-core/classicPaymentPrepare.js';
import { BoxServiceError } from '../../server/boxService.js';
import { contributionGrantFromRequest } from '../../server/contributionGrant.js';
import {
  signerCanAccessTransaction,
  signerHasSignedTransaction,
  requestCapabilityMatches,
} from '../../server/requestAccess.js';
import type { RequestAccountLoader } from '../../server/requestAccess.js';
import { PrivateCommitmentValidationError, validatePrivateCommitmentForMemo } from '../../server/requestPrivateCommitment.js';
import { SorobanRequestOriginError } from '../../server/sorobanRequestOrigin.js';
import { isValidSigningRequestId } from '../../server/requestLocator.js';
import type { StoredSigningRequest } from '../../server/requestStore.js';
import {
  getSigningRequest,
  SigningRequestServiceError,
  submitSigningRequest,
} from '../../server/requestService.js';
import { loadNetworkParameters } from '@multisig-tools/stellar-core/horizon.js';
import { normalizePrivateNote } from '@multisig-tools/stellar-core/privateNote.js';
import type { PrivateNoteRevision } from '@multisig-tools/stellar-core/privateNote.js';
import type { SigningRequestApiError, SigningRequestStatus } from '@multisig-tools/stellar-core/requestTypes.js';
import type { StellarNetwork } from '@multisig-tools/stellar-core/types.js';
import { inspectTransactionXdr } from '@multisig-tools/stellar-core/transactionXdr.js';
import { RequestAssignmentServiceError } from '../../server/requestAssignmentService.js';
import { ReusableTemplateServiceError } from '../../server/reusableTemplateService.js';
import { enforcePreparedSorobanTransaction, SorobanSimulationError } from '@multisig-tools/stellar-core/sorobanRpc.js';
import { readJsonObjectBody, RequestBodyError } from '../../server/requestBody.js';
import { assertDeploymentNetwork, DeploymentNetworkPolicyError } from '../../server/deploymentNetworkPolicy.js';
import { noStoreJson } from '../../server/httpResponse.js';
import { CoordinationWriteFrozenError } from '../../server/coordinationWriteFreeze.js';
import { listLatestHumanNotificationSummaries } from '../../db/postgresHumanNotificationOutbox.js';
import {
  beforeFirstDurableWrite,
  enforceSemanticRateLimit,
  SEMANTIC_RATE_LIMIT_IDS,
  SemanticRateLimitError,
  semanticRateLimitKey,
} from '../../server/semanticRateLimit.js';

export const MAX_BODY_BYTES = 300 * 1024;
export const CAPABILITY_HEADER = 'x-multisig-capability';
export const REQUEST_ID_HEADER = 'x-multisig-request-id';
export const signingRequestStore = runtimeSigningRequestStore();
export const sorobanIntentStore = runtimeSorobanIntentStore();
export const serviceOptions = {
  networkParametersLoader: loadNetworkParameters,
  sorobanExecutionVerifier: async (envelopeXdr: string, network: StellarNetwork) => {
    try {
      const verified = await enforcePreparedSorobanTransaction({ envelopeXdr, network });
      return { status: 'verified' as const, effects: verified.effects };
    } catch (cause) {
      if (cause instanceof SorobanSimulationError && cause.kind === 'invalid') {
        return { status: 'invalid' as const, detail: cause.message };
      }
      return {
        status: 'unavailable' as const,
        detail: cause instanceof Error
          ? `Unable to verify Soroban execution: ${cause.message}`
          : 'Unable to verify Soroban execution.',
      };
    }
  },
};

export type RequestAccessMode = 'capability' | 'session' | 'proposer' | 'contribution' | 'agent' | 'service';
export type RequestAuthorizationPurpose = 'active' | 'history';
export type ClosedCapabilityStatus = Extract<SigningRequestStatus, 'submitted' | 'expired'>;

export interface AuthorizedRequest {
  id: string;
  stored: StoredSigningRequest;
  mode: RequestAccessMode;
  network: StellarNetwork;
  actorAddress?: string;
  activityBound: boolean;
  capabilityMatched: boolean;
  capabilityClosed?: ClosedCapabilityStatus;
  contributionGrantExpiresAt?: number;
  agentCredential?: StoredSignerAgentCredential;
  integrationCredential?: ConfiguredIntegrationCredential;
  privateCommitment?: NonNullable<Awaited<ReturnType<typeof signingRequestStore.getRequest>>>['privateCommitment'];
}

export function errorResponse(cause: unknown): Response {
  if (cause instanceof DeploymentNetworkPolicyError) {
    return noStoreJson({ error: cause.message, code: cause.code }, cause.status);
  }
  if (cause instanceof RequestBodyError) {
    return noStoreJson({ error: cause.message, code: cause.code } satisfies SigningRequestApiError, cause.status);
  }
  if (
    cause instanceof CallerAuthenticationError
    || cause instanceof AgentCredentialServiceError
    || cause instanceof IntegrationCredentialServiceError
    || cause instanceof BoxServiceError
    || cause instanceof ClassicPaymentPrepareError
    || cause instanceof SorobanRequestOriginError
    || cause instanceof ClassicManagedChannelServiceError
    || cause instanceof ClassicManagedChannelConfigurationError
    || cause instanceof ClassicManagedExecutionStorageUnavailableError
    || cause instanceof ReusableTemplateServiceError
    || cause instanceof ReusableTemplateStorageUnavailableError
    || cause instanceof RequestAssignmentServiceError
  ) {
    return noStoreJson({ error: cause.message, code: cause.code } satisfies SigningRequestApiError, cause.status);
  }
  if (cause instanceof SigningRequestServiceError) {
    return noStoreJson({
      error: cause.message,
      code: cause.code,
      ...(cause.details ? { details: cause.details } : {}),
    } satisfies SigningRequestApiError, cause.status);
  }
  if (cause instanceof SemanticRateLimitError || cause instanceof CoordinationWriteFrozenError) {
    return noStoreJson({ error: cause.message, code: cause.code } satisfies SigningRequestApiError, cause.status);
  }
  if (cause instanceof RequestStorageUnavailableError) {
    return noStoreJson({ error: cause.message, code: 'storage_not_configured' } satisfies SigningRequestApiError, 503);
  }
  console.error('Signing request API error', cause);
  return noStoreJson({ error: 'Signing request service is temporarily unavailable.', code: 'internal_error' } satisfies SigningRequestApiError, 500);
}

export function requestCreationQuota(
  request: Request,
  network: StellarNetwork,
  rateLimitIdentity: string,
): () => Promise<void> {
  return beforeFirstDurableWrite(async () => {
    await enforceSemanticRateLimit(request, {
      rateLimitId: SEMANTIC_RATE_LIMIT_IDS.requestCreate,
      rateLimitKey: semanticRateLimitKey(network, rateLimitIdentity),
      errorCode: 'request_create_rate_limited',
      errorMessage: 'This identity has created too many proposals recently. Try again later.',
    });
  });
}

export function requireAgentPermission(access: AuthorizedRequest, required: 'read' | 'write' | 'sign'): void {
  if (access.mode !== 'agent' || !access.agentCredential) return;
  try {
    requireAgentAccess(access.agentCredential, required);
  } catch (cause) {
    if (cause instanceof AgentCredentialServiceError) {
      throw new SigningRequestServiceError(cause.message, cause.status, cause.code);
    }
    throw cause;
  }
}

export async function recordActivityBestEffort(action: () => Promise<void>): Promise<void> {
  try {
    await action();
  } catch (cause) {
    // Signing/request state is authoritative. Activity can be reconstructed from
    // those hard facts and must not turn a successful user action into a failure.
    console.error('Signing request activity write failed', cause);
  }
}

export async function releaseManagedClassicLeaseBestEffort(requestId: string): Promise<void> {
  try {
    await runtimeClassicManagedChannelStore().releaseRequest(requestId);
  } catch (cause) {
    if (!(cause instanceof ClassicManagedExecutionStorageUnavailableError)) {
      console.error('Managed Classic channel release failed', { requestId, cause });
    }
  }
}

export async function autoSubmitManagedIntegrationRequest(
  access: AuthorizedRequest,
  snapshot: Awaited<ReturnType<typeof getSigningRequest>>,
): Promise<typeof snapshot> {
  if (
    !access.stored.integration
    || access.stored.executionPolicy?.mode !== 'multisigtools'
    || snapshot.status !== 'ready'
  ) return snapshot;
  try {
    const submitted = await submitSigningRequest(signingRequestStore, access.id, {
      ...serviceOptions,
      submittedByAddress: access.actorAddress,
    });
    await releaseManagedClassicLeaseBestEffort(access.id);
    return submitted;
  } catch (cause) {
    // The signature contribution is already durable. Submission is deliberately
    // retriable and must not turn accepted authorization into a failed PATCH.
    console.error('Managed Integration Classic auto-submit failed', { requestId: access.id, cause });
    return snapshot;
  }
}

export function requestLocator(request: Request): { id: string; capability: string } {
  const id = request.headers.get(REQUEST_ID_HEADER)?.trim() ?? '';
  const capability = request.headers.get(CAPABILITY_HEADER)?.trim() ?? '';
  if (!isValidSigningRequestId(id)) {
    throw new SigningRequestServiceError('A valid signing request id is required.', 400, 'invalid_request_id');
  }
  return { id, capability };
}

export async function bindRequestParticipant(id: string, address: string): Promise<void> {
  if (!signingRequestStore.putRequestParticipant) return;
  await signingRequestStore.putRequestParticipant(id, {
    version: 1,
    address,
    joinedAt: new Date().toISOString(),
  });
}

export async function bindRequestParticipantBestEffort(id: string, address: string): Promise<boolean> {
  try {
    await bindRequestParticipant(id, address);
    return true;
  } catch (cause) {
    console.error('Signing request participant write failed', { requestId: id, address, cause });
    return false;
  }
}

export async function markAssignedSignerViewedBestEffort(access: AuthorizedRequest): Promise<void> {
  if (
    access.mode !== 'session'
    || !access.actorAddress
    || !signingRequestStore.markRequestAssignmentViewed
  ) return;
  try {
    await signingRequestStore.markRequestAssignmentViewed(
      access.id,
      access.actorAddress,
      new Date().toISOString(),
    );
  } catch (cause) {
    // Viewing evidence is coordination metadata. A transient write failure must
    // never block an authorized signer from opening the Proposal.
    console.error('Signing request assignment view write failed', {
      requestId: access.id,
      address: access.actorAddress,
      cause,
    });
  }
}

export function storedCapabilityStatus(
  expiresAt: string,
  submitted: boolean,
  now = new Date(),
): ClosedCapabilityStatus | undefined {
  if (submitted) return 'submitted';
  const expiry = Date.parse(expiresAt);
  return Number.isFinite(expiry) && expiry <= now.getTime() ? 'expired' : undefined;
}

export function capabilityClosedResponse(network: StellarNetwork, requestStatus: ClosedCapabilityStatus): Response {
  return noStoreJson({
    error: 'This private share link no longer opens transaction details after the request is finished. Confirm an associated signer wallet to continue in Activity.',
    code: 'request_capability_closed',
    network,
    requestStatus,
  } satisfies SigningRequestApiError, 410);
}

export async function authorizeRequest(
  request: Request,
  options: { purpose?: RequestAuthorizationPurpose; accountLoader?: RequestAccountLoader } = {},
): Promise<AuthorizedRequest> {
  const purpose = options.purpose ?? 'active';
  const accountLoader = options.accountLoader;
  const { id, capability } = requestLocator(request);
  const stored = await signingRequestStore.getRequest(id);
  if (!stored) throw new SigningRequestServiceError('Signing request not found.', 404, 'request_not_found');
  assertDeploymentNetwork(stored.network);

  const capabilityMatched = Boolean(capability && requestCapabilityMatches(stored, capability));
  const config = authConfigForRequest(request);
  const machineCaller = await machineCallerFromRequest(blobAgentCredentialStore, request);
  const integrationCredential = machineCaller?.kind === 'service' ? machineCaller.credential : null;
  const agentCredential = machineCaller?.kind === 'agent' ? machineCaller.credential : null;
  const session = machineCaller ? null : await verifiedSignerSessionFromRequest(blobAuthStore, request, stored.network);
  const contributionGrant = await contributionGrantFromRequest(blobAuthStore, request, config);
  if (integrationCredential) {
    if (stored.integration?.serviceId !== integrationCredential.serviceId) {
      throw new SigningRequestServiceError(
        'This Integration credential does not own this Request.',
        403,
        'integration_request_access_denied',
      );
    }
    if (purpose === 'history') {
      throw new SigningRequestServiceError(
        'Integration credentials read the active Request resource, not signer-retained Activity history.',
        403,
        'integration_history_access_denied',
      );
    }
    return {
      id,
      stored,
      mode: 'service',
      network: stored.network,
      activityBound: false,
      capabilityMatched: false,
      integrationCredential,
      privateCommitment: stored.privateCommitment,
    };
  }
  if (agentCredential) {
    if (agentCredential.principal.network !== stored.network) {
      throw new SigningRequestServiceError('This Agent credential is for another Stellar network.', 403, 'principal_network_mismatch');
    }
    try {
      requireAgentAccess(agentCredential, 'read');
      if (purpose === 'active') {
        const allowed = await signerCanAccessTransaction(
          agentCredential.principal.address,
          stored.baseXdr,
          stored.network,
          accountLoader,
        );
        if (!allowed) {
          throw new SigningRequestServiceError(
            'The Agent credential Principal is not a current signer for this transaction.',
            403,
            'request_access_denied',
          );
        }
      }
    } catch (cause) {
      if (cause instanceof AgentCredentialServiceError) {
        throw new SigningRequestServiceError(cause.message, cause.status, cause.code);
      }
      throw cause;
    }
    const participant = await signingRequestStore.getRequestParticipant?.(id, agentCredential.principal.address) ?? null;
    await blobAgentCredentialStore.touchCredential(agentCredential.credentialId, new Date().toISOString());
    return {
      id,
      stored,
      mode: 'agent',
      network: stored.network,
      actorAddress: agentCredential.principal.address,
      activityBound: Boolean(participant),
      capabilityMatched,
      agentCredential,
      privateCommitment: stored.privateCommitment,
    };
  }
  if (session && stored.proposerAddress === session.address) {
    // If an ordinary proposer later becomes an actual signer, the on-chain
    // permission takes precedence. The Template grant must not block it.
    let signerNow = false;
    if (purpose === 'active') {
      try {
        signerNow = await signerCanAccessTransaction(session.address, stored.baseXdr, stored.network, accountLoader);
      } catch {
        // Network unavailability never invents signer permissions.
        signerNow = false;
      }
    }
    return {
      id, stored, mode: signerNow ? 'session' : 'proposer', network: stored.network,
      actorAddress: session.address, activityBound: true, capabilityMatched: false,
      privateCommitment: stored.privateCommitment,
    };
  }
  if (session && purpose === 'history') {
    const participant = await signingRequestStore.getRequestParticipant?.(id, session.address) ?? null;
    if (participant) {
      return {
        id,
        stored,
        mode: 'session',
        network: stored.network,
        actorAddress: session.address,
        activityBound: true,
        capabilityMatched,
        privateCommitment: stored.privateCommitment,
      };
    }
  }

  if (capabilityMatched) {
    const [submission, participant] = await Promise.all([
      signingRequestStore.getSubmission(id, stored.transactionHash),
      session
        ? signingRequestStore.getRequestParticipant?.(id, session.address) ?? Promise.resolve(null)
        : Promise.resolve(null),
    ]);
    return {
      id,
      stored,
      mode: 'capability',
      network: stored.network,
      actorAddress: session?.address,
      activityBound: Boolean(participant),
      capabilityMatched: true,
      capabilityClosed: storedCapabilityStatus(stored.expiresAt, Boolean(submission)),
      privateCommitment: stored.privateCommitment,
    };
  }

  if (session && purpose === 'active') {
    try {
      if (await signerCanAccessTransaction(
        session.address,
        stored.baseXdr,
        stored.network,
        accountLoader,
      )) {
        return {
          id,
          stored,
          mode: 'session',
          network: stored.network,
          actorAddress: session.address,
          activityBound: false,
          capabilityMatched,
          privateCommitment: stored.privateCommitment,
        };
      }
    } catch (cause) {
      throw new SigningRequestServiceError(
        cause instanceof Error ? `Unable to verify current signer access: ${cause.message}` : 'Unable to verify current signer access.',
        503,
        'policy_unavailable',
      );
    }
  }

  if (
    contributionGrant
    && contributionGrant.requestId === id
    && contributionGrant.network === stored.network
  ) {
    return {
      id,
      stored,
      mode: 'contribution',
      network: stored.network,
      actorAddress: contributionGrant.address,
      activityBound: false,
      capabilityMatched,
      contributionGrantExpiresAt: contributionGrant.expiresAt,
      privateCommitment: stored.privateCommitment,
    };
  }

  if (session && purpose === 'history') {
    return {
      id,
      stored,
      mode: 'session',
      network: stored.network,
      actorAddress: session.address,
      activityBound: false,
      capabilityMatched,
      privateCommitment: stored.privateCommitment,
    };
  }

  throw new SigningRequestServiceError(
    'This signing request requires its private share link or an authorized signer session.',
    403,
    'request_access_denied',
  );
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  return readJsonObjectBody(request, MAX_BODY_BYTES);
}

export function privateCommitmentForCreate(body: Record<string, unknown>, xdr: string) {
  if (body.privateCommitment === undefined || body.privateCommitment === null) return undefined;
  if (body.network !== 'public' && body.network !== 'testnet') {
    throw new SigningRequestServiceError('Network must be public or testnet.', 400, 'invalid_network');
  }
  let memo;
  try {
    memo = inspectTransactionXdr(xdr, body.network).memo;
  } catch (cause) {
    throw new SigningRequestServiceError(
      cause instanceof Error ? cause.message : 'Invalid transaction envelope XDR.',
      400,
      'invalid_xdr',
    );
  }
  try {
    return validatePrivateCommitmentForMemo(body.privateCommitment, memo, new Date().toISOString());
  } catch (cause) {
    if (cause instanceof PrivateCommitmentValidationError) {
      throw new SigningRequestServiceError(cause.message, 400, 'invalid_private_commitment');
    }
    throw cause;
  }
}

export function privateNoteForCreate(body: Record<string, unknown>): string | undefined {
  if (body.privateNote === undefined || body.privateNote === null) return undefined;
  if (typeof body.privateNote !== 'string') {
    throw new SigningRequestServiceError('Private note must be text.', 400, 'invalid_private_note');
  }
  try {
    return normalizePrivateNote(body.privateNote);
  } catch (cause) {
    throw new SigningRequestServiceError(
      cause instanceof Error ? cause.message : 'Invalid private note.',
      400,
      'invalid_private_note',
    );
  }
}

export function initialPrivateNote(text: string, createdAt: string): PrivateNoteRevision {
  return {
    version: 1,
    revisionId: 'initial',
    text,
    createdAt,
  };
}

export async function requestCoordination(requestId: string) {
  const [assignments, notifications] = await Promise.all([
    signingRequestStore.listRequestAssignments
      ? signingRequestStore.listRequestAssignments(requestId)
      : Promise.resolve([]),
    listLatestHumanNotificationSummaries(requestId),
  ]);
  return { assignments, notifications };
}

export async function viewerDeclined(requestId: string, actorAddress?: string): Promise<boolean> {
  if (!actorAddress || !signingRequestStore.listActivityEvents) return false;
  const events = await signingRequestStore.listActivityEvents(requestId);
  return events.some((item) => item.type === 'approval_declined' && item.actorAddress === actorAddress);
}

export async function recordDecline(requestId: string, actorAddress: string): Promise<void> {
  const stored = await signingRequestStore.getRequest(requestId);
  if (!stored) throw new SigningRequestServiceError('Signing request not found.', 404, 'request_not_found');
  const allowed = await signerCanAccessTransaction(actorAddress, stored.baseXdr, stored.network);
  if (!allowed) throw new SigningRequestServiceError('Only a current signer can decline this proposal.', 403, 'decline_not_authorized');
  const snapshot = await getSigningRequest(signingRequestStore, requestId, serviceOptions);
  if (snapshot.status !== 'awaiting_signatures') {
    throw new SigningRequestServiceError('This proposal is no longer waiting for signer decisions.', 409, 'request_not_declinable');
  }
  if (signerHasSignedTransaction(actorAddress, snapshot.mergedXdr, snapshot.network)) {
    throw new SigningRequestServiceError('This signer already approved the proposal and cannot decline it afterward.', 409, 'proposal_already_approved');
  }
  await bindRequestParticipant(requestId, actorAddress);
  if (signingRequestStore.putActivityEvent) {
    await signingRequestStore.putActivityEvent(requestId, {
      version: 1,
      eventId: `declined-${actorAddress}`,
      requestId,
      type: 'approval_declined',
      occurredAt: new Date().toISOString(),
      actorAddress,
      detail: 'Signer declined this proposal. The request remains open for other signers until it is replaced, submitted, or expires.',
    });
  }
}

export function agentRequestTask(access: AuthorizedRequest, snapshot: Awaited<ReturnType<typeof getSigningRequest>>, declined = false) {
  if (access.mode !== 'agent' || !access.agentCredential) return undefined;
  return projectClassicAgentTask({
    request: snapshot,
    credentialAccess: access.agentCredential.access,
    hasSigned: signerHasSignedTransaction(
      access.agentCredential.principal.address,
      snapshot.mergedXdr,
      snapshot.network,
    ),
    declined,
  });
}

