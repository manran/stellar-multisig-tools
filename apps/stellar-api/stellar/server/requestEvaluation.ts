import { createHash } from 'node:crypto';
import type { AgentActorProvenance } from '@multisig-tools/stellar-core/agentAccessTypes.js';
import { FeeBumpTransaction, Networks, TransactionBuilder } from '@stellar/stellar-sdk/base';
import {
  loadAccount,
  loadTransactionByHash,
  submitTransactionXdr,
  TransactionSubmissionError,
} from '@multisig-tools/stellar-core/horizon.js';
import type { StellarNetworkParameters, TransactionSubmissionResult } from '@multisig-tools/stellar-core/horizon.js';
import { assessTransactionPreconditions } from '@multisig-tools/stellar-core/transactionPreconditions.js';
import { analyzeEnvelopeSignatures } from '@multisig-tools/stellar-core/signatureAnalysis.js';
import { mergeSignedTransactionXdr, transactionHashHex } from '@multisig-tools/stellar-core/signatureMerge.js';
import { analyzeTransactionAuthorization } from '@multisig-tools/stellar-core/transactionAuthorization.js';
import type {
  AccountLookupResult,
  TransactionAuthorizationStatus,
} from '@multisig-tools/stellar-core/transactionAuthorization.js';
import { inspectTransactionXdr } from '@multisig-tools/stellar-core/transactionXdr.js';
import {
  analyzeSorobanGAccountAuthorization,
  assertSorobanTransactionPreparedForFreeze,
} from '@multisig-tools/stellar-core/sorobanAuthorization.js';
import { analyzeKnownSorobanContractAuthorization } from '@multisig-tools/stellar-core/sorobanContractAdapter.js';
import { compareSorobanEffects, type SorobanEffectsSnapshot } from '@multisig-tools/stellar-core/sorobanEffects.js';
import type { TransactionXdrInspection } from '@multisig-tools/stellar-core/transactionXdr.js';
import type {
  SigningRequestSnapshot,
  SigningRequestStatusReason,
  SigningRequestSubmission,
  SorobanRequestOrigin,
} from '@multisig-tools/stellar-core/requestTypes.js';
import type { StellarAccountSnapshot, StellarNetwork, StellarSigner } from '@multisig-tools/stellar-core/types.js';
import { createSigningRequestId, isValidSigningRequestId } from './requestLocator.js';
import { requestDiscoverySignerKeys } from './requestDiscovery.js';
import { recordSubmittedActivity } from './requestActivity.js';
import type {
  SigningRequestStore,
  StoredAcceptedSignature,
  StoredSigningRequestReadFacts,
  StoredSignatureContribution,
  StoredSigningRequest,
  StoredSubmissionResult,
} from './requestStore.js';

export const REQUEST_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_XDR_CHARS = 256 * 1024;

export class SigningRequestServiceError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(message: string, status: number, code: string, details?: unknown) {
    super(message);
    this.name = 'SigningRequestServiceError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export type AccountLoader = (
  accountId: string,
  network: StellarNetwork,
) => Promise<StellarAccountSnapshot>;

export type NetworkParametersLoader = (
  network: StellarNetwork,
) => Promise<StellarNetworkParameters>;

export type TransactionLoader = (
  hash: string,
  network: StellarNetwork,
) => Promise<TransactionSubmissionResult | null>;

export type TransactionSubmitter = (
  envelopeXdr: string,
  network: StellarNetwork,
) => Promise<TransactionSubmissionResult>;

export type SorobanExecutionVerificationResult =
  | { status: 'verified'; effects?: SorobanEffectsSnapshot }
  | { status: 'invalid'; detail: string }
  | { status: 'unavailable'; detail: string };

export type SorobanExecutionVerifier = (
  envelopeXdr: string,
  network: StellarNetwork,
) => Promise<SorobanExecutionVerificationResult>;

interface EnvelopeAnalysis {
  inspection: TransactionXdrInspection;
  accountLookups: AccountLookupResult[];
  authorization: TransactionAuthorizationStatus;
  unrecognizedSignatureIndexes: number[];
  sorobanEffects?: SorobanEffectsSnapshot;
}

export interface RequestServiceOptions {
  now?: Date;
  accountLoader?: AccountLoader;
  networkParametersLoader?: NetworkParametersLoader;
  transactionLoader?: TransactionLoader;
  sorobanExecutionVerifier?: SorobanExecutionVerifier;
  capabilityHash?: string;
  sorobanOrigin?: SorobanRequestOrigin;
  executionPolicy?: { mode: 'multisigtools' };
}

export interface SubmitRequestOptions extends RequestServiceOptions {
  transactionSubmitter?: TransactionSubmitter;
  acceptedEffectsDigest?: string;
  submittedByAddress?: string;
}

export function normalizeXdr(xdr: string): string {
  const normalized = xdr.trim();
  if (!normalized) throw new SigningRequestServiceError('Transaction envelope XDR is required.', 400, 'invalid_xdr');
  if (normalized.length > MAX_XDR_CHARS) throw new SigningRequestServiceError('Transaction envelope XDR is too large.', 413, 'xdr_too_large');
  return normalized;
}

export function validateNetwork(network: unknown): StellarNetwork {
  if (network === 'public' || network === 'testnet') return network;
  throw new SigningRequestServiceError('Network must be public or testnet.', 400, 'invalid_network');
}

export function validateRequestId(id: string): string {
  if (!isValidSigningRequestId(id)) {
    throw new SigningRequestServiceError('Invalid signing request id.', 400, 'invalid_request_id');
  }
  return id;
}

export function signerTypeForKey(key: string): string {
  if (key.startsWith('G')) return 'ed25519_public_key';
  if (key.startsWith('T')) return 'preauth_tx';
  if (key.startsWith('X')) return 'sha256_hash';
  if (key.startsWith('P')) return 'ed25519_signed_payload';
  return 'unknown';
}

export async function loadPolicies(
  inspection: TransactionXdrInspection,
  network: StellarNetwork,
  accountLoader: AccountLoader,
): Promise<AccountLookupResult[]> {
  const accountIds = [...new Set(inspection.sourceRequirements.map((requirement) => requirement.accountId))];
  try {
    return await Promise.all(accountIds.map(async (accountId) => ({
      accountId,
      account: await accountLoader(accountId, network),
    })));
  } catch (cause) {
    throw new SigningRequestServiceError(
      cause instanceof Error ? `Unable to refresh signer policy: ${cause.message}` : 'Unable to refresh signer policy.',
      503,
      'policy_unavailable',
    );
  }
}

export function recognizedSignatureIndexes(
  envelopeXdr: string,
  network: StellarNetwork,
  inspection: TransactionXdrInspection,
  accountLookups: AccountLookupResult[],
): Set<number> {
  const recognized = new Set<number>();
  for (const lookup of accountLookups) {
    if (!lookup.account) continue;
    const analysis = analyzeEnvelopeSignatures(envelopeXdr, network, lookup.account.signers, 'inner');
    for (const match of analysis.matchedSigners) {
      if (match.signatureIndex !== undefined) recognized.add(match.signatureIndex);
    }
  }

  if (inspection.extraSigners.length > 0) {
    const signers: StellarSigner[] = inspection.extraSigners.map((key) => ({
      key,
      type: signerTypeForKey(key),
      weight: 1,
    }));
    const analysis = analyzeEnvelopeSignatures(envelopeXdr, network, signers, 'inner');
    for (const match of analysis.matchedSigners) {
      if (match.signatureIndex !== undefined) recognized.add(match.signatureIndex);
    }
  }

  return recognized;
}

export function inspectStoredEnvelope(
  envelopeXdr: string,
  network: StellarNetwork,
): TransactionXdrInspection {
  try {
    const inspection = inspectTransactionXdr(envelopeXdr, network);
    // The stored-request contract remains classic-envelope only until fee-bump
    // inner/outer signature state has a dedicated request model.
    transactionHashHex(envelopeXdr, network);
    return inspection;
  } catch (cause) {
    throw new SigningRequestServiceError(
      cause instanceof Error ? cause.message : 'Invalid transaction envelope XDR.',
      400,
      'invalid_xdr',
    );
  }
}

export async function analyzeStoredEnvelope(
  envelopeXdr: string,
  network: StellarNetwork,
  accountLoader: AccountLoader,
  inspected?: TransactionXdrInspection,
): Promise<EnvelopeAnalysis> {
  const inspection = inspected ?? inspectStoredEnvelope(envelopeXdr, network);

  const accountLookups = await loadPolicies(inspection, network, accountLoader);
  const recognized = recognizedSignatureIndexes(envelopeXdr, network, inspection, accountLookups);
  const unrecognizedSignatureIndexes = Array.from(
    { length: inspection.innerSignatureCount },
    (_, index) => index,
  ).filter((index) => !recognized.has(index));
  const authorization = analyzeTransactionAuthorization(
    envelopeXdr,
    network,
    inspection,
    accountLookups,
  );

  return {
    inspection,
    accountLookups,
    authorization,
    unrecognizedSignatureIndexes,
  };
}

export async function validateSorobanAuthorizationForFreeze(
  envelopeXdr: string,
  network: StellarNetwork,
  inspection: TransactionXdrInspection,
  accountLoader: AccountLoader,
  networkParametersLoader: NetworkParametersLoader | undefined,
): Promise<SorobanEffectsSnapshot | null> {
  if (!inspection.operations.some((operation) => operation.type === 'invokeHostFunction')) return null;
  try {
    assertSorobanTransactionPreparedForFreeze(envelopeXdr, network);
  } catch (cause) {
    throw new SigningRequestServiceError(
      cause instanceof Error ? cause.message : 'Soroban execution resources have not been assembled yet.',
      400,
      'soroban_authorization_not_prepared',
    );
  }
  if (!networkParametersLoader) {
    throw new SigningRequestServiceError(
      'Latest ledger state is required to verify Soroban authorization before Sign.',
      503,
      'soroban_authorization_unavailable',
    );
  }
  let parameters: StellarNetworkParameters;
  try {
    parameters = await networkParametersLoader(network);
  } catch (cause) {
    throw new SigningRequestServiceError(
      cause instanceof Error ? `Unable to verify Soroban authorization against the latest ledger: ${cause.message}` : 'Unable to verify Soroban authorization against the latest ledger.',
      503,
      'soroban_authorization_unavailable',
    );
  }
  let authorization;
  try {
    authorization = await analyzeSorobanGAccountAuthorization({
      envelopeXdr,
      network,
      currentLedger: parameters.ledgerSequence,
      accountLoader,
    });
  } catch (cause) {
    throw new SigningRequestServiceError(
      cause instanceof Error ? `Unable to refresh Soroban authorizer policy: ${cause.message}` : 'Unable to refresh Soroban authorizer policy.',
      503,
      'soroban_authorization_unavailable',
    );
  }
  if (!authorization.supported) {
    let contractAuthorization;
    try {
      contractAuthorization = analyzeKnownSorobanContractAuthorization({
        envelopeXdr,
        network,
        currentLedger: parameters.ledgerSequence,
      });
    } catch (cause) {
      throw new SigningRequestServiceError(
        cause instanceof Error ? `Unable to verify configured contract-account authorization: ${cause.message}` : 'Unable to verify configured contract-account authorization.',
        503,
        'soroban_authorization_unavailable',
      );
    }
    if (!contractAuthorization.supported) {
      throw new SigningRequestServiceError(
        contractAuthorization.reason ?? authorization.reason ?? 'This Soroban authorization shape is not supported yet.',
        400,
        'soroban_authorization_unsupported',
      );
    }
    if (contractAuthorization.expired) {
      throw new SigningRequestServiceError(
        'Contract-account Soroban authorization has already expired. Re-simulate and collect fresh authorization before starting Sign.',
        400,
        'soroban_authorization_expired',
      );
    }
    if (!contractAuthorization.ready) {
      throw new SigningRequestServiceError(
        'The configured contract-account credential is not yet present and enforce-ready.',
        400,
        'soroban_authorization_incomplete',
      );
    }
    return;
  }
  if (authorization.expired) {
    throw new SigningRequestServiceError(
      'Soroban authorization has already expired. Re-simulate and collect fresh authorization before starting Sign.',
      400,
      'soroban_authorization_expired',
    );
  }
  if (!authorization.ready) {
    throw new SigningRequestServiceError(
      'Detached G-account Soroban authorization does not yet satisfy the current account signing policy.',
      400,
      'soroban_authorization_incomplete',
    );
  }
}

export async function verifySorobanExecutionForBoundary(
  envelopeXdr: string,
  network: StellarNetwork,
  inspection: TransactionXdrInspection,
  verifier: SorobanExecutionVerifier | undefined,
): Promise<SorobanEffectsSnapshot | null> {
  if (!inspection.operations.some((operation) => operation.type === 'invokeHostFunction')) return null;
  if (!verifier) {
    throw new SigningRequestServiceError(
      'Soroban execution verification is temporarily unavailable. The Proposal was not frozen.',
      503,
      'soroban_execution_verification_unavailable',
    );
  }
  let result: SorobanExecutionVerificationResult;
  try {
    result = await verifier(envelopeXdr, network);
  } catch (cause) {
    throw new SigningRequestServiceError(
      cause instanceof Error ? `Unable to verify Soroban execution: ${cause.message}` : 'Unable to verify Soroban execution.',
      503,
      'soroban_execution_verification_unavailable',
    );
  }
  if (result.status === 'unavailable') {
    throw new SigningRequestServiceError(
      result.detail,
      503,
      'soroban_execution_verification_unavailable',
    );
  }
  if (result.status === 'invalid') {
    throw new SigningRequestServiceError(
      result.detail,
      400,
      'soroban_execution_failed',
    );
  }
  return result.effects ?? null;
}

export async function validateStoredEnvelope(
  envelopeXdr: string,
  network: StellarNetwork,
  accountLoader: AccountLoader,
  networkParametersLoader?: NetworkParametersLoader,
  sorobanExecutionVerifier?: SorobanExecutionVerifier,
  requireSorobanExecutionVerification = false,
): Promise<EnvelopeAnalysis> {
  const inspection = inspectStoredEnvelope(envelopeXdr, network);
  await validateSorobanAuthorizationForFreeze(
    envelopeXdr,
    network,
    inspection,
    accountLoader,
    networkParametersLoader,
  );
  let sorobanEffects: SorobanEffectsSnapshot | null = null;
  if (requireSorobanExecutionVerification) {
    sorobanEffects = await verifySorobanExecutionForBoundary(
      envelopeXdr,
      network,
      inspection,
      sorobanExecutionVerifier,
    );
  }
  const analysis = await analyzeStoredEnvelope(envelopeXdr, network, accountLoader, inspection);
  if (analysis.unrecognizedSignatureIndexes.length > 0) {
    throw new SigningRequestServiceError(
      `Signature ${analysis.unrecognizedSignatureIndexes.map((index) => `#${index + 1}`).join(', ')} does not match any current source-account or required extra signer.`,
      400,
      'unrecognized_signature',
    );
  }

  if (analysis.authorization.innerOutcome === 'bad_auth_extra') {
    throw new SigningRequestServiceError(
      'This signature set would be rejected by Stellar Core with txBAD_AUTH_EXTRA.',
      400,
      'bad_auth_extra',
    );
  }
  return sorobanEffects ? { ...analysis, sorobanEffects } : analysis;
}


export function passphrase(network: StellarNetwork): string {
  return network === 'testnet' ? Networks.TESTNET : Networks.PUBLIC;
}

export function hex(value: Uint8Array): string {
  return Buffer.from(value).toString('hex');
}

export function acceptedSignatureEvidence(
  envelopeXdr: string,
  network: StellarNetwork,
  analysis: EnvelopeAnalysis,
  firstAddedIndex: number,
): StoredAcceptedSignature[] {
  const signers = new Map<string, StellarSigner>();
  for (const lookup of analysis.accountLookups) {
    for (const signer of lookup.account?.signers ?? []) signers.set(signer.key, signer);
  }
  for (const key of analysis.inspection.extraSigners) {
    if (!signers.has(key)) signers.set(key, { key, type: signerTypeForKey(key), weight: 1 });
  }

  const matches = analyzeEnvelopeSignatures(envelopeXdr, network, [...signers.values()], 'inner').matchedSigners;
  const signerByIndex = new Map<number, string>();
  for (const match of matches) {
    if (match.automatic || match.signatureIndex === undefined || match.signatureIndex < firstAddedIndex) continue;
    const existing = signerByIndex.get(match.signatureIndex);
    if (!existing || existing === match.signerKey) signerByIndex.set(match.signatureIndex, match.signerKey);
  }

  const parsed = TransactionBuilder.fromXdr(envelopeXdr, passphrase(network));
  const transaction = parsed instanceof FeeBumpTransaction ? parsed.innerTransaction : parsed;
  const evidence: StoredAcceptedSignature[] = [];
  for (let signatureIndex = firstAddedIndex; signatureIndex < transaction.signatures.length; signatureIndex += 1) {
    const signerKey = signerByIndex.get(signatureIndex);
    if (!signerKey) continue;
    const signature = transaction.signatures[signatureIndex];
    const bytes = signature.signature.toBytes();
    evidence.push({
      signatureIndex,
      signerKey,
      signatureHint: hex(signature.hint.toBytes()),
      signatureDigest: createHash('sha256').update(bytes).digest('hex'),
    });
  }
  return evidence;
}

export function expiryForInspection(inspection: TransactionXdrInspection, now: Date): Date {
  const defaultExpiry = now.getTime() + REQUEST_TTL_MS;
  const maxTime = inspection.timeBounds?.maxTime;
  if (!maxTime || maxTime === '0') return new Date(defaultExpiry);

  const transactionExpiry = Number(maxTime) * 1000;
  if (!Number.isFinite(transactionExpiry)) return new Date(defaultExpiry);
  if (transactionExpiry <= now.getTime()) {
    throw new SigningRequestServiceError('The transaction time bounds have already expired.', 400, 'transaction_expired');
  }
  return new Date(Math.min(defaultExpiry, transactionExpiry));
}

export function contributionDigest(signedXdr: string): string {
  return createHash('sha256').update(signedXdr).digest('hex');
}

export function requestExpired(request: StoredSigningRequest, now: Date): boolean {
  return new Date(request.expiresAt).getTime() <= now.getTime();
}

export async function loadRequestRecord(
  store: SigningRequestStore,
  idValue: string,
): Promise<StoredSigningRequest> {
  const id = validateRequestId(idValue);
  const request = await store.getRequest(id);
  if (!request) throw new SigningRequestServiceError('Signing request not found.', 404, 'request_not_found');
  return request;
}

export function mergeContributions(
  request: StoredSigningRequest,
  contributions: StoredSignatureContribution[],
): { mergedXdr: string; contributionCount: number; signatureCount: number } {
  let mergedXdr = request.baseXdr;
  let contributionCount = 0;

  const ordered = [...contributions].sort((a, b) =>
    a.receivedAt.localeCompare(b.receivedAt) || a.digest.localeCompare(b.digest),
  );
  for (const contribution of ordered) {
    const merge = mergeSignedTransactionXdr(mergedXdr, contribution.signedXdr, request.network);
    if (merge.addedSignatureCount === 0) continue;
    mergedXdr = merge.mergedXdr;
    contributionCount += 1;
  }

  const inspection = inspectTransactionXdr(mergedXdr, request.network);
  return {
    mergedXdr,
    contributionCount,
    signatureCount: inspection.innerSignatureCount,
  };
}

export function submissionSnapshot(submission: StoredSubmissionResult): SigningRequestSubmission {
  return {
    transactionHash: submission.transactionHash,
    ledger: submission.ledger,
    submittedAt: submission.submittedAt,
  };
}

export function confirmedSubmission(
  result: TransactionSubmissionResult,
  fallbackTime: Date,
): StoredSubmissionResult {
  return {
    version: 1,
    transactionHash: result.hash,
    ledger: result.ledger,
    submittedAt: result.createdAt ?? fallbackTime.toISOString(),
  };
}

export function needsLedgerContext(inspection: TransactionXdrInspection): boolean {
  return inspection.operations.some((operation) => operation.type === 'invokeHostFunction')
    || inspection.timeBounds !== undefined
    || inspection.ledgerBounds !== undefined
    || (inspection.minAccountSequenceAge !== undefined && inspection.minAccountSequenceAge !== '0')
    || (inspection.minAccountSequenceLedgerGap ?? 0) > 0;
}

export async function loadLedgerContext(
  inspection: TransactionXdrInspection,
  network: StellarNetwork,
  networkParametersLoader: NetworkParametersLoader | undefined,
): Promise<StellarNetworkParameters | null> {
  if (!needsLedgerContext(inspection) || !networkParametersLoader) return null;
  try {
    return await networkParametersLoader(network);
  } catch {
    // A missing ledger snapshot keeps the request active but not submittable.
    // The shared evaluator will block submission without hiding the request.
    return null;
  }
}

export async function transactionLifecycle(
  analysis: EnvelopeAnalysis,
  now: Date,
  networkParameters: StellarNetworkParameters | null,
  networkContextExpected: boolean,
): Promise<{
  status: 'stale' | 'blocked' | 'expired' | 'waiting_preconditions';
  reason: SigningRequestStatusReason;
  detail: string;
} | null> {
  const source = analysis.accountLookups.find(
    (lookup) => lookup.accountId === analysis.inspection.transactionSourceAccount,
  )?.account ?? null;
  if (needsLedgerContext(analysis.inspection) && networkContextExpected && !networkParameters) {
    return {
      status: 'waiting_preconditions',
      reason: 'preconditions_unavailable',
      detail: 'Latest ledger state is temporarily unavailable; execution conditions cannot be confirmed yet.',
    };
  }
  const assessment = assessTransactionPreconditions(
    analysis.inspection,
    source,
    { networkParameters, now },
  );
  if (assessment.readyForSubmit) return null;

  const issue = assessment.checks.find((check) => check.status === 'fail')
    ?? assessment.checks.find((check) => check.status === 'wait')
    ?? assessment.checks.find((check) => check.status === 'unknown');
  const detail = issue?.detail ?? 'Transaction preconditions could not be evaluated.';

  if (assessment.status === 'stale') {
    return { status: 'stale', reason: 'sequence_stale', detail: 'The source account has already moved past this transaction. Create a fresh transaction to continue.' };
  }
  if (assessment.status === 'expired') {
    return { status: 'expired', reason: 'transaction_expired', detail: 'This transaction is past its valid signing window. Create a fresh transaction to continue.' };
  }
  if (assessment.status === 'not_yet_valid') {
    return { status: 'waiting_preconditions', reason: 'preconditions_not_met', detail: 'This transaction is not valid yet. It will become executable after its configured conditions are reached.' };
  }
  if (assessment.status === 'unknown') {
    return { status: 'waiting_preconditions', reason: 'preconditions_unavailable', detail: 'The latest execution conditions could not be confirmed yet.' };
  }
  return { status: 'blocked', reason: 'preconditions_failed', detail };
}

export async function sorobanAuthorizationLifecycle(
  envelopeXdr: string,
  network: StellarNetwork,
  inspection: TransactionXdrInspection,
  accountLoader: AccountLoader,
  networkParameters: StellarNetworkParameters | null,
  networkContextExpected: boolean,
): Promise<{
  status: 'blocked' | 'waiting_preconditions';
  reason: SigningRequestStatusReason;
  detail: string;
} | null> {
  if (!inspection.operations.some((operation) => operation.type === 'invokeHostFunction')) return null;
  try {
    assertSorobanTransactionPreparedForFreeze(envelopeXdr, network);
  } catch (cause) {
    return {
      status: 'blocked',
      reason: 'soroban_authorization_invalid',
      detail: cause instanceof Error ? cause.message : 'Soroban execution resources are not frozen correctly.',
    };
  }
  if (networkContextExpected && !networkParameters) {
    return {
      status: 'waiting_preconditions',
      reason: 'soroban_authorization_unavailable',
      detail: 'Latest ledger state is temporarily unavailable; Soroban authorization validity cannot be confirmed yet.',
    };
  }
  if (!networkParameters) {
    return {
      status: 'waiting_preconditions',
      reason: 'soroban_authorization_unavailable',
      detail: 'Latest ledger state is required to verify Soroban authorization validity.',
    };
  }
  let authorization;
  try {
    authorization = await analyzeSorobanGAccountAuthorization({
      envelopeXdr,
      network,
      currentLedger: networkParameters.ledgerSequence,
      accountLoader,
    });
  } catch {
    return {
      status: 'waiting_preconditions',
      reason: 'soroban_authorization_unavailable',
      detail: 'Current Soroban authorizer policy could not be refreshed. No authorization state was assumed.',
    };
  }
  if (!authorization.supported) {
    let contractAuthorization;
    try {
      contractAuthorization = analyzeKnownSorobanContractAuthorization({
        envelopeXdr,
        network,
        currentLedger: networkParameters.ledgerSequence,
      });
    } catch {
      return {
        status: 'waiting_preconditions',
        reason: 'soroban_authorization_unavailable',
        detail: 'Configured contract-account authorization could not be revalidated. No authorization state was assumed.',
      };
    }
    if (!contractAuthorization.supported) {
      return {
        status: 'blocked',
        reason: 'soroban_authorization_invalid',
        detail: contractAuthorization.reason ?? authorization.reason ?? 'The frozen Soroban authorization shape is no longer supported.',
      };
    }
    if (contractAuthorization.expired) {
      return {
        status: 'blocked',
        reason: 'soroban_authorization_expired',
        detail: 'Contract-account Soroban authorization expired after this Proposal was frozen. Create a fresh Proposal and collect authorization again.',
      };
    }
    if (!contractAuthorization.ready) {
      return {
        status: 'blocked',
        reason: 'soroban_authorization_invalid',
        detail: 'The frozen contract-account credential is no longer recognized as complete. Create a fresh Proposal.',
      };
    }
    return null;
  }
  if (authorization.expired) {
    return {
      status: 'blocked',
      reason: 'soroban_authorization_expired',
      detail: 'Soroban authorization expired after this Proposal was frozen. Create a fresh Proposal and collect authorization again.',
    };
  }
  if (!authorization.ready) {
    return {
      status: 'blocked',
      reason: 'soroban_authorization_invalid',
      detail: 'The frozen Soroban authorization no longer satisfies the current G-account signing policy. Create a fresh Proposal.',
    };
  }
  return null;
}

export async function buildSnapshot(
  request: StoredSigningRequest,
  contributions: StoredSignatureContribution[],
  submission: StoredSubmissionResult | null,
  now: Date,
  accountLoader: AccountLoader,
  networkParametersLoader: NetworkParametersLoader | undefined,
): Promise<SigningRequestSnapshot> {
  const merged = mergeContributions(request, contributions);
  const base = {
    id: request.id,
    network: request.network,
    transactionHash: request.transactionHash,
    baseXdr: request.baseXdr,
    mergedXdr: merged.mergedXdr,
    createdAt: request.createdAt,
    expiresAt: request.expiresAt,
    ...(request.creatorAddress ? { creatorAddress: request.creatorAddress } : {}),
    ...(request.proposerAddress ? { proposerAddress: request.proposerAddress } : {}),
    contributionCount: merged.contributionCount,
    signatureCount: merged.signatureCount,
    ...(request.sorobanOrigin ? { sorobanOrigin: request.sorobanOrigin } : {}),
    ...(request.templateRef ? { template: request.templateRef } : {}),
    ...(request.executionPolicy?.mode === 'external'
      ? { execution: {
          mode: 'external' as const,
          executor: {
            type: 'service' as const,
            id: request.integration.serviceId,
            ...(request.integration.serviceLabel ? { label: request.integration.serviceLabel } : {}),
          },
        } }
      : request.executionPolicy?.mode === 'multisigtools'
        ? { execution: { mode: 'multisigtools' as const } }
        : {}),
  };

  if (submission) {
    return {
      ...base,
      status: 'submitted',
      statusReason: 'ledger_confirmed',
      statusDetail: `Accepted by Stellar in ledger ${submission.ledger}.`,
      submission: submissionSnapshot(submission),
    };
  }

  if (requestExpired(request, now)) {
    return {
      ...base,
      status: 'expired',
      statusReason: 'request_expired',
      statusDetail: 'This signing request has expired and no longer accepts signatures or submission.',
    };
  }

  const analysis = await analyzeStoredEnvelope(merged.mergedXdr, request.network, accountLoader);
  if (analysis.unrecognizedSignatureIndexes.length > 0) {
    return {
      ...base,
      status: 'blocked',
      statusReason: 'stored_signature_unrecognized',
      statusDetail: `Stored signature ${analysis.unrecognizedSignatureIndexes.map((index) => `#${index + 1}`).join(', ')} no longer matches the current signer policy.`,
    };
  }

  if (analysis.authorization.innerOutcome === 'bad_auth_extra') {
    return {
      ...base,
      status: 'blocked',
      statusReason: 'extra_signature_invalid',
      statusDetail: 'The current signature set would now fail with txBAD_AUTH_EXTRA under the latest signer policy.',
    };
  }

  const networkParameters = await loadLedgerContext(
    analysis.inspection,
    request.network,
    networkParametersLoader,
  );
  const sorobanLifecycle = await sorobanAuthorizationLifecycle(
    merged.mergedXdr,
    request.network,
    analysis.inspection,
    accountLoader,
    networkParameters,
    Boolean(networkParametersLoader),
  );
  if (sorobanLifecycle) {
    return {
      ...base,
      status: sorobanLifecycle.status,
      statusReason: sorobanLifecycle.reason,
      statusDetail: sorobanLifecycle.detail,
    };
  }

  const lifecycle = await transactionLifecycle(
    analysis,
    now,
    networkParameters,
    Boolean(networkParametersLoader),
  );
  if (lifecycle && lifecycle.status !== 'waiting_preconditions') {
    return { ...base, status: lifecycle.status, statusReason: lifecycle.reason, statusDetail: lifecycle.detail };
  }

  if (analysis.authorization.coreAuthorizationValid) {
    if (lifecycle?.status === 'waiting_preconditions') {
      return {
        ...base,
        status: 'waiting_preconditions',
        statusReason: lifecycle.reason,
        statusDetail: lifecycle.detail,
      };
    }
    return {
      ...base,
      status: 'ready',
      statusReason: 'authorization_complete',
      statusDetail: 'Current signatures satisfy Stellar Core authorization and transaction precondition checks.',
    };
  }

  return {
    ...base,
    status: 'awaiting_signatures',
    statusReason: 'signatures_required',
    statusDetail: 'Waiting for additional valid signatures.',
  };
}

