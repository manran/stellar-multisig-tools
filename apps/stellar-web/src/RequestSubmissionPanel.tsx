import { ClipboardCopy, LoaderCircle, Send } from 'lucide-react';
import { ActionButton } from './MultiSigUi';
import SorobanEffectsDiffView from './SorobanEffectsDiffView';
import type { SigningRequestSnapshot } from '@multisig-tools/stellar-core/requestTypes';
import type { SorobanEffectsDiff } from '@multisig-tools/stellar-core/sorobanEffects';

interface Props {
  snapshot: SigningRequestSnapshot;
  executionAlreadyRoutedToMst: boolean;
  submissionEffectsDiff: SorobanEffectsDiff | null;
  submitArmed: boolean;
  setSubmitArmed: (armed: boolean) => void;
  mainnetConfirmed: boolean;
  setMainnetConfirmed: (confirmed: boolean) => void;
  submitting: boolean;
  copiedXdr: boolean;
  onCopyXdr: () => void;
  onSubmit: (acceptedEffectsDigest?: string) => void;
}

export default function RequestSubmissionPanel({
  snapshot,
  executionAlreadyRoutedToMst,
  submissionEffectsDiff,
  submitArmed,
  setSubmitArmed,
  mainnetConfirmed,
  setMainnetConfirmed,
  submitting,
  copiedXdr,
  onCopyXdr,
  onSubmit,
}: Props) {
  return (
    <section id="proposal-submission" tabIndex={-1} aria-label="Submission" className="scroll-mt-24 focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]">
      {snapshot.execution?.mode !== 'external' && !executionAlreadyRoutedToMst && (
        <>
          <h2 className="text-lg font-semibold">Choose how to submit</h2>
          <p className="mt-2 text-sm text-[var(--color-ink-2)]">Let MultiSigTools submit this authorized transaction, or copy the signed XDR to submit elsewhere.</p>
        </>
      )}
      {snapshot.execution?.mode === 'external' ? (
        <div className="mst-execution-note mt-4">
          <div className="font-semibold">Waiting for external execution</div>
          <p className="mt-1 leading-6 text-[var(--color-ink-2)]">{snapshot.execution.executor.label ?? snapshot.execution.executor.id} will re-check its business state and submit when its execution conditions are satisfied. MultiSigTools will not broadcast this transaction.</p>
        </div>
      ) : (
        <>
          {submissionEffectsDiff && <div className="mt-4"><SorobanEffectsDiffView diff={submissionEffectsDiff} /></div>}
          {submissionEffectsDiff?.requiresReauthorization ? (
            <div className="mt-4 rounded-xl border border-[var(--color-danger)] bg-[var(--color-paper-2)] p-4 text-sm">
              <div className="font-semibold text-[var(--color-danger)]">Submission stopped: contract effects changed structurally.</div>
              <p className="mt-1 leading-6 text-[var(--color-ink-2)]">The existing signatures cannot approve a different effect shape. Return to the original Soroban Intent, refresh authorization, and create a fresh Proposal.</p>
            </div>
          ) : !submitArmed && !executionAlreadyRoutedToMst ? (
            <div className="mst-execution-route-list mt-4">
              <button type="button" onClick={() => setSubmitArmed(true)} className="mst-execution-route-row">
                <span className="flex items-center gap-2 text-sm font-semibold"><Send className="h-4 w-4" />MultiSigTools submits</span>
                <span className="text-xs leading-5 text-[var(--color-muted)]">Re-check final conditions, then broadcast this exact authorized transaction through MultiSigTools.</span>
              </button>
              <button type="button" onClick={onCopyXdr} className="mst-execution-route-row">
                <span className="flex items-center gap-2 text-sm font-semibold"><ClipboardCopy className="h-4 w-4" />Handle outside MultiSigTools</span>
                <span className="text-xs leading-5 text-[var(--color-muted)]">Copy the fully authorized XDR for another wallet, CLI, service, or operator to submit. Copying is not handoff or submission evidence.</span>
                <span className="text-xs font-semibold text-[var(--color-action)]">{copiedXdr ? 'Authorized XDR copied' : 'Copy authorized XDR'}</span>
              </button>
            </div>
          ) : (
            <div className={`mt-4 rounded-xl border bg-[var(--color-paper-2)] p-4 ${snapshot.network === 'public' ? 'border-[var(--color-danger)]' : 'border-[var(--color-warning)]'}`}>
              <div className="text-sm font-semibold">Submit this transaction to Stellar {snapshot.network === 'public' ? 'Mainnet' : 'Testnet'}?</div>
              <p className="mt-1 text-sm text-[var(--color-ink-2)]">Once Stellar confirms it, this transaction cannot be withdrawn.</p>
              {submissionEffectsDiff?.requiresExplicitReview && <p className="mt-3 text-sm font-semibold text-[var(--color-danger)]">The final simulation found a material numeric change. Continuing accepts this exact effects digest; the server will simulate again before broadcast and stop if it changes again.</p>}
              {snapshot.network === 'public' && (
                <label className="mt-3 flex cursor-pointer items-start gap-3">
                  <input type="checkbox" checked={mainnetConfirmed} onChange={(event) => setMainnetConfirmed(event.target.checked)} className="mt-1" />
                  <span className="text-sm font-semibold">I intend to submit this transaction on Mainnet.</span>
                </label>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <ActionButton onClick={() => onSubmit(submissionEffectsDiff?.requiresExplicitReview ? submissionEffectsDiff.currentDigest : undefined)} disabled={submitting || (snapshot.network === 'public' && !mainnetConfirmed)} aria-busy={submitting}>
                  {submitting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  {submitting ? 'Checking and submitting…' : submissionEffectsDiff?.requiresExplicitReview ? 'Accept effects & submit' : 'Submit transaction'}
                </ActionButton>
                {!executionAlreadyRoutedToMst && (
                  <ActionButton variant="secondary" disabled={submitting} onClick={() => { setSubmitArmed(false); setMainnetConfirmed(false); }}>Choose another route</ActionButton>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
