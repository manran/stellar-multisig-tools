import { ChevronDown, Globe2, KeyRound, LoaderCircle, Lock, LogOut, ShieldCheck, WalletCards } from 'lucide-react';
import { useAddressBook } from './AddressBookContext';
import { useStellarWallet } from './StellarWalletContext';
import { fixedClientStellarDeploymentNetwork } from '@multisig-tools/stellar-core/deploymentNetwork';
import type { StellarNetwork } from '@multisig-tools/stellar-core/types';
import type { WalletNetworkSource } from './stellar/walletKit';
import { navigateWorkspace } from './workspaceNavigation';

function shortAddress(address: string) {
  return address.length <= 12 ? address : `${address.slice(0, 4)}…${address.slice(-3)}`;
}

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
    busy,
    error,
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
    await connect();
  }

  async function signOutWorkspace() {
    await signOut();
  }

  if (address) {
    const alias = labelFor(address, 'signer');
    const networkMismatch = fixedDeploymentNetwork && networkSource === 'wallet' && network !== fixedDeploymentNetwork;
    const networkLabel = fixedDeploymentNetwork
      ? networkMismatch
        ? `${network === 'testnet' ? 'Testnet' : 'Mainnet'} · ${fixedDeploymentNetwork === 'testnet' ? 'Testnet' : 'Mainnet'} required`
        : fixedDeploymentNetwork === 'testnet' ? 'Testnet' : ''
      : visibleNetworkLabel(network, networkSource);
    const networkTextClass = network === 'testnet' ? 'text-[var(--color-info)]' : 'text-[var(--color-muted)]';

    return (
      <details
        open={accountMenuOpen}
        onToggle={(event) => setAccountMenuOpen(event.currentTarget.open)}
        className="group relative"
      >
        <summary
          title={`${alias ? `${alias} · ` : ''}${address}${networkLabel ? ` · ${networkLabel}` : ''}`}
          className="flex cursor-pointer list-none items-center gap-2 rounded-xl border border-[var(--color-rule)] bg-[var(--color-paper)] px-3 py-2.5 text-sm font-semibold text-[var(--color-ink)] shadow-sm transition hover:bg-[var(--color-paper-2)] sm:px-3.5"
        >
          <span className="max-w-[7rem] truncate sm:max-w-[11rem]">{alias || shortAddress(address)}</span>
          {networkLabel && <span className={`hidden text-xs font-semibold sm:inline ${networkTextClass}`}>{networkLabel}</span>}
          <ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" />
        </summary>

        <div className="absolute right-0 z-50 mt-2 w-[min(21rem,calc(100vw-1rem))] rounded-2xl border border-[var(--color-rule)] bg-[var(--color-paper)] p-2 text-[var(--color-ink)] shadow-xl">
          <div className="px-3 py-2">
            <div className="flex items-center justify-between gap-3">
              <div className="text-sm font-semibold">{alias || (networkSource === 'application' ? 'Selected hardware wallet' : 'Selected wallet')}</div>
              {networkLabel && <span className={`text-xs font-semibold ${networkTextClass}`}>{networkLabel}</span>}
            </div>
            <div className="mt-1 break-all font-mono text-xs text-[var(--color-muted)]">{address}</div>
          </div>

          {networkSource === 'application' && network && !fixedDeploymentNetwork && (
            <div className="my-1 border-t border-[var(--color-rule)] px-3 py-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--color-muted)]"><Globe2 className="h-3.5 w-3.5" />Hardware wallet network</div>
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
              <p className="mt-2 text-xs leading-5 text-[var(--color-muted)]">Ledger and Trezor use the selected MultiSig Tools network context; the device itself does not have a Stellar network setting. This hardware address stays selected after unplugging until you choose another wallet or sign out; the device is contacted only when an action needs it.</p>
            </div>
          )}

          <div className="my-1 border-t border-[var(--color-rule)] pt-1">
            {!privateUnlocked && (
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void unlock()}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-[var(--color-action)] hover:bg-[var(--color-paper-2)] disabled:opacity-50"
              >
                {authBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                {authBusy ? 'Confirming wallet…' : 'Sign in to workspace'}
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

          {error && <div className="mx-2 mt-1 rounded-xl border border-[var(--color-danger)] bg-[var(--color-paper-2)] px-3 py-2 text-sm text-[var(--color-danger)]">{error}</div>}
        </div>
      </details>
    );
  }

  return (
    <button
      type="button"
      disabled={busy || authBusy}
      onClick={() => void signIn()}
      className="flex items-center gap-2 rounded-xl border border-[var(--color-rule)] bg-[var(--color-paper)] px-3 py-2.5 text-sm font-semibold text-[var(--color-ink)] shadow-sm transition hover:border-[var(--color-action)] hover:bg-[var(--color-paper-2)] disabled:opacity-50 sm:px-3.5"
    >
      {busy || authBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4 text-[var(--color-action)]" />}
      <span>{busy ? 'Opening wallets…' : authBusy ? 'Confirming…' : 'Sign in'}</span>
    </button>
  );
}
