import { blobAgentCredentialStore } from '../../server/blobAgentCredentialStore.js';
import { blobAuthStore } from '../../server/blobAuthStore.js';
import {
  runtimeClassicManagedChannelCreatorMonitorStore,
  runtimeClassicManagedChannelStore,
  runtimeReusableTemplateStore,
  withSigningRequestCreate,
} from '../../server/coordinationStores.js';
import { createAgentSigningRequest } from '../../server/agentRequestService.js';
import { projectClassicAgentTask } from '../../server/agentTaskProjection.js';
import { machineCallerFromRequest, verifiedSignerSessionFromRequest } from '../../server/callerAuthentication.js';
import { createIntegrationPaymentSigningRequest, createIntegrationSigningRequest } from '../../server/integrationRequestService.js';
import { ClassicPaymentPrepareError, type ClassicPaymentInstruction } from '@multisig-tools/stellar-core/classicPaymentPrepare.js';
import { prepareTemplateProposerPayment } from '../../server/templateProposerPayment.js';
import {
  signerCanAccessTransaction,
  signerHasSignedTransaction,
  capabilityHashForToken,
} from '../../server/requestAccess.js';
import { verifySorobanRequestOrigin, SorobanRequestOriginError } from '../../server/sorobanRequestOrigin.js';
import { createCapabilityToken } from '../../server/requestLocator.js';
import { createSigningRequest, SigningRequestServiceError } from '../../server/requestService.js';
import { loadAccount } from '@multisig-tools/stellar-core/horizon.js';
import { transactionHashHex } from '@multisig-tools/stellar-core/signatureMerge.js';
import { resolveReusableTemplateReference } from '../../server/reusableTemplateService.js';
import { assertDeploymentNetwork } from '../../server/deploymentNetworkPolicy.js';
import { noStoreJson } from '../../server/httpResponse.js';
import { assertCoordinationWritesEnabled } from '../../server/coordinationWriteFreeze.js';
import {
  bindRequestParticipantBestEffort,
  errorResponse,
  initialPrivateNote,
  privateCommitmentForCreate,
  privateNoteForCreate,
  readJsonBody,
  requestCreationQuota,
  serviceOptions,
  signingRequestStore,
  sorobanIntentStore,
} from './requestRouteContext.js';

export async function POST(request: Request): Promise<Response> {
  try {
    assertCoordinationWritesEnabled();
    const body = await readJsonBody(request);
    const xdr = typeof body.xdr === 'string' ? body.xdr : '';
    const machineCaller = await machineCallerFromRequest(blobAgentCredentialStore, request);
    const integrationCredential = machineCaller?.kind === 'service' ? machineCaller.credential : null;
    const agentCredential = machineCaller?.kind === 'agent' ? machineCaller.credential : null;
    if (machineCaller && body.templatePayment !== undefined) {
      throw new SigningRequestServiceError('Delegated Template payments require a verified Human wallet.', 403, 'template_human_identity_required');
    }
    if (machineCaller && body.template !== undefined) {
      throw new SigningRequestServiceError('Reusable Template linkage is available only to the Human proposal workflow in this version.', 400, 'template_linkage_unsupported');
    }
    if (integrationCredential) {
      if (body.sorobanIntentId !== undefined) {
        throw new SigningRequestServiceError('Soroban Intent Proposal linkage is available only through verified Human workflow handoff in this version.', 400, 'soroban_origin_unsupported');
      }
      if (body.network !== 'public' && body.network !== 'testnet') {
        throw new SigningRequestServiceError('Network must be public or testnet.', 400, 'invalid_network');
      }
      assertDeploymentNetwork(body.network);
      if (body.privateNote !== undefined && body.privateNote !== null && body.privateNote !== '') {
        throw new SigningRequestServiceError(
          'Integration Request creation uses Private Commitment for private context in this version.',
          400,
          'integration_private_note_unsupported',
        );
      }
      const idempotencyKey = request.headers.get('idempotency-key')?.trim() ?? '';
      if (!idempotencyKey) {
        throw new SigningRequestServiceError('Idempotency-Key header is required for Integration Request creation.', 400, 'idempotency_key_required');
      }
      if (body.payment !== undefined) {
        if (xdr.trim()) {
          throw new SigningRequestServiceError('Provide either semantic payment input or exact XDR, not both.', 400, 'conflicting_request_input');
        }
        if (!body.payment || typeof body.payment !== 'object' || Array.isArray(body.payment)) {
          throw new ClassicPaymentPrepareError('Payment instruction must be an object.', 400, 'invalid_payments');
        }
        if (body.privateCommitment !== undefined && body.privateCommitment !== null) {
          throw new SigningRequestServiceError(
            'Semantic Integration payment creation does not support Private Commitment in this version.',
            400,
            'integration_semantic_payment_private_commitment_unsupported',
          );
        }
        const beforeCreate = requestCreationQuota(request, body.network, `service:${integrationCredential.serviceId}`);
        const quotaRequestStore = withSigningRequestCreate(
          signingRequestStore,
          async (stored) => {
            await beforeCreate();
            return signingRequestStore.createRequest(stored);
          },
        );
        const result = await createIntegrationPaymentSigningRequest(
          quotaRequestStore,
          integrationCredential,
          {
            network: body.network,
            payment: body.payment as Omit<ClassicPaymentInstruction, 'network'>,
            idempotencyKey,
            externalReference: body.externalReference,
          },
          {
            ...serviceOptions,
            accountLoader: loadAccount,
            managedChannelStoreFactory: runtimeClassicManagedChannelStore,
            managedChannelCreatorMonitorStoreFactory: runtimeClassicManagedChannelCreatorMonitorStore,
          },
        );
        return noStoreJson({
          request: result.request,
          replayed: result.replayed,
          ...(result.externalReference ? { externalReference: result.externalReference } : {}),
          access: { shareable: false, activityBound: false },
          context: {},
        }, result.replayed ? 200 : 201);
      }
      if (!xdr.trim()) {
        throw new SigningRequestServiceError('Provide semantic payment input or transaction envelope XDR.', 400, 'invalid_request_input');
      }
      const privateCommitment = privateCommitmentForCreate(body, xdr);
      const beforeCreate = requestCreationQuota(request, body.network, `service:${integrationCredential.serviceId}`);
      const quotaRequestStore = withSigningRequestCreate(
        signingRequestStore,
        async (stored) => {
          await beforeCreate();
          return signingRequestStore.createRequest(stored);
        },
      );
      const result = await createIntegrationSigningRequest(
        quotaRequestStore,
        integrationCredential,
        {
          network: body.network,
          xdr,
          idempotencyKey,
          externalReference: body.externalReference,
          privateCommitment,
        },
        { ...serviceOptions, accountLoader: loadAccount },
      );
      return noStoreJson({
        request: result.request,
        replayed: result.replayed,
        ...(result.externalReference ? { externalReference: result.externalReference } : {}),
        access: { shareable: false, activityBound: false },
        context: {
          ...(privateCommitment ? { privateCommitment: { ...privateCommitment, createdAt: result.request.createdAt } } : {}),
        },
      }, result.replayed ? 200 : 201);
    }
    if (agentCredential) {
      if (body.sorobanIntentId !== undefined) {
        throw new SigningRequestServiceError('Soroban Intent Proposal linkage is available only through verified Human workflow handoff in this version.', 400, 'soroban_origin_unsupported');
      }
      if (body.network !== 'public' && body.network !== 'testnet') {
        throw new SigningRequestServiceError('Network must be public or testnet.', 400, 'invalid_network');
      }
      assertDeploymentNetwork(body.network);
      if (!xdr.trim()) {
        throw new SigningRequestServiceError('Transaction envelope XDR is required.', 400, 'invalid_xdr');
      }
      if (body.privateCommitment !== undefined && body.privateCommitment !== null) {
        throw new SigningRequestServiceError(
          'Agent Request creation does not support Private Commitment in this version.',
          400,
          'agent_private_commitment_unsupported',
        );
      }
      const idempotencyKey = request.headers.get('idempotency-key')?.trim() ?? '';
      if (!idempotencyKey) {
        throw new SigningRequestServiceError('Idempotency-Key header is required for Agent Request creation.', 400, 'idempotency_key_required');
      }
      const privateNoteText = privateNoteForCreate(body);
      const beforeCreate = requestCreationQuota(request, body.network, agentCredential.principal.address);
      const quotaAgentStore = {
        ...blobAgentCredentialStore,
        claimIdempotency: async (...args: Parameters<typeof blobAgentCredentialStore.claimIdempotency>) => {
          await beforeCreate();
          return blobAgentCredentialStore.claimIdempotency(...args);
        },
      };
      const result = await createAgentSigningRequest(
        quotaAgentStore,
        signingRequestStore,
        agentCredential,
        {
          network: body.network,
          xdr,
          idempotencyKey,
          externalReference: body.externalReference,
          privateNote: privateNoteText,
        },
        { ...serviceOptions, accountLoader: loadAccount },
      );
      return noStoreJson({
        request: result.request,
        replayed: result.replayed,
        ...(result.externalReference ? { externalReference: result.externalReference } : {}),
        access: { shareable: false, activityBound: true },
        context: {
          ...(privateNoteText ? { privateNote: initialPrivateNote(privateNoteText, result.request.createdAt) } : {}),
        },
        task: projectClassicAgentTask({
          request: result.request,
          credentialAccess: agentCredential.access,
          hasSigned: signerHasSignedTransaction(agentCredential.principal.address, result.request.mergedXdr, result.request.network),
        }),
      }, result.replayed ? 200 : 201);
    }
    if (body.templatePayment !== undefined) {
      if (xdr.trim() || body.template !== undefined || body.payment !== undefined
        || body.privateNote !== undefined || body.privateCommitment !== undefined
        || body.sorobanIntentId !== undefined) {
        throw new SigningRequestServiceError(
          'Delegated Template payments accept only a Template reference, amount and memo.',
          400, 'template_payment_conflicting_input',
        );
      }
      const network = body.network;
      if (network !== 'public' && network !== 'testnet') {
        throw new SigningRequestServiceError('Network must be public or testnet.', 400, 'invalid_network');
      }
      assertDeploymentNetwork(network);
      const session = await verifiedSignerSessionFromRequest(blobAuthStore, request, network);
      if (!session) {
        throw new SigningRequestServiceError('Confirm your proposer wallet first.', 401, 'template_proposer_identity_required');
      }
      const prepared = await prepareTemplateProposerPayment(
        runtimeReusableTemplateStore(), session.address, network, body.templatePayment,
      );
      const beforeCreate = requestCreationQuota(request, network, `proposer:${session.address}`);
      const store = withSigningRequestCreate(signingRequestStore, async (stored) => {
        await beforeCreate();
        return signingRequestStore.createRequest({
          ...stored,
          proposerAddress: session.address,
          templateRef: prepared.templateRef,
        });
      });
      const result = await createSigningRequest(store, { network, xdr: prepared.prepared.xdr }, serviceOptions);
      return noStoreJson({
        request: { ...result, proposerAddress: session.address, template: prepared.templateRef },
        access: { shareable: false, activityBound: true },
        context: {},
      }, 201);
    }
    const privateCommitment = privateCommitmentForCreate(body, xdr);
    const privateNoteText = privateNoteForCreate(body);
    if (privateCommitment && privateNoteText) {
      throw new SigningRequestServiceError(
        'Private note and Private Commitment are mutually exclusive request context modes.',
        400,
        'conflicting_private_context',
      );
    }
    const requestNetwork = body.network === 'public' || body.network === 'testnet' ? body.network : null;
    if (!requestNetwork) {
      throw new SigningRequestServiceError('Network must be public or testnet.', 400, 'invalid_network');
    }
    assertDeploymentNetwork(requestNetwork);
    const creatorSession = await verifiedSignerSessionFromRequest(blobAuthStore, request, requestNetwork);
    if (!creatorSession) {
      throw new SigningRequestServiceError(
        'Unlock a signer wallet before starting a durable proposal.',
        401,
        'request_creator_identity_required',
      );
    }
    const templateRef = body.template !== undefined
      ? await resolveReusableTemplateReference(
          runtimeReusableTemplateStore(),
          creatorSession.address,
          requestNetwork,
          body.template,
        )
      : undefined;
    const accountCache = new Map<string, ReturnType<typeof loadAccount>>();
    const accountLoader: typeof loadAccount = (accountId, network) => {
      const key = `${network}:${accountId}`;
      const cached = accountCache.get(key);
      if (cached) return cached;
      const pending = loadAccount(accountId, network);
      accountCache.set(key, pending);
      return pending;
    };
    const creatorCanAccess = await signerCanAccessTransaction(
      creatorSession.address,
      xdr,
      requestNetwork,
      accountLoader,
    );
    if (!creatorCanAccess) {
      throw new SigningRequestServiceError(
        'The confirmed wallet is not a current signer for this transaction.',
        403,
        'request_creator_not_signer',
      );
    }
    if (body.sorobanIntentId !== undefined && typeof body.sorobanIntentId !== 'string') {
      throw new SorobanRequestOriginError('Invalid Soroban Intent id.', 400, 'invalid_soroban_intent_id');
    }
    const sorobanIntentId = typeof body.sorobanIntentId === 'string' ? body.sorobanIntentId.trim().toUpperCase() : '';
    const sorobanOrigin = body.sorobanIntentId !== undefined
      ? await verifySorobanRequestOrigin(sorobanIntentStore, {
          intentId: sorobanIntentId,
          network: requestNetwork,
          transactionHash: transactionHashHex(xdr, requestNetwork),
        })
      : undefined;
    const capability = createCapabilityToken();
    const beforeCreate = requestCreationQuota(request, requestNetwork, creatorSession.address);
    const requestStore = withSigningRequestCreate(
      signingRequestStore,
      async (stored) => {
        await beforeCreate();
        return signingRequestStore.createRequest({
          ...stored,
          creatorAddress: creatorSession.address,
          ...(templateRef ? { templateRef } : {}),
          ...(privateNoteText ? { initialPrivateNote: initialPrivateNote(privateNoteText, stored.createdAt) } : {}),
          ...(privateCommitment ? { privateCommitment: { ...privateCommitment, createdAt: stored.createdAt } } : {}),
        });
      },
    );
    const result = await createSigningRequest(
      requestStore,
      { network: body.network, xdr },
      {
        ...serviceOptions,
        accountLoader,
        capabilityHash: capabilityHashForToken(capability),
        ...(sorobanOrigin ? { sorobanOrigin, executionPolicy: { mode: 'multisigtools' as const } } : {}),
      },
    );
    const activityBound = creatorSession
      ? await bindRequestParticipantBestEffort(result.id, creatorSession.address)
      : false;
    return noStoreJson({
      request: result,
      capability,
      access: { shareable: true, activityBound },
      context: {
        ...(privateNoteText ? { privateNote: initialPrivateNote(privateNoteText, result.createdAt) } : {}),
        ...(privateCommitment ? { privateCommitment } : {}),
      },
    }, 201);
  } catch (cause) {
    return errorResponse(cause);
  }
}

