import type { MouseEvent } from 'react';
import { ArrowRight, History, Inbox, Plus, Vault } from 'lucide-react';
import { NetworkBadge, PageHeader, StatusBadge } from './MultiSigUi';
import StellarWorkspaceShell from './StellarWorkspaceShell';
import { useStellarWallet } from './StellarWalletContext';
import { isWalletUserRejected } from './stellar/walletKit';
import { inboxActionCountPresentations, inboxViewerActionNeedsAction, inboxViewerActionPresentation } from '@multisig-tools/stellar-core/inboxPresentation';
import type { InboxRequestSnapshot } from '@multisig-tools/stellar-core/inboxPresentation';
import { describeInboxRequest, inboxDeadlineLabel } from './stellar/inboxRequestPresentation';
import { intentAuthorizationWindowLabel, intentViewerActionNeedsAction, intentViewerActionPresentation } from './stellar/sorobanIntentPresentation';
import type { InboxSorobanIntentSnapshot } from '@multisig-tools/stellar-core/sorobanIntentApiTypes';
import { useWalletScopedInbox, type WalletScopedInboxSummary } from './stellar/useWalletScopedInbox';
import { navigateWorkspace, stellarHref, stellarHrefWithSearch } from './workspaceNavigation';

function inboxAttentionCopy(summary: WalletScopedInboxSummary | null, emailAttentionCount = 0) {
  if (!summary) return 'See proposals that need your signature, submission, or review.';
  const { pendingCount, actionCounts } = summary;
  if (actionCounts.actionRequired === 0 && emailAttentionCount === 0) {
    if (pendingCount === 0) return 'No open proposals need your action right now.';
    return `${pendingCount} open ${pendingCount === 1 ? 'proposal is' : 'proposals are'} waiting on other signers or ledger conditions.`;
  }
  const parts: string[] = [];
  if (emailAttentionCount > 0) parts.push(`${emailAttentionCount} signer email${emailAttentionCount === 1 ? '' : 's'} need${emailAttentionCount === 1 ? 's' : ''} follow-up`);
  if (actionCounts.readyForExecutionRouting > 0) parts.push(`${actionCounts.readyForExecutionRouting} ready to choose execution`);
  if (actionCounts.signatureNeeded > 0) parts.push(`${actionCounts.signatureNeeded} need${actionCounts.signatureNeeded === 1 ? 's' : ''} your signature`);
  if (actionCounts.readyToSubmit > 0) parts.push(`${actionCounts.readyToSubmit} ready to submit`);
  if (actionCounts.needsAttention > 0) parts.push(`${actionCounts.needsAttention} need${actionCounts.needsAttention === 1 ? 's' : ''} review`);
  return parts.join(' · ');
}

function shortAddress(address: string) {
  return address.length <= 24 ? address : `${address.slice(0, 12)}…${address.slice(-9)}`;
}

export default function StellarDashboardApp() {
  const {
    sessionNetwork,
    privateUnlocked,
    unlockedAddress,
    unlockedNetwork,
    authBusy,
    unlock,
  } = useStellarWallet();
  const { summary: inboxSummary, failedEmails, actionRequired } = useWalletScopedInbox(
    privateUnlocked,
    unlockedAddress,
    unlockedNetwork,
  );

  async function openPrivateDestination(event: MouseEvent<HTMLAnchorElement>, path: string) {
    if (privateUnlocked) return;
    event.preventDefault();
    if (authBusy) return;
    try {
      await unlock();
      navigateWorkspace(path);
    } catch (cause) {
      if (!isWalletUserRejected(cause)) navigateWorkspace(path);
    }
  }

  function openRequestDetails(request: InboxRequestSnapshot, focusSignerFollowup = false) {
    navigateWorkspace('/request', {
      hash: request.id,
      state: {
        requestPreview: request,
        focusSignerFollowup,
        returnTo: window.location.href,
        returnLabel: 'Back to Overview',
      },
    });
  }

  function openIntentDetails(intent: InboxSorobanIntentSnapshot) {
    navigateWorkspace('/a', {
      hash: intent.id,
      state: {
        returnTo: window.location.href,
        returnLabel: 'Back to Overview',
      },
    });
  }

  const intentAttention = (inboxSummary?.intents ?? [])
    .filter((item) => intentViewerActionNeedsAction(item.viewerAction))
    .slice(0, 3);
  const requestAttentionLimit = Math.max(0, 3 - intentAttention.length);

  const testnet = sessionNetwork === 'testnet';
  const accentText = 'text-[var(--color-action)]';

  return (
    <StellarWorkspaceShell active="dashboard">
      <main className="mst-workbench-page">
        <div className="mx-auto max-w-6xl">
          <PageHeader
            eyebrow={<span className={accentText}>{testnet ? 'Testnet workspace' : 'Your workspace'}</span>}
            title="Overview"
            description="Your current work, in one place."
          />

          <section className="mt-8" aria-labelledby="dashboard-attention">
            <div className="flex items-end justify-between gap-4">
              <div>
                <div id="dashboard-attention" className="text-sm font-bold">Needs your attention</div>
                <p className="mt-1 text-sm text-[var(--color-muted)]">{inboxAttentionCopy(inboxSummary, failedEmails.size)}</p>
              </div>
              {inboxSummary && inboxSummary.pendingCount > 0 && (
                <a href={stellarHref('/inbox')} className={'shrink-0 text-sm font-bold ' + accentText}>Open Inbox</a>
              )}
            </div>

            {!inboxSummary && (
              <div className="mst-work-list mt-4">
                <a
                  href={stellarHref('/inbox')}
                  onClick={(event) => void openPrivateDestination(event, '/inbox')}
                  className="mst-work-row"
                >
                  <div>
                    <div className="mst-work-row__meta"><Inbox className="h-4 w-4" />Private workspace</div>
                    <div className="mst-work-row__title">Open your Inbox</div>
                    <p className="mst-work-row__copy">Confirm the current wallet to see proposals that need your signature, submission, or review.</p>
                  </div>
                  <span className={'mst-work-row__action ' + accentText}>{authBusy ? 'Confirm in wallet…' : 'Open Inbox'} <ArrowRight className="h-4 w-4" /></span>
                </a>
              </div>
            )}

            {inboxSummary && actionRequired === 0 && (
              <div className="mst-work-list mt-4">
                <div className="mst-work-row">
                  <div>
                    <div className="mst-work-row__title">{inboxSummary.pendingCount > 0 ? 'Waiting on others' : "You're all caught up."}</div>
                    <p className="mst-work-row__copy">{inboxSummary.pendingCount > 0 ? 'No action is required from this wallet right now.' : 'Start a new proposal or review completed activity.'}</p>
                    {inboxSummary.actionCounts.waiting > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2" aria-label="Inbox action summary">
                        {inboxActionCountPresentations(inboxSummary.actionCounts).map((item) => (
                          <StatusBadge key={item.key} tone={item.tone}>{item.label}</StatusBadge>
                        ))}
                      </div>
                    )}
                  </div>
                  {inboxSummary.actionCounts.waiting > 0 && (
                    <a href={stellarHrefWithSearch('/inbox', { view: 'waiting' })} className={'mst-work-row__action ' + accentText}>View waiting <ArrowRight className="h-4 w-4" /></a>
                  )}
                </div>
              </div>
            )}

            {inboxSummary && actionRequired > 0 && (
              <div className="mst-work-list mt-4">
                {intentAttention.map((intent) => {
                  const action = intentViewerActionPresentation(intent.viewerAction);
                  return (
                    <button key={'intent-' + intent.id} type="button" onClick={() => openIntentDetails(intent)} className="mst-work-row">
                      <div>
                        <div className="mst-work-row__meta">
                          <StatusBadge tone={action.tone}>{action.label}</StatusBadge>
                          <NetworkBadge network={intent.network} />
                          <span>{intentAuthorizationWindowLabel(intent)}</span>
                        </div>
                        <div className="mst-work-row__title">Contract authorization</div>
                        <p className="mst-work-row__copy">{action.detail}</p>
                        <div className="mt-2 font-mono text-xs text-[var(--color-muted)]">Created by {intent.creatorAddress ? shortAddress(intent.creatorAddress) : (intent.creatorActor?.label ?? intent.creatorActor?.id ?? 'external service')}</div>
                      </div>
                      <span className={'mst-work-row__action ' + accentText}>{action.cta} <ArrowRight className="h-4 w-4" /></span>
                    </button>
                  );
                })}
                {inboxSummary.requests.filter((request) =>
                  inboxViewerActionNeedsAction(request.viewerAction) || failedEmails.has(request.id))
                  .slice(0, requestAttentionLimit).map((request) => {
                  const description = describeInboxRequest(request);
                  const action = inboxViewerActionPresentation(request.viewerAction);
                  const failedEmail = failedEmails.has(request.id);
                  const urgentEmailFailure = failedEmail && !inboxViewerActionNeedsAction(request.viewerAction);
                  return (
                    <button key={request.id} type="button" onClick={() => openRequestDetails(request, failedEmail)} className="mst-work-row">
                      <div>
                        <div className="mst-work-row__meta">
                          <StatusBadge tone={urgentEmailFailure ? 'danger' : action.tone}>{urgentEmailFailure ? 'Follow-up needed' : action.label}</StatusBadge>
                          <NetworkBadge network={request.network} />
                          <span>{inboxDeadlineLabel(description.inspection)}</span>
                        </div>
                        <div className="mst-work-row__title">{description.title}</div>
                        <p className="mst-work-row__copy">{description.summary}</p>
                        <div className="mt-2 font-mono text-xs text-[var(--color-muted)]">{shortAddress(description.source)}</div>
                      </div>
                      <span className={'mst-work-row__action ' + accentText}>{failedEmail ? 'Follow up' : action.cta} <ArrowRight className="h-4 w-4" /></span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="mt-10" aria-labelledby="dashboard-start">
            <div id="dashboard-start" className="text-sm font-bold">Start or continue</div>
            <div className="mst-dashboard-shortcuts mt-3">
              <a href={stellarHref('/new')}><Plus className="h-4 w-4" />New proposal</a>
              <a href={stellarHref('/treasury')}><Vault className="h-4 w-4" />Treasuries</a>
              <a href={stellarHref('/activity')} onClick={(event) => void openPrivateDestination(event, '/activity')}><History className="h-4 w-4" />Activity</a>
            </div>
          </section>
        </div>
      </main>
    </StellarWorkspaceShell>
  );
}
