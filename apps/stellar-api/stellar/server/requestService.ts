import { createHash } from 'node:crypto';
import type { AgentActorProvenance } from '@multisig-tools/stellar-core/agentAccessTypes.js';
import {
  loadAccount,
  loadTransactionByHash,
  submitTransactionXdr,
  TransactionSubmissionError,
  type TransactionSubmissionResult,
} from '@multisig-tools/stellar-core/horizon.js';
import { mergeSignedTransactionXdr, transactionHashHex } from '@multisig-tools/stellar-core/signatureMerge.js';
import { compareSorobanEffects } from '@multisig-tools/stellar-core/sorobanEffects.js';
import type { SigningRequestSnapshot } from '@multisig-tools/stellar-core/requestTypes.js';
import type { StellarNetwork } from '@multisig-tools/stellar-core/types.js';
import { createSigningRequestId } from './requestLocator.js';
import { requestDiscoverySignerKeys } from './requestDiscovery.js';
import { recordSubmittedActivity } from './requestActivity.js';
import type {
  SigningRequestStore,
  StoredSignatureContribution,
  StoredSigningRequest,
  StoredSigningRequestReadFacts,
  StoredSubmissionResult,
} from './requestStore.js';
import {
  acceptedSignatureEvidence,
  analyzeStoredEnvelope,
  buildSnapshot,
  confirmedSubmission,
  contributionDigest,
  expiryForInspection,
  inspectStoredEnvelope,
  loadRequestRecord,
  mergeContributions,
  normalizeXdr,
  recognizedSignatureIndexes,
  requestExpired,
  SigningRequestServiceError,
  submissionSnapshot,
  validateNetwork,
  validateRequestId,
  validateSorobanAuthorizationForFreeze,
  validateStoredEnvelope,
  verifySorobanExecutionForBoundary,
} from './requestEvaluation.js';
import type {
  RequestServiceOptions,
  SubmitRequestOptions,
  TransactionLoader,
} from './requestEvaluation.js';

export { SigningRequestServiceError } from './requestEvaluation.js';
export type {
  AccountLoader,
  NetworkParametersLoader,
  RequestServiceOptions,
  SorobanExecutionVerificationResult,
  SorobanExecutionVerifier,
  SubmitRequestOptions,
  TransactionLoader,
  TransactionSubmitter,
} from './requestEvaluation.js';

export async function createSigningRequest(
  store: SigningRequestStore,
  input: { network: unknown; xdr: string },
  options: RequestServiceOptions & { idFactory?: () => string } = {},
): Promise<SigningRequestSnapshot> {
  const network = validateNetwork(input.network);
  const baseXdr = normalizeXdr(input.xdr);
  const accountLoader = options.accountLoader ?? loadAccount;
  const networkParametersLoader = options.networkParametersLoader;
  const analysis = await validateStoredEnvelope(
    baseXdr,
    network,
    accountLoader,
    networkParametersLoader,
    options.sorobanExecutionVerifier,
    true,
  );
  const inspection = analysis.inspection;
  if (options.sorobanOrigin) {
    if (!analysis.sorobanEffects || analysis.sorobanEffects.digest !== options.sorobanOrigin.effectsDigest) {
      throw new SigningRequestServiceError(
        'Soroban execution effects changed after the linked Intent preparation. Return to Contract Authorization and prepare the transaction again.',
        409,
        'soroban_origin_effects_changed',
      );
    }
  }
  const discoverySignerKeys = requestDiscoverySignerKeys(
    analysis.accountLookups.map((lookup) => lookup.account),
    inspection.extraSigners,
  );
  const now = options.now ?? new Date();
  const id = options.idFactory?.() ?? createSigningRequestId();
  validateRequestId(id);
  const request: StoredSigningRequest = {
    version: 1,
    id,
    network,
    baseXdr,
    transactionHash: transactionHashHex(baseXdr, network),
    createdAt: now.toISOString(),
    expiresAt: expiryForInspection(inspection, now).toISOString(),
    discoverySignerKeys,
    capabilityHash: options.capabilityHash,
    ...(options.executionPolicy ? { executionPolicy: options.executionPolicy } : {}),
    ...(analysis.sorobanEffects ? { sorobanEffectsBaseline: analysis.sorobanEffects } : {}),
    ...(options.sorobanOrigin ? { sorobanOrigin: options.sorobanOrigin } : {}),
  };

  await store.createRequest(request);
  return buildSnapshot(request, [], null, now, accountLoader, networkParametersLoader);
}

export async function getSigningRequest(
  store: SigningRequestStore,
  idValue: string,
  options: RequestServiceOptions = {},
): Promise<SigningRequestSnapshot> {
  const request = await loadRequestRecord(store, idValue);
  return getSigningRequestForStoredRequest(store, request, options);
}

export async function getSigningRequestForStoredRequest(
  store: SigningRequestStore,
  request: StoredSigningRequest,
  options: RequestServiceOptions = {},
  readFacts?: StoredSigningRequestReadFacts,
): Promise<SigningRequestSnapshot> {
  const now = options.now ?? new Date();
  const facts = readFacts ?? await loadSigningRequestReadFacts(store, request);
  const { contributions, submission } = facts;
  const accountLoader = options.accountLoader ?? loadAccount;
  const networkParametersLoader = options.networkParametersLoader;
  const snapshot = await buildSnapshot(
    request,
    contributions,
    submission,
    now,
    accountLoader,
    networkParametersLoader,
  );
  if (submission || !['stale', 'expired', 'blocked'].includes(snapshot.status)) return snapshot;

  let confirmed: TransactionSubmissionResult | null;
  try {
    confirmed = await lookupConfirmedTransaction(
      request,
      options.transactionLoader ?? loadTransactionByHash,
    );
  } catch (cause) {
    if (cause instanceof SigningRequestServiceError && cause.code === 'transaction_lookup_unavailable') {
      return snapshot;
    }
    throw cause;
  }
  if (!confirmed) return snapshot;

  const persisted = await persistConfirmedSubmission(store, request, confirmed, now);
  return buildSnapshot(
    request,
    contributions,
    persisted,
    now,
    accountLoader,
    networkParametersLoader,
  );
}

export async function loadSigningRequestReadFacts(
  store: SigningRequestStore,
  request: StoredSigningRequest,
): Promise<StoredSigningRequestReadFacts> {
  const [contributions, submission] = await Promise.all([
    store.listContributions(request.id),
    store.getSubmission(request.id, request.transactionHash),
  ]);
  return { contributions, submission };
}

export async function contributeSigningRequest(
  store: SigningRequestStore,
  idValue: string,
  signedXdrValue: string,
  options: RequestServiceOptions & { expectedSignerAddress?: string; contributionActor?: AgentActorProvenance } = {},
): Promise<{ request: SigningRequestSnapshot; addedSignatureCount: number; duplicateSignatureCount: number; contributionDigest?: string; acceptedSignerAddresses: string[] }> {
  const request = await loadRequestRecord(store, idValue);
  const now = options.now ?? new Date();
  if (requestExpired(request, now)) {
    throw new SigningRequestServiceError('This signing request has expired.', 410, 'request_expired');
  }
  const submission = await store.getSubmission(request.id, request.transactionHash);
  if (submission) {
    throw new SigningRequestServiceError('This signing request has already been submitted.', 409, 'request_submitted');
  }

  const contributions = await store.listContributions(request.id);
  const current = mergeContributions(request, contributions);
  const signedXdr = normalizeXdr(signedXdrValue);
  let merge;
  try {
    merge = mergeSignedTransactionXdr(current.mergedXdr, signedXdr, request.network);
  } catch (cause) {
    throw new SigningRequestServiceError(
      cause instanceof Error ? cause.message : 'Unable to merge this signed transaction.',
      400,
      'invalid_contribution',
    );
  }

  const accountLoader = options.accountLoader ?? loadAccount;
  const networkParametersLoader = options.networkParametersLoader;
  if (merge.addedSignatureCount === 0) {
    return {
      request: await buildSnapshot(
        request,
        contributions,
        null,
        now,
        accountLoader,
        networkParametersLoader,
      ),
      addedSignatureCount: 0,
      duplicateSignatureCount: merge.duplicateSignatureCount,
      acceptedSignerAddresses: [],
    };
  }

  const analysis = await validateStoredEnvelope(merge.mergedXdr, request.network, accountLoader, networkParametersLoader);
  const acceptedSignatures = acceptedSignatureEvidence(
    merge.mergedXdr,
    request.network,
    analysis,
    merge.existingSignatureCount,
  );
  if (acceptedSignatures.length !== merge.addedSignatureCount) {
    throw new SigningRequestServiceError('Unable to attribute every newly accepted signature.', 400, 'unattributed_signature');
  }
  if (options.expectedSignerAddress && acceptedSignatures.some((item) => item.signerKey !== options.expectedSignerAddress)) {
    throw new SigningRequestServiceError(
      'This Agent credential may contribute only signatures attributable to its Signer Principal.',
      403,
      'agent_signature_principal_mismatch',
    );
  }
  const digest = contributionDigest(signedXdr);
  const contribution: StoredSignatureContribution = {
    version: 2,
    digest,
    signedXdr,
    receivedAt: now.toISOString(),
    acceptedSignatures,
    ...(options.contributionActor ? { submittedBy: options.contributionActor } : {}),
    provenance: 'in_product_contribution',
  };
  await store.putContribution(request.id, contribution);

  return {
    request: await getSigningRequest(store, request.id, {
      now,
      accountLoader,
      networkParametersLoader,
      transactionLoader: options.transactionLoader,
    }),
    addedSignatureCount: merge.addedSignatureCount,
    duplicateSignatureCount: merge.duplicateSignatureCount,
    contributionDigest: digest,
    acceptedSignerAddresses: [...new Set(acceptedSignatures.map((item) => item.signerKey).filter((key) => key.startsWith('G')))],
  };
}

async function persistConfirmedSubmission(
  store: SigningRequestStore,
  request: StoredSigningRequest,
  result: TransactionSubmissionResult,
  now: Date,
): Promise<StoredSubmissionResult> {
  if (!result.successful || result.hash !== request.transactionHash) {
    throw new SigningRequestServiceError(
      'Horizon returned an unexpected transaction result.',
      502,
      'unexpected_submission_result',
    );
  }
  const submission = confirmedSubmission(result, now);
  await store.putSubmission(request.id, submission);
  return submission;
}

async function lookupConfirmedTransaction(
  request: StoredSigningRequest,
  loader: TransactionLoader,
): Promise<TransactionSubmissionResult | null> {
  try {
    const result = await loader(request.transactionHash, request.network);
    return result?.successful ? result : null;
  } catch (cause) {
    throw new SigningRequestServiceError(
      cause instanceof Error ? `Unable to check whether this transaction is already on-chain: ${cause.message}` : 'Unable to check whether this transaction is already on-chain.',
      503,
      'transaction_lookup_unavailable',
    );
  }
}

export async function submitSigningRequest(
  store: SigningRequestStore,
  idValue: string,
  options: SubmitRequestOptions = {},
): Promise<SigningRequestSnapshot> {
  const request = await loadRequestRecord(store, idValue);
  const now = options.now ?? new Date();
  const accountLoader = options.accountLoader ?? loadAccount;
  const networkParametersLoader = options.networkParametersLoader;
  const transactionLoader = options.transactionLoader ?? loadTransactionByHash;
  const transactionSubmitter = options.transactionSubmitter ?? submitTransactionXdr;

  const [contributions, storedSubmission] = await Promise.all([
    store.listContributions(request.id),
    store.getSubmission(request.id, request.transactionHash),
  ]);
  if (storedSubmission) {
    return buildSnapshot(
      request,
      contributions,
      storedSubmission,
      now,
      accountLoader,
      networkParametersLoader,
    );
  }

  const alreadyConfirmed = await lookupConfirmedTransaction(request, transactionLoader);
  if (alreadyConfirmed) {
    const submission = await persistConfirmedSubmission(store, request, alreadyConfirmed, now);
    return buildSnapshot(
      request,
      contributions,
      submission,
      now,
      accountLoader,
      networkParametersLoader,
    );
  }

  if (requestExpired(request, now)) {
    throw new SigningRequestServiceError('This signing request has expired.', 410, 'request_expired');
  }

  const current = await buildSnapshot(
    request,
    contributions,
    null,
    now,
    accountLoader,
    networkParametersLoader,
  );
  if (current.status !== 'ready') {
    if (current.status === 'stale') {
      throw new SigningRequestServiceError(current.statusDetail ?? 'This transaction sequence is stale.', 409, 'transaction_stale');
    }
    if (current.status === 'expired') {
      throw new SigningRequestServiceError(current.statusDetail ?? 'This transaction has expired.', 410, 'transaction_expired');
    }
    if (current.status === 'waiting_preconditions') {
      throw new SigningRequestServiceError(current.statusDetail ?? 'Transaction preconditions are not yet satisfied.', 409, 'preconditions_not_met');
    }
    if (current.status === 'blocked') {
      throw new SigningRequestServiceError(current.statusDetail ?? 'This signing request is blocked.', 409, 'request_blocked');
    }
    throw new SigningRequestServiceError(
      'This signing request does not yet have enough valid authorization to submit.',
      409,
      'authorization_incomplete',
    );
  }

  const currentSorobanEffects = await verifySorobanExecutionForBoundary(
    current.mergedXdr,
    request.network,
    inspectStoredEnvelope(current.mergedXdr, request.network),
    options.sorobanExecutionVerifier,
  );
  if (request.sorobanEffectsBaseline) {
    if (!currentSorobanEffects) {
      throw new SigningRequestServiceError(
        'Soroban effects verification did not return the baseline needed for safe submission.',
        503,
        'soroban_effects_verification_unavailable',
      );
    }
    const effectsDiff = compareSorobanEffects(request.sorobanEffectsBaseline, currentSorobanEffects);
    if (effectsDiff.requiresReauthorization) {
      throw new SigningRequestServiceError(
        'Soroban execution effects changed structurally after this Proposal was created. Return to the original Intent, refresh authorization, and create a fresh Proposal.',
        409,
        'soroban_effects_reauthorization_required',
        { effectsDiff },
      );
    }
    if (effectsDiff.requiresExplicitReview
      && options.acceptedEffectsDigest?.trim() !== currentSorobanEffects.digest) {
      throw new SigningRequestServiceError(
        'Soroban numeric execution effects changed materially after this Proposal was created. Review the percentage differences and explicitly accept the current effects before submission.',
        409,
        'soroban_effects_review_required',
        { effectsDiff },
      );
    }
  }

  try {
    const result = await transactionSubmitter(current.mergedXdr, request.network);
    const submission = await persistConfirmedSubmission(store, request, result, now);
    const snapshot = await buildSnapshot(
      request,
      contributions,
      submission,
      now,
      accountLoader,
      networkParametersLoader,
    );
    if (options.submittedByAddress) {
      try {
        await recordSubmittedActivity(store, snapshot, options.submittedByAddress);
      } catch (cause) {
        // Confirmation is the hard fact. Audit projection failure must not make
        // a successful on-chain submission look failed to the caller.
        console.error('Signing request submitter activity write failed', { requestId: request.id, cause });
      }
    }
    return snapshot;
  } catch (cause) {
    if (cause instanceof SigningRequestServiceError) throw cause;
    if (cause instanceof TransactionSubmissionError) {
      if (cause.outcomeUnknown || cause.transactionCode === 'tx_bad_seq') {
        const confirmed = await lookupConfirmedTransaction(request, transactionLoader);
        if (confirmed) {
          const submission = await persistConfirmedSubmission(store, request, confirmed, now);
          return buildSnapshot(
            request,
            contributions,
            submission,
            now,
            accountLoader,
            networkParametersLoader,
          );
        }
      }
      throw new SigningRequestServiceError(
        cause.message,
        cause.outcomeUnknown ? 504 : (cause.httpStatus ?? 400),
        cause.outcomeUnknown ? 'submission_outcome_unknown' : 'submission_failed',
      );
    }
    throw new SigningRequestServiceError(
      cause instanceof Error ? `Unable to submit transaction: ${cause.message}` : 'Unable to submit transaction.',
      502,
      'submission_failed',
    );
  }
}
