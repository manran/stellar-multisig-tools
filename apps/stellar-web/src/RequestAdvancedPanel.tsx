import type { FormEvent } from 'react';
import { ClipboardCopy, LoaderCircle, QrCode } from 'lucide-react';
import { ActionButton } from './MultiSigUi';
import TransactionAuthorizationResults from './TransactionAuthorizationResults';
import TransactionInspectorSummary from './TransactionInspectorSummary';
import XdrQrCode from './XdrQrCode';
import { displayRequestId } from './stellar/requestLocatorClient';
import type { SigningRequestSnapshot } from '@multisig-tools/stellar-core/requestTypes';
import type { TransactionAuthorizationStatus } from '@multisig-tools/stellar-core/transactionAuthorization';
import type { SourceAnalysis, TransactionReviewAuthorizationStatus } from '@multisig-tools/stellar-core/transactionReviewAnalysis';
import type { TransactionXdrInspection } from '@multisig-tools/stellar-core/transactionXdr';

interface Props {
  snapshot: SigningRequestSnapshot;
  inspection: TransactionXdrInspection;
  authorization: TransactionAuthorizationStatus | null;
  authorizationStatus: TransactionReviewAuthorizationStatus;
  sourceAnalyses: SourceAnalysis[];
  isDelegatedProposer: boolean;
  copiedXdr: boolean;
  showXdrQr: boolean;
  setShowXdrQr: (updater: (visible: boolean) => boolean) => void;
  signedXdr: string;
  setSignedXdr: (value: string) => void;
  contributing: boolean;
  onCopyXdr: () => void;
  onContribute: (event: FormEvent) => void;
}

export default function RequestAdvancedPanel({
  snapshot,
  inspection,
  authorization,
  authorizationStatus,
  sourceAnalyses,
  isDelegatedProposer,
  copiedXdr,
  showXdrQr,
  setShowXdrQr,
  signedXdr,
  setSignedXdr,
  contributing,
  onCopyXdr,
  onContribute,
}: Props) {
  return (
    <details className="group mst-advanced-panel">
      <summary className="cursor-pointer list-none text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]">
        <span className="flex items-center justify-between gap-4">
          <span>Advanced</span>
          <span className="text-sm font-normal opacity-55 group-open:hidden">Request id · XDR · Stellar authorization</span>
          <span className="hidden text-sm font-normal opacity-55 group-open:inline">Hide details</span>
        </span>
      </summary>
      <div className="mt-5 space-y-6 border-t border-[var(--color-rule)] pt-5">
        <div className="mst-request-advanced-facts">
          <div><span className="font-semibold">Request id:</span> <span className="break-all font-mono">{displayRequestId(snapshot.id)}</span></div>
          {snapshot.sorobanOrigin && <div className="mt-2"><span className="font-semibold">Soroban origin:</span> Intent <span className="font-mono">{displayRequestId(snapshot.sorobanOrigin.intentId)}</span> · plan revision {snapshot.sorobanOrigin.authorizationPlanRevision} · prepared {new Date(snapshot.sorobanOrigin.executionPreparedAt).toLocaleString()}</div>}
          <div className="mt-2">Created {new Date(snapshot.createdAt).toLocaleString()} · signing closes {new Date(snapshot.expiresAt).toLocaleString()}</div>
          <div className="mt-2">{snapshot.contributionCount} contribution{snapshot.contributionCount === 1 ? '' : 's'} · {snapshot.signatureCount} signature{snapshot.signatureCount === 1 ? '' : 's'}</div>
          <div className="mt-2 break-all font-mono opacity-60">{snapshot.transactionHash}</div>
          <div className="mt-3 flex flex-wrap gap-2">
            {!isDelegatedProposer && <ActionButton variant="secondary" size="sm" onClick={onCopyXdr}><ClipboardCopy className="h-3.5 w-3.5" />{copiedXdr ? 'XDR copied' : 'Copy XDR'}</ActionButton>}
            {snapshot.status === 'awaiting_signatures' && !isDelegatedProposer && <ActionButton variant="secondary" size="sm" aria-expanded={showXdrQr} onClick={() => setShowXdrQr((visible) => !visible)}><QrCode className="h-3.5 w-3.5" />{showXdrQr ? 'Hide QR' : 'Show QR'}</ActionButton>}
          </div>
          {snapshot.status === 'awaiting_signatures' && !isDelegatedProposer && showXdrQr && <div className="mt-4"><XdrQrCode xdr={snapshot.mergedXdr} /></div>}
        </div>

        <TransactionInspectorSummary inspection={inspection} status={authorizationStatus} />
        <TransactionAuthorizationResults inspection={inspection} authorization={authorization} sourceAnalyses={sourceAnalyses} />

        {snapshot.status === 'awaiting_signatures' && !isDelegatedProposer && (
          <div>
            <div className="text-sm font-semibold">Add a signed XDR manually</div>
            <p className="mt-1 text-sm opacity-65">Use this for a CLI, hardware signer, or another external signing tool.</p>
            <form onSubmit={onContribute} className="mt-3">
              <textarea value={signedXdr} onChange={(event) => setSignedXdr(event.target.value)} rows={6} spellCheck={false} placeholder="Signed XDR of this exact transaction..." className="mst-request-control w-full resize-y font-mono text-xs leading-5" />
              <ActionButton type="submit" disabled={contributing || !signedXdr.trim()} className="mt-3">{contributing && <LoaderCircle className="h-4 w-4 animate-spin" />}Add signed XDR</ActionButton>
            </form>
          </div>
        )}
      </div>
    </details>
  );
}
