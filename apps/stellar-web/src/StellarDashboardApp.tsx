import { HumanDeadline, TimeZoneControl } from './HumanTime';
import { useEffect, useMemo, useState } from 'react';
import type { MouseEvent } from 'react';
import { ArrowRight, History, Inbox, Plus, Vault } from 'lucide-react';
import { NetworkBadge, PageHeader, StatusBadge } from './MultiSigUi';
import StellarWorkspaceShell from './StellarWorkspaceShell';
import { useStellarWallet } from './StellarWalletContext';
import { isWalletUserRejected } from './stellar/walletKit';
import { analyzeAccountAuthorization } from '@multisig-tools/stellar-core/authorization';
import { inboxActionCountPresentations, inboxViewerActionNeedsAction, inboxViewerActionPresentation } from '@multisig-tools/stellar-core/inboxPresentation';
import type { InboxRequestSnapshot } from '@multisig-tools/stellar-core/inboxPresentation';
import { loadAccountsForSigner, peekAccountsForSigner } from '@multisig-tools/stellar-core/signerAccounts';
import { hasSharedSigningControl } from '@multisig-tools/stellar-core/treasuryModel';
import type { StellarAccountSnapshot } from '@multisig-tools/stellar-core/types';
import { humanAuthorizationRequirement } from './stellar/authorizationPresentation';
import { describeInboxRequest } from './stellar/inboxRequestPresentation';
import { intentAuthorizationWindowLabel, intentViewerActionNeedsAction, intentViewerActionPresentation } from './stellar/sorobanIntentPresentation';
import type { InboxSorobanIntentSnapshot } from '@multisig-tools/stellar-core/sorobanIntentApiTypes';
import { useWalletScopedInbox, type WalletScopedInboxSummary } from './stellar/useWalletScopedInbox';
import { resolveStellarNetwork } from './stellar/networkPreference';
import { cachedTreasuryNames, loadSharedTreasuryNames } from './treasuryMetadataCache';
import { treasuryOverviewHref } from './treasuryNavigation';
import { navigateWorkspace, stellarHref, stellarHrefWithSearch } from './workspaceNavigation';
import { shortAddress } from './stellar/formatters';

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

export default function StellarDashboardApp() {
  const {
    sessionAddress,
    sessionNetwork,
    deploymentNetworkMismatch,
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
  const queryNetwork = deploymentNetworkMismatch || !sessionAddress
    ? null
    : resolveStellarNetwork(null, sessionNetwork);

  const [accounts, setAccounts] = useState<StellarAccountSnapshot[]>(() =>
    sessionAddress && queryNetwork ? (peekAccountsForSigner(sessionAddress, queryNetwork) ?? []) : [],
  );
  const [treasuryNames, setTreasuryNames] = useState<Record<string, string>>({});
  const privateNamesReady = Boolean(
    privateUnlocked && sessionAddress && queryNetwork
    && unlockedAddress === sessionAddress && unlockedNetwork === queryNetwork,
  );

  useEffect(() => {
    if (!sessionAddress || !queryNetwork) {
      setAccounts([]);
      return;
    }
    const cached = peekAccountsForSigner(sessionAddress, queryNetwork);
    if (cached) setAccounts(cached);
    const controller = new AbortController();
    void loadAccountsForSigner(sessionAddress, queryNetwork, controller.signal)
      .then((items) => { if (!controller.signal.aborted) setAccounts(items); })
      .catch(() => undefined);
    return () => controller.abort();
  }, [sessionAddress, queryNetwork]);

  const treasuries = useMemo(
    () => accounts.filter(hasSharedSigningControl).slice(0, 3),
    [accounts],
  );
  const treasuryIds = useMemo(() => treasuries.map((account) => account.accountId), [treasuries]);

  useEffect(() => {
    if (!privateNamesReady || !queryNetwork || !sessionAddress || treasuryIds.length === 0) {
      setTreasuryNames({});
      return;
    }
    setTreasuryNames(cachedTreasuryNames(sessionStorage, queryNetwork, treasuryIds));
    const controller = new AbortController();
    void loadSharedTreasuryNames(treasuryIds, queryNetwork, sessionAddress, controller.signal)
      .then((names) => { if (!controller.signal.aborted) setTreasuryNames((current) => ({ ...current, ...names })); })
      .catch(() => undefined);
    return () => controller.abort();
  }, [privateNamesReady, queryNetwork, sessionAddress, treasuryIds]);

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
            eyebrow={<span className={accentText}>Your workspace</span>}
            title="Overview"
            description="Your current work and shared treasuries, in one place."
            actions={inboxSummary && inboxSummary.requests.length > 0 ? <TimeZoneControl /> : undefined}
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
                        <div className="mst-work-row__title">{intent.callTitle || 'Contract authorization'}</div>
                        <p className="mst-work-row__copy">{action.detail}</p>
                        <div className="mt-2 font-mono text-xs text-[var(--color-muted)]">Created by {intent.creatorAddress ? shortAddress(intent.creatorAddress, 12, 9) : (intent.creatorActor?.label ?? intent.creatorActor?.id ?? 'external service')}</div>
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
                          <HumanDeadline value={request.expiresAt} passive />
                        </div>
                        <div className="mst-work-row__title">{description.title}</div>
                        <p className="mst-work-row__copy">{description.summary}</p>
                        <div className="mt-2 font-mono text-xs text-[var(--color-muted)]">{shortAddress(description.source, 12, 9)}</div>
                      </div>
                      <span className={'mst-work-row__action ' + accentText}>{failedEmail ? 'Follow up' : action.cta} <ArrowRight className="h-4 w-4" /></span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {treasuries.length > 0 && sessionNetwork && (
            <section className="mt-10" aria-labelledby="dashboard-treasuries">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <div id="dashboard-treasuries" className="text-sm font-bold">Shared treasuries</div>
                  <p className="mt-1 text-sm text-[var(--color-muted)]">Balances and signing rules from Stellar.</p>
                </div>
                <a href={stellarHref('/treasury')} className={'shrink-0 text-sm font-bold ' + accentText}>All treasuries</a>
              </div>
              <div className="mst-dashboard-treasuries">
                {treasuries.map((account) => {
                  const analysis = analyzeAccountAuthorization(account);
                  const name = privateNamesReady ? treasuryNames[account.accountId] : undefined;
                  return (
                    <div key={account.accountId} className="mst-dashboard-treasury-row">
                      <div className="min-w-0 flex-1">
                        <a href={treasuryOverviewHref(account.accountId, sessionNetwork)} className="font-bold hover:underline underline-offset-4">
                          {name || 'Shared treasury'}
                        </a>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--color-muted)]">
                          <span className="font-mono" title={account.accountId}>{shortAddress(account.accountId, 12, 9)}</span>
                          <span>·</span>
                          <span className="mst-tabular">{humanAuthorizationRequirement(analysis.thresholds.medium)}</span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-4">
                        <div className="mst-tabular text-right">
                          <div className="text-sm font-bold">{account.nativeBalance} XLM</div>
                          <div className="text-xs text-[var(--color-muted)]">Native balance</div>
                        </div>
                        <a
                          href={stellarHrefWithSearch('/new/payment', { fresh: '1', account: account.accountId, network: sessionNetwork })}
                          className={'inline-flex items-center gap-1.5 text-sm font-semibold ' + accentText}
                        >
                          Send payment <ArrowRight className="h-4 w-4" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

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
