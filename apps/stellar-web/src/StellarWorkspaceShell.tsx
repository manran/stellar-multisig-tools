import { useEffect, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { AlertTriangle, BookUser, Bot, Braces, Ellipsis, History, Home, Inbox, LayoutTemplate, Plus, Vault } from 'lucide-react';
import StellarFooter from './StellarFooter';
import StellarHeader from './StellarHeader';
import { useStellarWallet } from './StellarWalletContext';
import { resolveStellarNetwork } from './stellar/networkPreference';
import { fixedClientStellarDeploymentNetwork } from '@multisig-tools/stellar-core/deploymentNetwork';
import type { StellarNetwork } from '@multisig-tools/stellar-core/types';
import { useWalletScopedInbox } from './stellar/useWalletScopedInbox';
import { navigateWorkspace, stellarHref } from './workspaceNavigation';
import { isWalletUserRejected } from './stellar/walletKit';

export type WorkspaceView = 'dashboard' | 'inbox' | 'waiting' | 'ready' | 'activity' | 'new' | 'templates' | 'contracts' | 'treasury' | 'address-book' | 'agent-access' | 'detail';
type InboxWorkspaceView = 'inbox' | 'waiting' | 'ready';

function navClass(active: boolean) {
  return 'mst-rail-link' + (active ? ' mst-rail-link--active' : '');
}

interface Props {
  active: WorkspaceView;
  children: ReactNode;
  onViewChange?: (view: InboxWorkspaceView) => void;
  networkContext?: StellarNetwork | null;
}

export default function StellarWorkspaceShell({ active, children, networkContext = null }: Props) {
  const {
    network,
    sessionNetwork,
    networkSource,
    deploymentNetworkMismatch,
    alignNetworkContext,
    privateUnlocked,
    unlockedAddress,
    unlockedNetwork,
    busy,
    authBusy,
    connect,
    unlock,
    signOut,
  } = useStellarWallet();
  const fixedDeploymentNetwork = fixedClientStellarDeploymentNetwork();
  const pathname = window.location.pathname;
  const treasuryActive = active === 'treasury' || pathname.endsWith('/treasury') || pathname.includes('/treasury/');
  const addressBookActive = active === 'address-book' || pathname.endsWith('/address-book');
  const inboxActive = active === 'inbox' || active === 'waiting' || active === 'ready';
  const mobileMoreActive = treasuryActive || active === 'templates' || active === 'contracts' || active === 'activity' || addressBookActive || active === 'agent-access';
  const effectiveNetwork = resolveStellarNetwork(networkContext, sessionNetwork);
  const mobileMoreRef = useRef<HTMLDivElement>(null);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const { actionRequired: inboxNeedsCount } = useWalletScopedInbox(privateUnlocked, unlockedAddress, unlockedNetwork);
  const walletNetworkName = network === 'testnet' ? 'Testnet' : 'Mainnet';
  const requiredNetworkName = fixedDeploymentNetwork === 'testnet' ? 'Testnet' : 'Mainnet';

  useEffect(() => {
    if (!networkContext || networkSource !== 'application' || sessionNetwork === networkContext) return;
    void alignNetworkContext(networkContext);
  }, [alignNetworkContext, networkContext, networkSource, sessionNetwork]);

  useEffect(() => {
    if (!mobileMoreOpen) return;
    function outside(event: PointerEvent) {
      if (!mobileMoreRef.current?.contains(event.target as Node)) setMobileMoreOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') setMobileMoreOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [mobileMoreOpen]);

  async function openPrivateWorkspace(event: MouseEvent<HTMLAnchorElement>, path: string) {
    if (privateUnlocked) return;
    event.preventDefault();
    if (authBusy) return;
    if (deploymentNetworkMismatch) {
      navigateWorkspace(path);
      return;
    }
    try {
      await unlock();
      navigateWorkspace(path);
    } catch (cause) {
      if (!isWalletUserRejected(cause)) navigateWorkspace(path);
    }
  }

  return (
    <div data-stellar-network={effectiveNetwork} className="mst-workspace-root">
      <a href="#workspace-main" onClick={(event) => { event.preventDefault(); document.getElementById('workspace-main')?.focus(); }} className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:top-2 focus:left-2 mst-action-primary">Skip to main content</a>
      <StellarHeader />
      <div className="mst-workspace-layout">
        <aside className="mst-workspace-rail" aria-label="Workspace navigation">
          <nav className="mst-workspace-navigation" aria-label="Main">
            <a href={stellarHref('')} aria-current={active === 'dashboard' ? 'page' : undefined} className={navClass(active === 'dashboard')}>
              <Home className="h-4 w-4 shrink-0" /><span>Overview</span>
            </a>
            <a href={stellarHref('/inbox')} onClick={(event) => void openPrivateWorkspace(event, '/inbox')} aria-current={inboxActive ? 'page' : undefined} className={navClass(inboxActive)}>
              <Inbox className="h-4 w-4 shrink-0" /><span>Inbox</span>
              {inboxNeedsCount > 0 && (
                <span className="mst-rail-badge" aria-label={`${inboxNeedsCount} needing attention`}>
                  {inboxNeedsCount > 99 ? '99+' : inboxNeedsCount}
                </span>
              )}
            </a>
            <a href={stellarHref('/new')} aria-current={active === 'new' ? 'page' : undefined} className={'mst-rail-link mst-rail-link--create' + (active === 'new' ? ' mst-rail-link--create-active' : '')}>
              <Plus className="h-4 w-4 shrink-0" /><span>New<span className="hidden sm:inline"> proposal</span></span>
            </a>

            <div ref={mobileMoreRef} className="relative lg:hidden">
              <button type="button" aria-expanded={mobileMoreOpen} aria-haspopup="menu" aria-label="More workspace tools" onClick={() => setMobileMoreOpen((open) => !open)} className={navClass(mobileMoreActive) + ' w-full'}>
                <Ellipsis className="h-4 w-4 shrink-0" /><span>More</span>
              </button>
              {mobileMoreOpen && (
                <div role="menu" className="mst-workspace-mobile-menu">
                  <a role="menuitem" href={stellarHref('/templates')} onClick={() => setMobileMoreOpen(false)} className="mst-workspace-menu-item"><LayoutTemplate className="h-4 w-4" />Templates</a>
                  <a role="menuitem" href={stellarHref('/activity')} onClick={(event) => { setMobileMoreOpen(false); void openPrivateWorkspace(event, '/activity'); }} className="mst-workspace-menu-item"><History className="h-4 w-4" />Activity</a>
                  <a role="menuitem" href={stellarHref('/contracts')} onClick={() => setMobileMoreOpen(false)} className="mst-workspace-menu-item"><Braces className="h-4 w-4" />Contracts</a>
                  <a role="menuitem" href={stellarHref('/treasury')} onClick={() => setMobileMoreOpen(false)} className="mst-workspace-menu-item"><Vault className="h-4 w-4" />Treasuries</a>
                  <a role="menuitem" href={stellarHref('/address-book')} onClick={() => setMobileMoreOpen(false)} className="mst-workspace-menu-item"><BookUser className="h-4 w-4" />Address Book</a>
                  <a role="menuitem" href={stellarHref('/agent-access')} onClick={() => setMobileMoreOpen(false)} className="mst-workspace-menu-item"><Bot className="h-4 w-4" />Agent access</a>
                </div>
              )}
            </div>

            <a href={stellarHref('/templates')} aria-current={active === 'templates' ? 'page' : undefined} className={navClass(active === 'templates') + ' mst-rail-desktop'}>
              <LayoutTemplate className="h-4 w-4 shrink-0" /><span>Templates</span>
            </a>
            <a href={stellarHref('/activity')} onClick={(event) => void openPrivateWorkspace(event, '/activity')} aria-current={active === 'activity' ? 'page' : undefined} className={navClass(active === 'activity') + ' mst-rail-desktop'}>
              <History className="h-4 w-4 shrink-0" /><span>Activity</span>
            </a>
          </nav>

          <nav className="mst-rail-tools" aria-label="Tools">
            <div className="mst-rail-tools__label">Tools</div>
            <a href={stellarHref('/contracts')} className={navClass(active === 'contracts')} aria-current={active === 'contracts' ? 'page' : undefined}><Braces className="h-4 w-4 shrink-0" />Contracts</a>
            <a href={stellarHref('/treasury')} className={navClass(treasuryActive)} aria-current={treasuryActive ? 'page' : undefined}><Vault className="h-4 w-4 shrink-0" />Treasuries</a>
            <a href={stellarHref('/address-book')} className={navClass(addressBookActive)} aria-current={addressBookActive ? 'page' : undefined}><BookUser className="h-4 w-4 shrink-0" />Address Book</a>
            <a href={stellarHref('/agent-access')} className={navClass(active === 'agent-access')} aria-current={active === 'agent-access' ? 'page' : undefined}><Bot className="h-4 w-4 shrink-0" />Agent access</a>
          </nav>
          <div className="mst-rail-note">Shared authorization, one workspace.</div>
        </aside>
        <div id="workspace-main" tabIndex={-1} className="mst-workspace-content">
          {deploymentNetworkMismatch && fixedDeploymentNetwork && (
            <div role="alert" className="mx-4 mt-4 rounded-2xl border border-[var(--color-warning)] bg-[var(--color-paper-2)] px-4 py-3.5 text-sm text-[var(--color-ink)] sm:mx-6 lg:mx-8">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <AlertTriangle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-warning)]" />
                  <div>
                    <div className="font-semibold">Wrong wallet network ({walletNetworkName})</div>
                    <p className="mt-0.5 text-[var(--color-ink-2)]">
                      This site only operates on {requiredNetworkName}. Switch your wallet to {requiredNetworkName} to unlock your workspace or sign transactions.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" disabled={busy || authBusy} onClick={() => void connect()} className="mst-action-secondary !py-1.5 !text-xs disabled:opacity-50">
                    Choose another wallet
                  </button>
                  <button type="button" disabled={busy || authBusy} onClick={() => void signOut()} className="mst-action-secondary !py-1.5 !text-xs disabled:opacity-50">
                    Sign out
                  </button>
                </div>
              </div>
            </div>
          )}
          {children}
        </div>
      </div>
      <StellarFooter workspace />
    </div>
  );
}
