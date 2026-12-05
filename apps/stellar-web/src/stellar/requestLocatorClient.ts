import { privateSessionAddressHeaders } from '@multisig-tools/stellar-core/privateSessionTransport';
import type {
  SigningRequestApiError,
  SigningRequestSnapshot,
  SigningRequestStatus,
} from '@multisig-tools/stellar-core/requestTypes';
import type { StellarNetwork } from '@multisig-tools/stellar-core/types';
import { isCurrentWorkspaceNavigationState, stellarHref } from '../workspaceNavigation';

export const REQUEST_POLL_INTERVAL_MS = 30_000;
const REQUEST_ID_LENGTH = 16;
const CAPABILITY_LENGTH = 26;
const PRIVATE_LOCATOR_LENGTH = REQUEST_ID_LENGTH + CAPABILITY_LENGTH;

export type ClosedCapabilityStatus = Extract<SigningRequestStatus, 'submitted' | 'expired'>;

export interface ClosedCapability {
  network: StellarNetwork | null;
  status: ClosedCapabilityStatus | null;
}

export function isClosedCapabilityStatus(status: SigningRequestStatus): status is ClosedCapabilityStatus {
  return status === 'submitted' || status === 'expired';
}

export interface ParsedRequestLocator {
  id: string;
  capability: string;
}

interface RequestNavigationState {
  requestPreview?: SigningRequestSnapshot;
  focusSignerFollowup?: boolean;
  requestJustCreated?: boolean;
  requestReviewedByAddress?: string;
  requestActivityBound?: boolean;
  returnTo?: string;
  returnLabel?: string;
}

export class RequestApiError extends Error {
  readonly code: string;
  readonly network?: StellarNetwork;
  readonly requestStatus?: SigningRequestStatus;
  readonly details?: SigningRequestApiError['details'];

  constructor(
    message: string,
    code: string,
    network?: StellarNetwork,
    requestStatus?: SigningRequestStatus,
    details?: SigningRequestApiError['details'],
  ) {
    super(message);
    this.name = 'RequestApiError';
    this.code = code;
    this.network = network;
    this.requestStatus = requestStatus;
    this.details = details;
  }
}

export function parseRequestLocator(value: string): ParsedRequestLocator {
  const fragment = (value.includes('#') ? value.slice(value.lastIndexOf('#') + 1) : value).trim().toUpperCase();
  if (fragment.length === PRIVATE_LOCATOR_LENGTH) {
    return {
      id: fragment.slice(0, REQUEST_ID_LENGTH),
      capability: fragment.slice(REQUEST_ID_LENGTH),
    };
  }
  return { id: fragment, capability: '' };
}

export function requestLocatorString(id: string, capability: string): string {
  return capability ? `${id}${capability}` : id;
}

export function requestUrl(id: string, capability: string): string {
  const url = new URL(stellarHref('/s'));
  url.hash = requestLocatorString(id, capability);
  return url.toString();
}

export function displayRequestId(id: string): string {
  return id.length === 16 ? id.match(/.{1,4}/g)?.join('-') ?? id : id;
}

export function stellarExpertTransactionUrl(hash: string, network: StellarNetwork) {
  return `https://stellar.expert/explorer/${network === 'testnet' ? 'testnet' : 'public'}/tx/${encodeURIComponent(hash)}`;
}

export function requestHeaders(id: string, capability: string, selectedAddress: string, json = false): HeadersInit {
  return {
    'X-MultiSig-Request-Id': id,
    ...(capability ? { 'X-MultiSig-Capability': capability } : {}),
    ...privateSessionAddressHeaders(selectedAddress),
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  };
}

export async function apiJson<T>(response: Response): Promise<T> {
  const body = await response.json() as T | SigningRequestApiError;
  if (!response.ok) {
    const error = body as SigningRequestApiError;
    throw new RequestApiError(
      error.error || `MultiSigTools returned HTTP ${response.status}.`,
      error.code || 'request_failed',
      error.network,
      error.requestStatus,
      error.details,
    );
  }
  return body as T;
}

export function sameOriginReturnTarget(): { href: string; label: string } | null {
  if (!document.referrer) return null;
  try {
    const referrer = new URL(document.referrer);
    if (referrer.origin !== window.location.origin) return null;
    const inboxPath = referrer.pathname.endsWith('/inbox');
    const label = referrer.pathname.endsWith('/activity')
      ? 'Back to Activity'
      : inboxPath
        ? 'Back to Inbox'
        : 'Back';
    return { href: referrer.toString(), label };
  } catch {
    return null;
  }
}

export function requestNavigationState(requestId: string): {
  preview: SigningRequestSnapshot | null;
  returnTarget: { href: string; label: string } | null;
  justCreated: boolean;
  activityBound: boolean;
  reviewedByAddress: string;
  focusSignerFollowup: boolean;
} {
  const state = window.history.state as RequestNavigationState | null;
  if (!isCurrentWorkspaceNavigationState(state)) {
    return { preview: null, returnTarget: null, justCreated: false, activityBound: false, reviewedByAddress: '', focusSignerFollowup: false };
  }
  const preview = state?.requestPreview?.id === requestId ? state.requestPreview : null;
  const reviewedByAddress = typeof state?.requestReviewedByAddress === 'string' ? state.requestReviewedByAddress : '';
  const focusSignerFollowup = Boolean(preview && state?.focusSignerFollowup);
  if (!state?.returnTo) {
    return { preview, returnTarget: null, justCreated: Boolean(state?.requestJustCreated), activityBound: Boolean(state?.requestActivityBound), reviewedByAddress, focusSignerFollowup };
  }
  try {
    const target = new URL(state.returnTo);
    if (target.origin !== window.location.origin) {
      return { preview, returnTarget: null, justCreated: Boolean(state?.requestJustCreated), activityBound: Boolean(state?.requestActivityBound), reviewedByAddress, focusSignerFollowup };
    }
    return {
      preview,
      returnTarget: { href: target.toString(), label: state.returnLabel?.trim() || 'Back' },
      justCreated: Boolean(state?.requestJustCreated),
      activityBound: Boolean(state?.requestActivityBound),
      reviewedByAddress,
      focusSignerFollowup,
    };
  } catch {
    return { preview, returnTarget: null, justCreated: Boolean(state?.requestJustCreated), activityBound: Boolean(state?.requestActivityBound), reviewedByAddress, focusSignerFollowup };
  }
}
