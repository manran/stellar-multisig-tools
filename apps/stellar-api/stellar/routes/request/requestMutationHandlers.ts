import { blobAuthStore } from '../../server/blobAuthStore.js';
import { runtimeReusableTemplateStore } from '../../server/coordinationStores.js';
import { authConfigForRequest } from '../../server/authConfig.js';
import { agentActorForCredential } from '../../server/agentCredentialService.js';
import { contributionGrantCookie, issueContributionGrant } from '../../server/contributionGrant.js';
import { signerCanAccessTransaction } from '../../server/requestAccess.js';
import {
  contributeSigningRequest,
  getSigningRequest,
  SigningRequestServiceError,
  submitSigningRequest,
} from '../../server/requestService.js';
import type { AssignSigningRequestResponse, RemindSigningRequestResponse } from '@multisig-tools/stellar-core/requestTypes.js';
import {
  assignSigningRequest,
  requireSigningRequestReminder,
  RequestAssignmentServiceError,
} from '../../server/requestAssignmentService.js';
import { queueSignatureReminderEmail, queueSignatureRequestedEmail } from '../../server/humanNotificationService.js';
import { authorizeTemplateProposer } from '../../server/reusableTemplateService.js';
import { noStoreJson } from '../../server/httpResponse.js';
import { assertCoordinationWritesEnabled } from '../../server/coordinationWriteFreeze.js';
import {
  agentRequestTask,
  authorizeRequest,
  autoSubmitManagedIntegrationRequest,
  bindRequestParticipant,
  bindRequestParticipantBestEffort,
  capabilityClosedResponse,
  errorResponse,
  readJsonBody,
  recordDecline,
  releaseManagedClassicLeaseBestEffort,
  requestCoordination,
  requireAgentPermission,
  serviceOptions,
  signingRequestStore,
} from './requestRouteContext.js';

export async function PATCH(request: Request): Promise<Response> {
  try {
    assertCoordinationWritesEnabled();
    const access = await authorizeRequest(request);
    const body = await readJsonBody(request);
    if (access.mode === 'service') {
      throw new SigningRequestServiceError(
        'Integration credentials can inspect their own Request but cannot contribute signer decisions or Stellar authorization.',
        403,
        'integration_request_write_denied',
      );
    }
    const isSignatureContribution = typeof body.signedXdr === 'string'
      && body.signedXdr.trim().length > 0
      && body.retainActivity !== true
      && body.decision !== 'decline'
      && typeof body.privateNote !== 'string';
    if (access.mode === 'contribution' && !access.capabilityMatched && !isSignatureContribution) {
      throw new SigningRequestServiceError(
        'This short-lived signing continuation can add another valid signature, but changing proposal metadata still requires the private link or a confirmed signer session.',
        403,
        'request_write_denied',
      );
    }
    if (access.mode === 'capability') {
      if (access.capabilityClosed) return capabilityClosedResponse(access.network, access.capabilityClosed);
      const current = await getSigningRequest(signingRequestStore, access.id, serviceOptions);
      if (current.status === 'submitted' || current.status === 'expired') {
        return capabilityClosedResponse(current.network, current.status);
      }
    }

    if (access.mode === 'agent') {
      requireAgentPermission(access, body.decision === 'decline' ? 'write' : 'sign');
    }
    if (access.mode === 'proposer') {
      if (body.assignSigner === undefined && body.remindSigner === undefined) {
        throw new SigningRequestServiceError('A proposer may coordinate, but cannot sign or change transaction state.', 403, 'proposer_signature_denied');
      }
      await authorizeTemplateProposer(
        runtimeReusableTemplateStore(), access.actorAddress!, access.network, access.stored.templateRef,
      );
    }
    if (body.remindSigner !== undefined) {
      if (!access.actorAddress || !['session', 'capability', 'proposer'].includes(access.mode)) {
        throw new RequestAssignmentServiceError(
          'Confirm the signer wallet that sent the original request before sending a reminder.',
          401,
          'request_reminder_identity_required',
        );
      }
      const assignment = await requireSigningRequestReminder(
        signingRequestStore,
        access.id,
        access.actorAddress,
        body.remindSigner,
        {
          snapshotLoader: (store, requestId) => getSigningRequest(store, requestId, serviceOptions),
          allowProposer: access.mode === 'proposer',
        },
      );
      let notification: RemindSigningRequestResponse['notification'];
      try {
        const queued = await queueSignatureReminderEmail({
          requestId: access.id,
          remindedByAddress: access.actorAddress,
          signerAddress: assignment.signerAddress,
        });
        notification = { channel: 'email', status: queued.status };
      } catch (cause) {
        notification = { channel: 'email', status: 'enqueue_failed' };
        console.error('Signature reminder notification enqueue failed', {
          requestId: access.id,
          signerAddress: assignment.signerAddress,
          cause,
        });
      }
      const snapshot = await getSigningRequest(signingRequestStore, access.id, serviceOptions);
      return noStoreJson({
        request: snapshot,
        coordination: await requestCoordination(access.id),
        notification,
      } satisfies RemindSigningRequestResponse);
    }
    if (body.assignSigner !== undefined) {
      if (!access.actorAddress || !['session', 'capability', 'proposer'].includes(access.mode)) {
        throw new RequestAssignmentServiceError(
          'Confirm a current signer wallet before asking someone to sign.',
          401,
          'request_assignment_identity_required',
        );
      }
      const assigned = await assignSigningRequest(
        signingRequestStore,
        access.id,
        access.actorAddress,
        body.assignSigner,
        {
          snapshotLoader: (store, requestId) => getSigningRequest(store, requestId, serviceOptions),
          allowProposer: access.mode === 'proposer',
        },
      );
      let notification: AssignSigningRequestResponse['notification'];
      try {
        const queued = await queueSignatureRequestedEmail({
          requestId: access.id,
          assignedByAddress: assigned.assignment.assignedByAddress,
          signerAddress: assigned.assignment.signerAddress,
          assignedAt: assigned.assignment.assignedAt,
        });
        notification = {
          channel: 'email',
          status: queued.status === 'duplicate' ? 'already_queued' : queued.status,
        };
      } catch (cause) {
        // Assignment is the canonical Human coordination fact. Notification
        // enqueue is idempotent, so a repeated Ask can repair a transient
        // enqueue failure without creating another email.
        notification = { channel: 'email', status: 'enqueue_failed' };
        console.error('Signature-request notification enqueue failed', {
          requestId: access.id,
          signerAddress: assigned.assignment.signerAddress,
          cause,
        });
      }
      const snapshot = await getSigningRequest(signingRequestStore, access.id, serviceOptions);
      return noStoreJson({
        request: snapshot,
        assignment: assigned.assignment,
        created: assigned.created,
        coordination: await requestCoordination(access.id),
        notification,
      } satisfies AssignSigningRequestResponse);
    }

    if (body.retainActivity === true) {
      if (!access.actorAddress || !['session', 'capability'].includes(access.mode)) {
        throw new SigningRequestServiceError(
          'Confirm a current signer wallet before saving this proposal to Activity.',
          403,
          'history_access_denied',
        );
      }
      const allowed = await signerCanAccessTransaction(
        access.actorAddress,
        access.stored.baseXdr,
        access.stored.network,
      );
      if (!allowed) {
        throw new SigningRequestServiceError(
          'Only a current signer can save this active proposal to retained Activity.',
          403,
          'history_access_denied',
        );
      }
      const snapshot = await getSigningRequest(signingRequestStore, access.id, serviceOptions);
      if (snapshot.status === 'submitted' || snapshot.status === 'expired') {
        throw new SigningRequestServiceError(
          'This proposal is already closed. Retained Activity access must be established while it is active.',
          409,
          'history_access_denied',
        );
      }
      await bindRequestParticipant(access.id, access.actorAddress);
      return noStoreJson({
        request: snapshot,
        access: { shareable: access.capabilityMatched, activityBound: true },
      });
    }
    if (typeof body.privateNote === 'string') {
      throw new SigningRequestServiceError(
        'Private proposal context is frozen once signing begins. Create a replacement proposal to change it.',
        409,
        'private_note_immutable',
      );
    }
    if (body.decision === 'decline') {
      if (!access.actorAddress) {
        throw new SigningRequestServiceError('Unlock a signer wallet before declining this proposal.', 401, 'decline_identity_required');
      }
      await recordDecline(access.id, access.actorAddress);
      const snapshot = await getSigningRequest(signingRequestStore, access.id, serviceOptions);
      return noStoreJson({
        request: snapshot,
        decision: 'declined' as const,
        ...(access.mode === 'agent' ? { task: agentRequestTask(access, snapshot, true) } : {}),
      });
    }

    const signedXdr = typeof body.signedXdr === 'string' ? body.signedXdr : '';
    const result = await contributeSigningRequest(
      signingRequestStore,
      access.id,
      signedXdr,
      access.mode === 'agent' && access.agentCredential
        ? {
            ...serviceOptions,
            expectedSignerAddress: access.agentCredential.principal.address,
            contributionActor: agentActorForCredential(access.agentCredential),
          }
        : serviceOptions,
    );
    for (const signerAddress of result.acceptedSignerAddresses) {
      await bindRequestParticipantBestEffort(access.id, signerAddress);
    }
    const responseRequest = await autoSubmitManagedIntegrationRequest(access, result.request);

    if (
      access.mode !== 'agent'
      && result.addedSignatureCount === 1
      && result.contributionDigest
      && result.acceptedSignerAddresses.length === 1
      && responseRequest.status !== 'submitted'
    ) {
      try {
        const signerAddress = result.acceptedSignerAddresses[0];
        const issued = await issueContributionGrant(blobAuthStore, {
          address: signerAddress,
          network: result.request.network,
          requestId: result.request.id,
          contributionDigest: result.contributionDigest,
        }, authConfigForRequest(request));
        return noStoreJson(
          {
            request: responseRequest,
            addedSignatureCount: result.addedSignatureCount,
            duplicateSignatureCount: result.duplicateSignatureCount,
            access: { contributionGrantExpiresAt: issued.grant.expiresAt },
          },
          200,
          { 'Set-Cookie': contributionGrantCookie(issued.token) },
        );
      } catch (cause) {
        // The contribution is already a durable canonical fact. A convenience
        // continuation grant must never turn a successful signature into a 5xx.
        console.error('Contribution grant issuance failed', { requestId: access.id, cause });
      }
    }

    return noStoreJson({
      request: responseRequest,
      addedSignatureCount: result.addedSignatureCount,
      duplicateSignatureCount: result.duplicateSignatureCount,
      ...(access.contributionGrantExpiresAt
        ? { access: { contributionGrantExpiresAt: access.contributionGrantExpiresAt } }
        : {}),
      ...(access.mode === 'agent' ? { task: agentRequestTask(access, responseRequest) } : {}),
    });
  } catch (cause) {
    return errorResponse(cause);
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    assertCoordinationWritesEnabled();
    const access = await authorizeRequest(request);
    if (access.stored.executionPolicy?.mode === 'external') {
      throw new SigningRequestServiceError(
        'This Request is externally executed. MultiSigTools coordinates signer authorization but does not broadcast the final transaction.',
        409,
        'external_executor_required',
      );
    }
    if (access.mode === 'service' && access.stored.executionPolicy?.mode !== 'multisigtools') {
      throw new SigningRequestServiceError(
        'Integration credentials cannot submit externally executed Classic Requests.',
        403,
        'integration_submit_denied',
      );
    }
    if (access.mode === 'proposer') {
      throw new SigningRequestServiceError('A Template proposer cannot submit transactions through MultiSigTools.', 403, 'proposer_submit_denied');
    }
    if (access.mode === 'agent') {
      throw new SigningRequestServiceError(
        'Agent credentials cannot submit transactions to Stellar. Sign access contributes authorization; final network submission remains a separate action.',
        403,
        'agent_submit_denied',
      );
    }
    // A contribution grant is issued only after this server accepts an exact
    // Stellar signature for this Request. Final submission broadcasts the
    // already-authorized merged XDR; it does not mutate proposal intent.
    if (access.mode === 'capability' && access.capabilityClosed) {
      return capabilityClosedResponse(access.network, access.capabilityClosed);
    }
    if (access.mode === 'capability') {
      const current = await getSigningRequest(signingRequestStore, access.id, serviceOptions);
      if (current.status === 'submitted' || current.status === 'expired') {
        return capabilityClosedResponse(current.network, current.status);
      }
    }
    const submitBody = request.headers.get('content-type')?.toLowerCase().includes('application/json')
      ? await readJsonBody(request)
      : {};
    const snapshot = await submitSigningRequest(signingRequestStore, access.id, {
      ...serviceOptions,
      acceptedEffectsDigest: typeof submitBody.acceptedEffectsDigest === 'string'
        ? submitBody.acceptedEffectsDigest
        : undefined,
      submittedByAddress: access.actorAddress,
    });
    if (access.mode === 'session' && access.actorAddress && !access.activityBound) {
      await bindRequestParticipantBestEffort(snapshot.id, access.actorAddress);
    }
    if (snapshot.status === 'submitted' && access.stored.integration) {
      await releaseManagedClassicLeaseBestEffort(snapshot.id);
    }
    return noStoreJson({ request: snapshot });
  } catch (cause) {
    return errorResponse(cause);
  }
}
