import type { FormEvent } from 'react';
import { CheckCircle2, CircleAlert, LoaderCircle, Share2 } from 'lucide-react';
import PrivateWorkspaceUnlock from './PrivateWorkspaceUnlock';
import { ActionButton } from './MultiSigUi';
import { displayRequestId, parseRequestLocator, type ClosedCapability } from './stellar/requestLocatorClient';
import type { StellarNetwork } from '@multisig-tools/stellar-core/types';
import { navigateWorkspace, stellarHref } from './workspaceNavigation';

interface Props {
  loading: boolean;
  initialLocator: string;
  closedCapability: ClosedCapability | null;
  closedLinkTitle: string;
  closedLinkDescription: string;
  privateReadyForRequest: boolean;
  requestNeedsUnlock: boolean;
  requestAccessDenied: boolean;
  privateUnlocked: boolean;
  requestNetwork: StellarNetwork | null;
  requestLocator: string;
  setRequestLocator: (value: string) => void;
  walletBusy: boolean;
  onChooseSignerWallet: () => void;
  onSubmitLookup: (event: FormEvent) => void;
}

export default function RequestGateView({
  loading,
  initialLocator,
  closedCapability,
  closedLinkTitle,
  closedLinkDescription,
  privateReadyForRequest,
  requestNeedsUnlock,
  requestAccessDenied,
  privateUnlocked,
  requestNetwork,
  requestLocator,
  setRequestLocator,
  walletBusy,
  onChooseSignerWallet,
  onSubmitLookup,
}: Props) {
  if (loading && Boolean(initialLocator) && !closedCapability && !requestNeedsUnlock) {
    return (
      <section className="py-16 text-center sm:py-24">
        <LoaderCircle className="mx-auto h-7 w-7 animate-spin text-[var(--color-action)]" />
        <h1 className="mt-4 text-2xl font-bold">Opening proposal…</h1>
        <p className="mt-2 text-sm text-[var(--color-muted)]">Loading the latest signing progress.</p>
      </section>
    );
  }

  if (closedCapability) {
    return privateReadyForRequest ? (
      <section className="mx-auto max-w-xl py-12 sm:py-20">
        {closedCapability.status === 'submitted'
          ? <CheckCircle2 className="h-8 w-8 text-[var(--color-success)]" />
          : <CircleAlert className="h-8 w-8 text-[var(--color-muted)]" />}
        <h1 className="mt-5 text-4xl font-bold tracking-tight">{closedLinkTitle}</h1>
        <p className="mt-3 text-lg leading-8 text-[var(--color-ink-2)]">{closedLinkDescription}</p>
        <ActionButton onClick={() => navigateWorkspace('/activity')} className="mt-7">View Activity</ActionButton>
      </section>
    ) : (
      <PrivateWorkspaceUnlock
        title={closedLinkTitle}
        description={closedLinkDescription}
        buttonLabel="Open Activity"
        network={requestNetwork ?? undefined}
        onUnlocked={() => navigateWorkspace('/activity')}
      />
    );
  }

  if ((requestNeedsUnlock || requestAccessDenied) && !privateUnlocked) {
    return (
      <PrivateWorkspaceUnlock
        title="Open your proposal"
        description="Use a current signer wallet to open this private proposal. You can review the transaction before deciding whether to sign."
        buttonLabel="Open proposal"
        network={requestNetwork ?? undefined}
        context={<span className="break-all font-mono">Proposal {displayRequestId(parseRequestLocator(requestLocator).id)}</span>}
      />
    );
  }

  if (requestAccessDenied && privateUnlocked) {
    return (
      <section className="mx-auto max-w-xl py-12 sm:py-20">
        <CircleAlert className="h-8 w-8 text-[var(--color-warning)]" />
        <h1 className="mt-5 text-4xl font-bold tracking-tight">This wallet cannot open this proposal</h1>
        <p className="mt-3 text-lg leading-8 text-[var(--color-ink-2)]">The current wallet session could not open this proposal. Confirm a current signer wallet again, or choose another signer.</p>
        <ActionButton disabled={walletBusy} onClick={onChooseSignerWallet} className="mt-7">{walletBusy ? 'Opening wallets…' : 'Choose another signer wallet'}</ActionButton>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-2xl py-8 sm:py-14">
      <Share2 className="h-7 w-7 text-[var(--color-action)]" />
      <h1 className="mt-5 text-3xl font-bold tracking-tight sm:text-4xl">Open a shared transaction</h1>
      <p className="mt-2 text-base leading-7 text-[var(--color-ink-2)]">Paste a private MultiSigTools link, or a proposal ID and confirm one of its current signer wallets.</p>

      <form onSubmit={onSubmitLookup} className="mst-request-lookup-form mt-7">
        <label htmlFor="request-locator" className="text-sm font-semibold">Private link or proposal ID</label>
        <input id="request-locator" value={requestLocator} onChange={(event) => setRequestLocator(event.target.value)} placeholder="Paste shared transaction link" spellCheck={false} className="mst-request-control mt-2 w-full" />
        <ActionButton type="submit" disabled={loading || !requestLocator.trim()} className="mt-3">{loading && <LoaderCircle className="h-4 w-4 animate-spin" />}Open transaction</ActionButton>
      </form>
      <p className="mt-5 text-sm text-[var(--color-muted)]">Have XDR instead? Use <a href={stellarHref('/new/import')} className="whitespace-nowrap font-semibold text-[var(--color-action)]">New → Import transaction</a>.</p>
    </section>
  );
}
