import { getSignerActivityItemForRequest, getTreasuryActivityItemForRequest } from '../../server/requestActivity.js';
import { latestPrivateNoteForRequest } from '../../server/requestPrivateNote.js';
import { canViewTreasuryActivity } from '../../server/treasuryActivityAccess.js';
import {
  getSigningRequestForStoredRequest,
  loadSigningRequestReadFacts,
  SigningRequestServiceError,
} from '../../server/requestService.js';
import { isValidStellarAccountId, loadAccount } from '@multisig-tools/stellar-core/horizon.js';
import { loadTransactionSourceAnalyses } from '@multisig-tools/stellar-core/transactionReviewAnalysis.js';
import { inspectTransactionXdr } from '@multisig-tools/stellar-core/transactionXdr.js';
import { noStoreJson } from '../../server/httpResponse.js';
import {
  agentRequestTask,
  authorizeRequest,
  capabilityClosedResponse,
  errorResponse,
  markAssignedSignerViewedBestEffort,
  requestCoordination,
  serviceOptions,
  signingRequestStore,
  viewerDeclined,
} from './requestRouteContext.js';

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const historyRequested = url.searchParams.get('view') === 'history';
    const historyAccountId = url.searchParams.get('account')?.trim() ?? '';
    if (historyAccountId && !isValidStellarAccountId(historyAccountId)) {
      throw new SigningRequestServiceError('Enter a valid Stellar account.', 400, 'invalid_account');
    }
    const accountCache = new Map<string, ReturnType<typeof loadAccount>>();
    const accountLoader: typeof loadAccount = (accountId, network) => {
      const key = `${network}:${accountId}`;
      const cached = accountCache.get(key);
      if (cached) return cached;
      const pending = loadAccount(accountId, network);
      accountCache.set(key, pending);
      return pending;
    };
    const access = await authorizeRequest(request, {
      purpose: historyRequested ? 'history' : 'active',
      ...(historyRequested ? { accountLoader } : {}),
    });
    if (access.mode === 'capability' && access.capabilityClosed) {
      return capabilityClosedResponse(access.network, access.capabilityClosed);
    }

    if (historyRequested && (!access.actorAddress || !['session', 'proposer', 'contribution', 'agent'].includes(access.mode))) {
      throw new SigningRequestServiceError(
        'Unlock an authorized signer wallet to view retained transaction history.',
        403,
        'history_access_denied',
      );
    }
    if (historyRequested && historyAccountId && access.mode === 'contribution') {
      throw new SigningRequestServiceError(
        'Confirm the signer wallet before opening Treasury-wide history.',
        403,
        'treasury_access_denied',
      );
    }

    let activityBound = access.activityBound;

    const readFactsPromise = historyRequested
      ? loadSigningRequestReadFacts(signingRequestStore, access.stored)
      : null;
    const privateNoteRevisionsPromise = historyRequested
      ? signingRequestStore.listPrivateNoteRevisions?.(access.id) ?? Promise.resolve([])
      : null;
    const snapshotPromise = historyRequested
      ? readFactsPromise!.then((readFacts) => getSigningRequestForStoredRequest(
          signingRequestStore,
          access.stored,
          { ...serviceOptions, accountLoader },
          readFacts,
        ))
      : getSigningRequestForStoredRequest(signingRequestStore, access.stored, serviceOptions);
    const privateNotePromise = historyRequested
      ? privateNoteRevisionsPromise!.then((revisions) => latestPrivateNoteForRequest(
          signingRequestStore,
          access.stored,
          revisions,
        ))
      : latestPrivateNoteForRequest(signingRequestStore, access.stored);
    const sourceAnalysesPromise = historyRequested
      ? loadTransactionSourceAnalyses(
          inspectTransactionXdr(access.stored.baseXdr, access.stored.network),
          access.stored.network,
          accountLoader,
        )
      : null;

    const snapshot = await snapshotPromise;
    if (access.mode === 'capability' && (snapshot.status === 'submitted' || snapshot.status === 'expired')) {
      return capabilityClosedResponse(snapshot.network, snapshot.status);
    }
    if (!historyRequested && snapshot.status === 'awaiting_signatures') {
      await markAssignedSignerViewedBestEffort(access);
    }

    let declined = false;
    let history;
    if (historyRequested) {
      const [readFacts, privateNoteRevisions] = await Promise.all([
        readFactsPromise!,
        privateNoteRevisionsPromise!,
      ]);
      const historyFacts = snapshot.submission && !readFacts.submission
        ? {
            ...readFacts,
            submission: {
              version: 1 as const,
              transactionHash: snapshot.submission.transactionHash,
              ledger: snapshot.submission.ledger,
              submittedAt: snapshot.submission.submittedAt,
            },
          }
        : readFacts;
      const activityPromise = (async () => {
        if (historyAccountId) {
          const account = await accountLoader(historyAccountId, snapshot.network);
          if (!canViewTreasuryActivity(account, access.actorAddress!)) {
            throw new SigningRequestServiceError(
              'This wallet is not a current signer for this treasury.',
              403,
              'treasury_access_denied',
            );
          }
          const knownSignerAddresses = account.signers
            .filter((signer) => signer.weight > 0)
            .map((signer) => signer.key);
          return getTreasuryActivityItemForRequest(
            signingRequestStore,
            access.actorAddress!,
            access.stored,
            historyAccountId,
            { network: snapshot.network, knownSignerAddresses },
            historyFacts,
            privateNoteRevisions,
          );
        }
        return getSignerActivityItemForRequest(
          signingRequestStore,
          access.actorAddress!,
          access.stored,
          { network: snapshot.network },
          historyFacts,
          privateNoteRevisions,
        );
      })();
      const [activity, sourceAnalyses] = await Promise.all([activityPromise, sourceAnalysesPromise!]);
      if (!activity) {
        throw new SigningRequestServiceError(
          'This wallet has no retained history access for this proposal.',
          403,
          'history_access_denied',
        );
      }
      if (!historyAccountId) activityBound = true;
      declined = activity.events.some((item) =>
        item.type === 'approval_declined' && item.actorAddress === access.actorAddress,
      );
      history = { activity, sourceAnalyses };
    } else {
      declined = await viewerDeclined(access.id, access.actorAddress);
    }
    let privateNote = await privateNotePromise;
    if ((access.mode === 'agent' && !activityBound) || access.mode === 'service') privateNote = undefined;
    const coordination = await requestCoordination(access.id);
    return noStoreJson({
      request: snapshot,
      access: {
        shareable: access.capabilityMatched,
        activityBound,
        ...(declined ? { viewerDecision: 'declined' as const } : {}),
        ...(access.contributionGrantExpiresAt ? { contributionGrantExpiresAt: access.contributionGrantExpiresAt } : {}),
      },
      context: {
        ...(privateNote ? { privateNote } : {}),
        ...(access.privateCommitment ? { privateCommitment: access.privateCommitment } : {}),
      },
      ...(history ? { history } : {}),
      coordination,
      ...(access.mode === 'agent' ? { task: agentRequestTask(access, snapshot, declined) } : {}),
    });
  } catch (cause) {
    return errorResponse(cause);
  }
}

