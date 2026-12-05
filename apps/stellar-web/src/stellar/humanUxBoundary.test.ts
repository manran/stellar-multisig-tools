import { readStellarStylesheet } from './readStylesheet.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

function source(relativePath: string) {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf8');
}

test('workspace navigation prioritizes user work and keeps tools accessible', () => {
  const shell = source('../StellarWorkspaceShell.tsx');
  const css = readStellarStylesheet(import.meta.url);
  assert.doesNotMatch(shell, /WorkspaceModeOnboarding|getWorkspaceMode|resolveWorkspaceMode/);
  assert.match(shell, />Overview</);
  assert.match(shell, />Inbox</);
  assert.match(shell, /New<span/);
  assert.match(shell, />Activity</);
  assert.match(shell, /mst-rail-tools/);
  assert.match(shell, />Treasuries</);
  assert.match(shell, />Contacts</);
  assert.match(shell, /aria-label="Main"/);
  assert.match(shell, /aria-label="Tools"/);
  assert.match(shell, /aria-expanded={mobileMoreOpen}/);
  assert.match(shell, /pointerdown/);
  assert.match(shell, /event.key === 'Escape'/);
  assert.match(shell, /openPrivateWorkspace/);
  assert.match(css, /grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(css, /\.mst-rail-desktop,\s*\.mst-rail-tools,\s*\.mst-rail-note\s*\{\s*display:\s*none;\s*\}/);
  assert.match(css, /\.mst-rail-tools \{[\s\S]*display: flex/);
  assert.doesNotMatch(shell, /Sign mode|Manage mode/);
});

test('primary wallet menu does not expose workspace philosophy or unlock duration controls', () => {
  const account = source('../StellarAccountControl.tsx');
  assert.doesNotMatch(account, /I'm here to/);
  assert.doesNotMatch(account, /Default unlock duration/);
  assert.doesNotMatch(account, /Private data/);
  assert.doesNotMatch(account, />Manage</);
  assert.match(account, /Sign in to workspace/);
  assert.match(account, /onClick=\{\(\) => void signIn\(\)\}/);
  assert.match(account, /Lock private workspace/);
});

test('new transaction entry keeps primary actions separate from low-frequency Stellar actions', () => {
  const app = source('../NewTransactionApp.tsx');
  const contractComposer = source('../ContractCallComposer.tsx');
  assert.match(app, /New proposal/);
  assert.match(app, /Send a payment/);
  assert.match(app, /Import a prepared transaction/);
  assert.match(app, /More transaction types/);
  assert.match(app, /Set up multisig/);
  assert.match(app, /stellarHref\('\/account\/signing'\)/);
  assert.match(app, /Call a contract/);
  assert.match(app, /stellarHrefWithSearch\('\/new\/contract'/);
  assert.match(contractComposer, /inspectContractOperation\(contractId, network\)/);
  assert.match(contractComposer, /fetch\('\/api\/intent'/);
  assert.doesNotMatch(contractComposer, /contractArgumentsToScVals/);
  assert.match(contractComposer, /source-free Soroban Intent/);
  assert.match(contractComposer, /Transaction construction happens only after the required Soroban authorization is complete/);
  assert.ok(app.indexOf('Import a prepared transaction') < app.indexOf('More transaction types'));
  assert.match(app, /stellarHref\('\/new\/import'\)/);
  assert.doesNotMatch(app, /stellarHrefWithSearch\('\/new\/import'/);
  assert.doesNotMatch(app, /resolveImportedTransactionNetwork/);
  assert.match(app, /inspectTransactionXdr\(value, network\)/);
  assert.match(app, /selected deployment network is authoritative/);
  assert.match(app, /This is not a valid Stellar transaction XDR/);
  assert.match(app, /aria-invalid={Boolean\(xdrError\)}/);
  assert.doesNotMatch(app, /title="Import XDR"/);
  assert.doesNotMatch(app, /Change account control|treasurySigningHref/);
  assert.doesNotMatch(app, /Sign mode|Manage mode/);
});

test('transaction lifetime uses one shared button-group primitive across Human composers', () => {
  const ui = source('../MultiSigUi.tsx');
  const payment = source('../PaymentComposer.tsx');
  const transfer = source('../TransferComposer.tsx');
  const claimable = source('../ClaimablePaymentComposer.tsx');
  const contractCall = source('../ContractCallComposer.tsx');

  assert.match(ui, /export function TransactionLifetimePicker/);
  for (const composer of [payment, transfer, claimable]) {
    assert.match(composer, /TransactionLifetimePicker/);
  }
  assert.doesNotMatch(contractCall, /TransactionLifetimePicker/);
  assert.match(contractCall, /No transaction source, sequence, fee, lifetime or envelope signature is chosen/);
});

test('connected home switches to an actionable Dashboard without a first-use choice modal', () => {
  const home = source('../StellarHomeApp.tsx');
  const main = source('../main.tsx');
  const dashboard = source('../StellarDashboardApp.tsx') + '\n' + source('./useWalletScopedInbox.ts');
  assert.match(home, /if \(sessionAddress\) return <StellarDashboardApp \/>/);
  assert.match(home, /fixedClientStellarDeploymentNetwork\(\) === 'testnet' \? <StellarTestnetLandingApp \/> : <StellarLandingApp \/>/);
  assert.match(main, /case 'home': Component = StellarHomeApp/);
  assert.match(dashboard, /requests\?: InboxRequestSnapshot\[\]/);
  assert.match(dashboard, /inboxViewerActionNeedsAction/);
  assert.match(dashboard, /slice\(0, 3\)/);
  assert.match(dashboard, /navigateWorkspace\('\/request'/);
  assert.match(dashboard, /action\.cta/);
  assert.match(dashboard, /You're all caught up\./);
  assert.match(dashboard, /actionCounts\.waiting > 0/);
  assert.match(dashboard, /View waiting/);
  assert.ok(dashboard.indexOf('New proposal') < dashboard.indexOf('Treasuries'));
  assert.doesNotMatch(dashboard, /meta=\{sessionAddress/);
});

test('Inbox and Dashboard surface source-free Soroban Intents in the same work queue', () => {
  const inbox = source('../InboxApp.tsx');
  const dashboard = source('../StellarDashboardApp.tsx') + '\n' + source('./useWalletScopedInbox.ts');
  const intent = source('../SorobanIntentApp.tsx');
  const routes = source('../workspaceRoutes.ts');

  assert.match(inbox, /intents: InboxSorobanIntentSnapshot\[\]/);
  assert.match(inbox, /openIntentDetails/);
  assert.match(inbox, /navigateWorkspace\('\/a'/);
  assert.match(inbox, /Contract authorization/);
  assert.doesNotMatch(inbox, /text-violet|bg-violet/);
  assert.doesNotMatch(inbox, /transactionSourceAccount|openPreparationDetails/);
  assert.match(dashboard, /intentAttention/);
  assert.match(dashboard, /intentViewerActionPresentation/);
  assert.match(intent, /sorobanAuthorizationStatusPresentation/);
  assert.match(intent, /Choose how the final transaction should be executed/);
  assert.match(intent, /Handle outside MultiSigTools/);
  assert.match(intent, /MultiSigTools coordinates/);
  assert.match(intent, /setEvidence\(body\.evidence \?\? \[\]\)/);
  assert.match(intent, /Check Stellar result/);
  assert.match(intent, /action: 'reconcile_execution'/);
  assert.match(intent, /Transaction confirmed/);
  assert.match(intent, /Execution failed on Stellar/);
  assert.match(intent, /confirmedExecution \? 'done'/);
  assert.match(routes, /path: '\/a', kind: 'authorization'/);
});

test('Personal Activity opts into unified Work history without changing Treasury Activity', () => {
  const activity = source('../ActivityApp.tsx');
  const activityApi = source('../../../stellar-api/stellar/routes/activity.ts');
  assert.match(activity, /else url\.searchParams\.set\('view', 'work'\)/);
  assert.match(activity, /SorobanIntentActivityCard/);
  assert.match(activity, /item\.kind === 'request'/);
  assert.match(activityApi, /view === 'work'/);
  assert.match(activityApi, /listWorkActivityPage/);
  assert.match(activityApi, /work_activity_scope_denied/);
});

test('Activity shows Human coordination progress without turning email delivery into transaction evidence', () => {
  const activity = source('../ActivityApp.tsx');
  const receipt = source('../TransactionReceiptApp.tsx');
  const portableEvidence = source('./portableEvidence.ts');

  assert.match(activity, /item\.coordinationEvents \?\? \[\]/);
  assert.match(activity, /asked .* to sign/);
  assert.match(activity, /proposal_viewed/);
  assert.match(activity, /viewed the proposal/);
  assert.match(activity, /notification_delivered/);
  assert.match(activity, /\$\{channel\} delivered to \$\{subject\}/);
  assert.match(activity, /signature_reminder/);
  assert.match(activity, /notification_bounced/);
  assert.doesNotMatch(receipt, /coordinationEvents|proposal_viewed/);
  assert.doesNotMatch(portableEvidence, /coordinationEvents|proposal_viewed/);
});

test('assigned signer view progress requires verified Human session and stays outside Activity retention', () => {
  const guidance = source('../SigningGuidance.tsx');
  const requestApi = ['request.ts', 'request/requestRouteContext.ts', 'request/requestGetHandler.ts', 'request/requestPostHandler.ts', 'request/requestMutationHandlers.ts'].map((f) => source('../../../stellar-api/stellar/routes/' + f)).join('\n');

  assert.match(guidance, /assignment\?\.viewedAt/);
  assert.match(guidance, />\s*Viewed\s*</);
  assert.match(requestApi, /access\.mode !== 'session'/);
  assert.match(requestApi, /markRequestAssignmentViewed/);
  assert.match(requestApi, /snapshot\.status === 'awaiting_signatures'/);
  assert.doesNotMatch(requestApi, /markAssignedSignerViewedBestEffort[\s\S]{0,400}putRequestParticipant/);
});

test('Inbox waiting rows reuse sender coordination without inventing signer order', () => {
  const inbox = source('../InboxApp.tsx');
  const presentation = source('./inboxRequestPresentation.ts');
  const requestInbox = source('../../../stellar-api/stellar/server/requestInbox.ts');

  assert.match(inbox, /inboxOutgoingSignerProgress/);
  assert.match(inbox, /Asked \{signerLabel\(item\.signerAddress\)\}/);
  assert.match(inbox, /item\.viewedAt/);
  assert.match(presentation, /event\.actorAddress !== viewerAddress/);
  assert.match(presentation, /notification_delivered/);
  assert.match(requestInbox, /viewerAction === 'waiting_for_others'/);
  assert.doesNotMatch(inbox, /Waiting on \{signerLabel/);
});

test('Activity retention explains that the share link ends without implying the confirmed transaction disappears', () => {
  const notice = source('../ActivityRetentionNotice.tsx');
  const request = source('../RequestApp.tsx') + '\n' + source('../RequestSubmissionPanel.tsx') + '\n' + source('../RequestAdvancedPanel.tsx');
  assert.match(notice, /confirmed transaction remains recorded on Stellar/);
  assert.match(notice, /private share link stops showing proposal details/);
  assert.doesNotMatch(notice, /will close as soon as|Submission will close this private link/);
  assert.match(request, /Transaction confirmed/);
  assert.match(request, /Confirmed on Stellar/);
  assert.match(request, /This private link is closed/);
  assert.doesNotMatch(request, /This private link has finished/);
});

test('external-service work keeps final execution out of signer UI', () => {
  const request = source('../RequestApp.tsx') + '\n' + source('../RequestSubmissionPanel.tsx') + '\n' + source('../RequestAdvancedPanel.tsx');
  const intent = source('../SorobanIntentApp.tsx');
  const requestApi = ['request.ts', 'request/requestRouteContext.ts', 'request/requestGetHandler.ts', 'request/requestPostHandler.ts', 'request/requestMutationHandlers.ts'].map((f) => source('../../../stellar-api/stellar/routes/' + f)).join('\n');
  const intentApi = source('../../../stellar-api/stellar/routes/intent.ts');

  assert.match(request, /snapshot\.execution\?\.mode === 'external'/);
  assert.match(request, /snapshot\?\.execution\?\.mode === 'multisigtools'/);
  assert.match(request, /Handle outside MultiSigTools/);
  assert.match(request, /MultiSigTools submits/);
  assert.match(request, /isSorobanTransaction/);
  assert.match(request, /executionAlreadyRoutedToMst/);
  assert.match(request, /Waiting for external execution/);
  assert.match(request, /MultiSigTools will not broadcast this transaction/);
  assert.match(requestApi, /external_executor_required/);
  assert.match(requestApi, /integration_submit_denied/);
  assert.match(intent, /Boolean\(intent\.integration\)/);
  assert.match(intent, /authorization\.status === 'authorization_ready' && !intent\.integration/);
  assert.match(intent, /owns final execution for this Intent/);
  assert.match(intent, /Executor account/);
  assert.match(intent, /The executor account is not bound yet/);
  assert.match(intent, /Checking verifies the network directly; it does not submit anything/);
  assert.match(intentApi, /external_executor_required/);
  assert.match(intentApi, /resolveAndBindIntegrationSorobanExecutor/);
  assert.match(intentApi, /configuredSorobanManagedExecutor/);
});

test('active Human surfaces do not let legacy workspace mode choose navigation or Activity scope', () => {
  const activity = source('../ActivityApp.tsx');
  const landing = source('../StellarLandingApp.tsx');
  const review = source('../SigningRoomApp.tsx');
  for (const item of [activity, landing, review]) assert.doesNotMatch(item, /getWorkspaceMode/);

  assert.match(activity, /stellarActivityScopeForPath\(window\.location\.pathname\)/);
  assert.match(activity, /const isTreasuryActivity = activityScope === 'treasury'/);
  assert.match(activity, /if \(isTreasuryActivity && targetAccount\) url\.searchParams\.set\('account', targetAccount\)/);
  assert.match(landing, /const workspaceHref = stellarHref\(''\)/);
  assert.match(landing, /Open workspace/);
  assert.match(review, /postFreezeReturnTarget = requestReturnTarget\(\) \?\? \{ href: stellarHref\(''\), label: 'Back to Home' \}/);
});


test('Testnet is a network-bound runtime while public Docs live on the dedicated Docs origin', () => {
  const main = source('../main.tsx');
  const footer = source('../StellarFooter.tsx');
  const testnetLanding = source('../StellarTestnetLandingApp.tsx');
  const routes = source('../workspaceRoutes.ts');
  const agentDocs = source('../../../docs/content/stellar/developers/agent-api.mdx');

  assert.match(main, /fixedClientStellarDeploymentNetwork\(\) === 'testnet'/);
  assert.match(main, /isCanonicalStellarContentPath\(window\.location\.pathname\)/);
  assert.match(main, /window\.location\.replace\(canonicalContentRedirect\)/);
  assert.doesNotMatch(main, /DocsApp/);
  assert.match(testnetLanding, /Stellar Testnet/);
  assert.match(testnetLanding, /Dedicated Testnet sandbox/);
  assert.match(testnetLanding, /Full workflow parity/);
  assert.match(testnetLanding, /href=\{STELLAR_PUBLIC_DOCS_BASE\}/);
  assert.match(testnetLanding, /STELLAR_PUBLIC_DOCS_BASE}\/developers/);
  assert.match(footer, /href=\{STELLAR_PUBLIC_DOCS_BASE\}/);
  assert.match(footer, /STELLAR_PUBLIC_DOCS_BASE}\/developers/);
  assert.doesNotMatch(routes, /kind: 'docs'/);
  assert.match(routes, /path: '\/developers\/integrations\/new', kind: 'integration-self-service'/);
  assert.match(agentDocs, /## Treasury Audit credentials/);
});
