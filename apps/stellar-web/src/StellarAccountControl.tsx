import { AlertTriangle, ChevronDown, Globe2, KeyRound, LoaderCircle, Lock, LogOut, ShieldCheck, WalletCards } from 'lucide-react';
import { useAddressBook } from './AddressBookContext';
import { useStellarWallet } from './StellarWalletContext';
import { fixedClientStellarDeploymentNetwork } from '@multisig-tools/stellar-core/deploymentNetwork';
import type { StellarNetwork } from '@multisig-tools/stellar-core/types';
import type { WalletNetworkSource } from './stellar/walletKit';
import { navigateWorkspace } from './workspaceNavigation';
import { shortAddress } from './stellar/formatters';

function visibleNetworkLabel(network: StellarNetwork | null, networkSource: WalletNetworkSource | null) {
  if (networkSource === 'application') {
    if (network === 'testnet') return 'Testnet context';
    if (network === 'public') return 'Mainnet context';
  }
  return network === 'testnet' ? 'Testnet' : '';
}

export default function StellarAccountControl() {
  const { labelFor } = useAddressBook();
  const fixedDeploymentNetwork = fixedClientStellarDeploymentNetwork();
  const {
    address,
    network,
    networkSource,
    deploymentNetworkMismatch,
    busy,
    error,
    authError,
    connect,
    signIn,
    selectNetworkContext,
    accountMenuOpen,
    setAccountMenuOpen,
    privateUnlocked,
    authBusy,
    unlock,
    lock,
    signOut,
  } = useStellarWallet();

  async function chooseAnotherWallet() {
    setAccountMenuOpen(false);
    await connect().catch(() => undefined);
  }

  async function signOutWorkspace() {
    await signOut();
  }

  if (address) {
    const alias = labelFor(address, 'signer');
    const networkMismatch = deploymentNetworkMismatch;
    const walletNetworkName = network === 'testnet' ? 'Testnet' : 'Mainnet';
    const requiredNetworkName = fixedDeploymentNetwork === 'testnet' ? 'Testnet' : 'Mainnet';
    const networkLabel = fixedDeploymentNetwork
      ? networkMismatch
        ? `Wrong network · ${requiredNetworkName} required`
        : fixedDeploymentNetwork === 'testnet' ? 'Testnet' : ''
      : visibleNetworkLabel(network, networkSource);
    const networkTextClass = networkMismatch
      ? 'text-[var(--color-warning)]'
      : network === 'testnet' ? 'text-[var(--color-info)]' : 'text-[var(--color-muted)]';
    const displayedError = error || (!networkMismatch ? authError : '');

    return (
      <details
        open={accountMenuOpen}
        onToggle={(event) => setAccountMenuOpen(event.currentTarget.open)}
        className="group relative"
      >
        <summary
          title={`${alias ? `${alias} · ` : ''}${address}${networkLabel ? ` · ${networkLabel}` : ''}`}
          className={`flex cursor-pointer list-none items-center gap-2 rounded-xl border bg-[var(--color-paper)] px-3 py-2.5 text-sm font-semibold text-[var(--color-ink)] shadow-sm transition hover:bg-[var(--color-paper-2)] sm:px-3.5 ${networkMismatch ? 'border-[var(--color-warning)]' : 'border-[var(--color-rule)]'}`}
        >
          {networkMismatch && <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--color-warning)]" />}
          <span className="max-w-[7rem] truncate sm:max-w-[11rem]">{alias || shortAddress(address, 4, 3)}</span>
          {networkLabel && (
            <span className={`${networkMismatch ? 'inline' : 'hidden sm:inline'} text-xs font-semibold ${networkTextClass}`}>
              {networkMismatch ? `Switch to ${requiredNetworkName}` : networkLabel}
            </span>
          )}
          <ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" />
        </summary>

        <div className="absolute right-0 z-50 mt-2 w-[min(21rem,calc(100vw-1rem))] rounded-2xl border border-[var(--color-rule)] bg-[var(--color-paper)] p-2 text-[var(--color-ink)] shadow-xl">
          <div className="px-3 py-2">
            <div className="flex items-center justify-between gap-3">
              <div className="text-sm font-semibold">{alias || 'Selected wallet'}</div>
              {networkLabel && <span className={`text-xs font-semibold ${networkTextClass}`}>{networkLabel}</span>}
            </div>
            <div className="mt-1 break-all font-mono text-xs text-[var(--color-muted)]">{address}</div>
          </div>

          {networkMismatch && fixedDeploymentNetwork && (
            <div role="alert" className="mx-2 my-1 rounded-xl border border-[var(--color-warning)] bg-[var(--color-paper-2)] px-3 py-2.5 text-xs leading-5 text-[var(--color-ink)]">
              <div className="flex items-center gap-1.5 font-semibold text-[var(--color-warning)]">
                <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span>Wallet is on {walletNetworkName}</span>
              </div>
              <p className="mt-1 text-[var(--color-ink-2)]">
                This site only operates on {requiredNetworkName}. Switch your wallet to {requiredNetworkName} or choose another wallet.
              </p>
            </div>
          )}

          {networkSource === 'application' && network && !fixedDeploymentNetwork && (
            <div className="my-1 border-t border-[var(--color-rule)] px-3 py-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--color-muted)]"><Globe2 className="h-3.5 w-3.5" />Signing network</div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(['public', 'testnet'] as StellarNetwork[]).map((candidate) => {
                  const selected = candidate === network;
                  return (
                    <button
                      key={candidate}
                      type="button"
                      disabled={busy || authBusy || selected}
                      aria-pressed={selected}
                      onClick={() => void selectNetworkContext(candidate)}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold disabled:cursor-default ${selected ? 'border-[var(--color-ink)] bg-[var(--color-ink)] text-[var(--color-paper)]' : 'border-[var(--color-rule)] hover:bg-[var(--color-paper-2)]'}`}
                    >
                      {candidate === 'public' ? 'Mainnet' : 'Testnet'}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs leading-5 text-[var(--color-muted)]">This wallet uses the selected MultiSig Tools network context. The selected address stays active until you choose another wallet or sign out. Your wallet is contacted when you explicitly request an action.</p>
            </div>
          )}

          <div className="my-1 border-t border-[var(--color-rule)] pt-1">
            {!privateUnlocked && (
              <button
                type="button"
                disabled={authBusy || networkMismatch}
                onClick={() => void unlock()}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-[var(--color-action)] hover:bg-[var(--color-paper-2)] disabled:opacity-50"
              >
                {authBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                {authBusy ? 'Confirming wallet…' : networkMismatch ? `Switch wallet to ${requiredNetworkName} first` : 'Confirm wallet'}
              </button>
            )}
            <button
              type="button"
              onClick={() => { setAccountMenuOpen(false); navigateWorkspace('/agent-access'); }}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold hover:bg-[var(--color-paper-2)]"
            >
              <KeyRound className="h-4 w-4" />
              Agent access
            </button>
            {privateUnlocked && (
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void lock()}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-[var(--color-ink-2)] hover:bg-[var(--color-paper-2)] disabled:opacity-50"
              >
                <Lock className="h-4 w-4" />
                Lock private workspace
              </button>
            )}
            <button
              type="button"
              disabled={busy || authBusy}
              onClick={() => void chooseAnotherWallet()}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold hover:bg-[var(--color-paper-2)] disabled:opacity-50"
            >
              {busy || authBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <WalletCards className="h-4 w-4" />}
              {busy ? 'Opening wallets…' : authBusy ? 'Confirming wallet…' : 'Choose another wallet…'}
            </button>
          </div>

          <button
            type="button"
            disabled={busy || authBusy}
            onClick={() => void signOutWorkspace()}
            className="mt-1 flex w-full items-center gap-2 rounded-xl border-t border-[var(--color-rule)] px-3 py-2.5 text-left text-sm font-semibold text-[var(--color-ink-2)] hover:bg-[var(--color-paper-2)] disabled:opacity-50"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>

          {displayedError && <div role="alert" className="mx-2 mt-1 rounded-xl border border-[var(--color-danger)] bg-[var(--color-paper-2)] px-3 py-2 text-sm text-[var(--color-danger)]">{displayedError}</div>}
        </div>
      </details>
    );
  }

  return (
    <button
      type="button"
      disabled={busy || authBusy}
      onClick={() => void signIn()}
      className="mst-action-secondary disabled:opacity-50"
    >
      {busy || authBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <WalletCards className="h-4 w-4 text-[var(--color-action)]" />}
      <span>{busy ? 'Opening wallets…' : authBusy ? 'Confirming…' : 'Connect wallet'}</span>
    </button>
  );
}
