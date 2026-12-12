import { Component as ReactComponent, lazy, StrictMode, Suspense, useEffect, useState, useTransition } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { AddressBookProvider } from './AddressBookContext';
import { ContractWorkspaceProvider } from './ContractWorkspaceContext';
import StellarHomeApp from './StellarHomeApp';
import { StellarWalletProvider } from './StellarWalletContext';
import { canonicalStellarContentLocationForLocation, canonicalStellarRuntimeLocationForLocation, navigateWorkspace, WORKSPACE_NAVIGATION_EVENT } from './workspaceNavigation';
import { fixedClientStellarDeploymentNetwork } from '@multisig-tools/stellar-core/deploymentNetwork';
import { isCanonicalStellarContentPath, stellarWorkspaceRouteForPath } from './workspaceRoutes';
import type { StellarWorkspaceRouteKind } from './workspaceRoutes';

const routeLoaders = {
  'agent-access': () => import('./AgentAccessApp'),
  activity: () => import('./ActivityApp'),
  'address-book': () => import('./AddressBookApp'),
  'account-signing': () => import('./AccountSigningEntryApp'),
  bootstrap: () => import('./AccountSigningEntryApp'),
  contracts: () => import('./ContractsApp'),
  'contract-workspace': () => import('./ContractWorkspaceApp'),
  demo: () => import('./DemoTreasuryApp'),
  inbox: () => import('./InboxEntryApp'),
  'integration-admin': () => import('./IntegrationAdminApp'),
  'integration-self-service': () => import('./TestnetIntegrationApp'),
  legal: () => import('./LegalApp'),
  designer: () => import('./MultisigDesignerApp'),
  new: () => import('./NewTransactionApp'),
  request: () => import('./RequestApp'),
  'signing-room': () => import('./SigningRoomApp'),
  authorization: () => import('./SorobanIntentApp'),
  treasury: () => import('./TreasuryApp'),
  templates: () => import('./TemplatesApp'),
  'treasury-settings': () => import('./TreasuryBoxSettingsApp'),
  receipt: () => import('./TransactionReceiptApp'),
} as const;

const prefetchedRoutes = new Set<string>();
function prefetchRouteKind(kind: StellarWorkspaceRouteKind) {
  if (kind === 'home' || prefetchedRoutes.has(kind)) return;
  const loader = routeLoaders[kind];
  if (!loader) return;
  prefetchedRoutes.add(kind);
  void loader().catch(() => { prefetchedRoutes.delete(kind); });
}

const AgentAccessApp = lazy(routeLoaders['agent-access']);
const ActivityApp = lazy(routeLoaders.activity);
const AddressBookApp = lazy(routeLoaders['address-book']);
const AccountSigningEntryApp = lazy(routeLoaders['account-signing']);
const ContractsApp = lazy(routeLoaders.contracts);
const ContractWorkspaceApp = lazy(routeLoaders['contract-workspace']);
const DemoTreasuryApp = lazy(routeLoaders.demo);
const InboxEntryApp = lazy(routeLoaders.inbox);
const IntegrationAdminApp = lazy(routeLoaders['integration-admin']);
const TestnetIntegrationApp = lazy(routeLoaders['integration-self-service']);
const LegalApp = lazy(routeLoaders.legal);
const MultisigDesignerApp = lazy(routeLoaders.designer);
const NewTransactionApp = lazy(routeLoaders.new);
const RequestApp = lazy(routeLoaders.request);
const SigningRoomApp = lazy(routeLoaders['signing-room']);
const SorobanIntentApp = lazy(routeLoaders.authorization);
const TreasuryApp = lazy(routeLoaders.treasury);
const TemplatesApp = lazy(routeLoaders.templates);
const TreasuryBoxSettingsApp = lazy(routeLoaders['treasury-settings']);
const TransactionReceiptApp = lazy(routeLoaders.receipt);

interface RouteMatch {
  kind: StellarWorkspaceRouteKind | 'not-found';
  redirectTo?: string;
}

function routeFor(pathname: string): RouteMatch {
  const matched = stellarWorkspaceRouteForPath(pathname);
  if (matched) return { kind: matched.kind };
  return { kind: 'not-found' };
}

function titleFor(kind: RouteMatch['kind']) {
  switch (kind) {
    case 'not-found': return 'Page not found | MultiSig Tools';
    case 'home': return 'MultiSig Tools for Stellar | Shared authorization without shared custody';
    case 'demo': return 'Interactive Demo | MultiSig Tools';
    case 'inbox': return 'Inbox | MultiSig Tools';
    case 'new': return 'New proposal | MultiSig Tools';
    case 'templates': return 'Templates | MultiSig Tools';
    case 'contracts': return 'Contracts | MultiSig Tools';
    case 'contract-workspace': return 'Contract Workspace | MultiSig Tools';
    case 'account-signing': return 'Set up multisig | MultiSig Tools';
    case 'treasury': return 'Treasury | MultiSig Tools';
    case 'treasury-settings': return 'Treasury settings | MultiSig Tools';
    case 'bootstrap': return 'Set up multisig offline | MultiSig Tools';
    case 'address-book': return 'Address Book | MultiSig Tools';
    case 'agent-access': return 'Agent access | MultiSig Tools';
    case 'activity': return 'Activity | MultiSig Tools';
    case 'request': return 'Proposal | MultiSig Tools';
    case 'authorization': return 'Contract authorization | MultiSig Tools';
    case 'receipt': return 'Transaction receipt | MultiSig Tools';
    case 'signing-room': return 'Review transaction | MultiSig Tools';
    case 'designer': return 'Change account signing | MultiSig Tools';
    case 'legal': return 'Legal | MultiSig Tools';
    case 'integration-admin': return 'Integration administration | MultiSig Tools';
    case 'integration-self-service': return 'Create Testnet Integration | MultiSig Tools';
  }
}

function currentLocationKey() {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

function RouteLoading() {
  return <main className="mx-auto max-w-4xl px-6 py-16"><p role="status" className="text-sm text-[var(--color-muted)]">Loading page...</p></main>;
}

// Failed chunk loads (for example after a deploy while a tab was open) must
// not leave a blank screen. Do not silently restart a signing workflow.
class RouteLoadBoundary extends ReactComponent<{ children: ReactNode; resetKey?: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidUpdate(prevProps: { children: ReactNode; resetKey?: string }) {
    if (this.state.failed && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }
  render() {
    if (this.state.failed) return <main className="mx-auto max-w-xl px-6 py-16"><h1 className="text-3xl font-bold">Unable to open this page</h1><p className="mt-3 text-[var(--color-ink-2)]">Reload the page to try again.</p><button type="button" className="mst-action-primary mt-6" onClick={() => window.location.reload()}>Reload page</button></main>;
    return this.props.children;
  }
}

function RoutedApp() {
  const [locationKey, setLocationKey] = useState(currentLocationKey);
  const [, setNavigationRevision] = useState(0);
  const [isPending, startTransition] = useTransition();
  const route = routeFor(window.location.pathname);

  useEffect(() => {
    const syncLocation = () => {
      startTransition(() => {
        setLocationKey(currentLocationKey());
        setNavigationRevision((value) => value + 1);
      });
    };
    const prefetchAnchorRoute = (target: EventTarget | null) => {
      if (!(target instanceof Element)) return;
      const anchor = target.closest('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== '_self') return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      const matched = stellarWorkspaceRouteForPath(url.pathname);
      if (matched) prefetchRouteKind(matched.kind);
    };
    const handlePointerOver = (event: PointerEvent) => { prefetchAnchorRoute(event.target); };
    const handleFocusIn = (event: FocusEvent) => { prefetchAnchorRoute(event.target); };
    const handleDocumentClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== '_self') return;
      if (anchor.hasAttribute('download')) return;

      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (anchor.getAttribute('href')?.startsWith('#') && url.pathname === window.location.pathname) return;
      const matched = stellarWorkspaceRouteForPath(url.pathname);
      if (!matched) return;

      event.preventDefault();
      prefetchRouteKind(matched.kind);
      window.history.pushState({}, '', url);
      syncLocation();
      window.scrollTo({ top: 0, left: 0 });
    };

    window.addEventListener('popstate', syncLocation);
    window.addEventListener('hashchange', syncLocation);
    window.addEventListener(WORKSPACE_NAVIGATION_EVENT, syncLocation);
    document.addEventListener('click', handleDocumentClick);
    document.addEventListener('pointerover', handlePointerOver, { passive: true });
    document.addEventListener('focusin', handleFocusIn);

    const idleTimer = window.setTimeout(() => {
      for (const kind of ['inbox', 'new', 'templates', 'activity'] as const) prefetchRouteKind(kind);
    }, 800);

    return () => {
      window.clearTimeout(idleTimer);
      window.removeEventListener('popstate', syncLocation);
      window.removeEventListener('hashchange', syncLocation);
      window.removeEventListener(WORKSPACE_NAVIGATION_EVENT, syncLocation);
      document.removeEventListener('click', handleDocumentClick);
      document.removeEventListener('pointerover', handlePointerOver);
      document.removeEventListener('focusin', handleFocusIn);
    };
  }, []);

  useEffect(() => {
    document.title = titleFor(route.kind);
  }, [locationKey, route.kind]);

  useEffect(() => {
    if (route.redirectTo === undefined) return;
    navigateWorkspace(route.redirectTo, { replace: true });
  }, [locationKey, route.redirectTo]);

  if (route.redirectTo !== undefined) return null;
  if (route.kind === 'not-found') return <main className="mx-auto max-w-xl px-6 py-16"><h1 className="text-3xl font-bold">Page not found</h1><p className="mt-4">This page does not exist.</p><a className="mst-action-primary mt-6 inline-flex" href="/">Return to home</a></main>;
  if (route.kind === 'demo') return <RouteLoadBoundary key={locationKey}><Suspense fallback={<RouteLoading />}><DemoTreasuryApp /></Suspense></RouteLoadBoundary>;

  let Component;
  switch (route.kind) {
    case 'home': Component = StellarHomeApp; break;
    case 'inbox': Component = InboxEntryApp; break;
    case 'new': Component = NewTransactionApp; break;
    case 'templates': Component = TemplatesApp; break;
    case 'contracts': Component = ContractsApp; break;
    case 'contract-workspace': Component = ContractWorkspaceApp; break;
    case 'account-signing': Component = AccountSigningEntryApp; break;
    case 'treasury': Component = TreasuryApp; break;
    case 'treasury-settings': Component = TreasuryBoxSettingsApp; break;
    case 'bootstrap': Component = AccountSigningEntryApp; break;
    case 'address-book': Component = AddressBookApp; break;
    case 'agent-access': Component = AgentAccessApp; break;
    case 'activity': Component = ActivityApp; break;
    case 'request': Component = RequestApp; break;
    case 'authorization': Component = SorobanIntentApp; break;
    case 'receipt': Component = TransactionReceiptApp; break;
    case 'signing-room': Component = SigningRoomApp; break;
    case 'designer': Component = MultisigDesignerApp; break;
    case 'legal': Component = LegalApp; break;
    case 'integration-admin': Component = IntegrationAdminApp; break;
    case 'integration-self-service': Component = TestnetIntegrationApp; break;
  }

  return (
    <StellarWalletProvider>
      <ContractWorkspaceProvider>
        <AddressBookProvider>
          {isPending && <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 bg-[var(--color-action)] animate-pulse" />}
          <RouteLoadBoundary resetKey={route.kind}>
            <Suspense fallback={<RouteLoading />}>
              <Component key={route.kind === 'request' || route.kind === 'authorization' || route.kind === 'receipt' || route.kind === 'contract-workspace' || route.kind === 'new' ? locationKey : route.kind} />
            </Suspense>
          </RouteLoadBoundary>
        </AddressBookProvider>
      </ContractWorkspaceProvider>
    </StellarWalletProvider>
  );
}

const canonicalRuntimeLocation = canonicalStellarRuntimeLocationForLocation(window.location.href);
if (canonicalRuntimeLocation) window.history.replaceState(window.history.state, '', canonicalRuntimeLocation);

const savedTheme = localStorage.getItem('theme');
const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
if (savedTheme === 'dark' || (!savedTheme && prefersDark)) document.documentElement.classList.add('dark');
document.documentElement.classList.add('stellar-ui');

createRoot(document.getElementById('root')!).render(
  <StrictMode><RoutedApp /></StrictMode>,
);
