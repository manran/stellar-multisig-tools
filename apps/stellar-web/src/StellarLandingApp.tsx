import { useState } from 'react';
import type { MouseEvent } from 'react';
import { ArrowRight, Bot, CheckCircle2, Inbox, KeyRound, RotateCcw, Send, ShieldCheck, UsersRound, Vault } from 'lucide-react';
import { ActionButton } from './MultiSigUi';
import StellarFooter from './StellarFooter';
import StellarHeader from './StellarHeader';
import { useStellarWallet } from './StellarWalletContext';
import { landingDemoScenarioForCycle } from './stellar/landingDemo';
import { isWalletUserRejected } from './stellar/walletKit';
import { navigateWorkspace, stellarHref } from './workspaceNavigation';

function InteractiveTreasuryApproval() {
  const [cycle, setCycle] = useState(0);
  const [sequenceSeed] = useState(() => Math.floor(Math.random() * 0x1_0000_0000));
  const [signedNames, setSignedNames] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const scenario = landingDemoScenarioForCycle(cycle, sequenceSeed);
  const required = 2;
  const quorumReached = signedNames.length >= required;
  const progressPercent = submitted ? 100 : Math.min(100, Math.round((signedNames.length / required) * 84));

  function toggleSigner(name: string) {
    if (submitted) return;
    setSignedNames((current) => {
      if (current.includes(name)) return current.filter((item) => item !== name);
      if (current.length >= required) return current;
      return [...current, name];
    });
  }

  function resetScenario(advance = false) {
    setSignedNames([]);
    setSubmitted(false);
    if (advance) setCycle((value) => value + 1);
  }

  const chipLabel = submitted
    ? 'Submitted'
    : quorumReached
      ? `${signedNames.length} of ${required} · Ready`
      : `${signedNames.length} of ${required} signed`;

  return (
    <div className="mst-interactive-demo" aria-label="Interactive 2-of-3 treasury approval walkthrough">
      <div className="mst-interactive-demo__head">
        <div className="min-w-0">
          <div className="text-xs font-bold uppercase tracking-wider text-[var(--color-muted)]">Interactive walkthrough</div>
          <div className="mt-1 truncate font-bold text-[var(--color-ink)]">{scenario.treasury}</div>
        </div>
        <span className="mst-interactive-demo__chip" data-ready={quorumReached || submitted ? 'true' : 'false'}>
          {submitted && <CheckCircle2 className="h-3.5 w-3.5" />}
          {chipLabel}
        </span>
      </div>

      <div className="mst-interactive-demo__body">
        <div className="text-xs font-semibold text-[var(--color-muted)]">Payment proposal · simulated</div>
        <div className="mt-1 flex items-end justify-between gap-4">
          <div className="mst-interactive-demo__amount whitespace-nowrap">{scenario.amount} {scenario.asset}</div>
          <Send className="mb-1 h-5 w-5 shrink-0 text-[var(--color-muted)]" />
        </div>
        <div className="mt-1.5 truncate text-sm text-[var(--color-ink-2)]">To {scenario.destination}</div>
      </div>

      <div className="mst-interactive-demo__signers">
        {scenario.signers.map((name) => {
          const signed = signedNames.includes(name);
          const disabled = submitted || (!signed && quorumReached);
          return (
            <button
              key={name}
              type="button"
              disabled={disabled}
              data-signed={signed ? 'true' : 'false'}
              onClick={() => toggleSigner(name)}
              className="mst-interactive-signer"
            >
              <span className="flex items-center gap-2.5">
                <span className="mst-interactive-signer__avatar">{name[0]}</span>
                <span className="font-semibold">{name}</span>
              </span>
              <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${signed ? 'text-[var(--color-success)]' : disabled ? 'text-[var(--color-muted)]' : 'text-[var(--color-action)]'}`}>
                {signed ? <><CheckCircle2 className="h-4 w-4" />Signed</> : disabled ? 'Not needed' : `Sign as ${name}`}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mst-tally-meter">
        <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--color-muted)]">
          <span>Prepared</span>
          <span className={quorumReached ? 'text-[var(--color-success)]' : ''}>Quorum matched</span>
          <span className={submitted ? 'text-[var(--color-success)]' : ''}>Stellar</span>
        </div>
        <div className="mst-tally-meter__track">
          <div className="mst-tally-meter__fill" style={{ width: `${progressPercent}%` }} />
        </div>
        <div className="mst-tally-meter__actions">
          {!submitted ? (
            <ActionButton
              size="sm"
              disabled={!quorumReached}
              onClick={() => setSubmitted(true)}
            >
              <Send className="h-3.5 w-3.5" />
              {quorumReached ? 'Submit to Stellar' : `Collect ${required - signedNames.length} more signature${required - signedNames.length === 1 ? '' : 's'}`}
            </ActionButton>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--color-success)]">
              <CheckCircle2 className="h-4 w-4" />Submitted to Stellar (simulated)
            </span>
          )}
          <button
            type="button"
            onClick={() => resetScenario(submitted)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-muted)] hover:text-[var(--color-ink)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {submitted ? 'Next example' : 'Reset'}
          </button>
        </div>
      </div>
    </div>
  );
}

function HumanAndAgentProof() {
  const [tab, setTab] = useState<'human' | 'agent'>('human');
  return (
    <div className="mst-landing-proof">
      <div className="mst-proof-panel">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--color-muted)]">Readable proposal</span>
          <span className="mst-tabular text-xs font-semibold text-[var(--color-success)]">2 of 3 approvals</span>
        </div>
        <div className="mt-4 text-lg font-bold text-[var(--color-ink)]">Send 25,000 USDC to Acme Operations</div>
        <p className="mt-2 text-sm leading-6 text-[var(--color-ink-2)]">
          Signers inspect the exact recipient, asset, memo, and on-chain signing threshold before adding a wallet signature. Final submission remains a separate, explicit step.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[var(--color-rule)] pt-4 text-xs">
          <div>
            <div className="text-[var(--color-muted)]">Signing rule</div>
            <div className="mst-tabular mt-1 font-semibold text-[var(--color-ink)]">Medium threshold · 2 of 3</div>
          </div>
          <div>
            <div className="text-[var(--color-muted)]">Execution boundary</div>
            <div className="mt-1 font-semibold text-[var(--color-ink)]">Sign ≠ Submit</div>
          </div>
        </div>
      </div>

      <div className="mst-proof-panel mst-proof-panel--code">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Evidence view" className="mst-proof-tabs">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'human'}
              onClick={() => setTab('human')}
              className="mst-proof-tab"
            >
              Human signers
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'agent'}
              onClick={() => setTab('agent')}
              className="mst-proof-tab"
            >
              <Bot className="mr-1 inline h-3.5 w-3.5" />Agents & CLI
            </button>
          </div>
          <span className="font-mono text-xs opacity-70">One Request core</span>
        </div>
        {tab === 'human' ? (
          <pre className="mst-proof-code">{`Source      GDX4…9K2P  (Operations Treasury)
Operation   Payment · 25,000.00 USDC
Recipient   GACM…4R8Q  (Acme Operations)
Policy      live Horizon check · 2 of 3 required
Evidence    exact XDR hash + verifiable signatures`}</pre>
        ) : (
          <pre className="mst-proof-code">{`POST https://api.multisig.tools/stellar/request
Authorization: Bearer msa_...   # scoped API actor, no key custody
Idempotency-Key: inv-2026-12-05

{ "network": "public", "xdr": "AAAAAgAAA..." }
# Agents propose or contribute; humans keep final Submit control.`}</pre>
        )}
      </div>
    </div>
  );
}

export default function StellarLandingApp() {
  const { sessionNetwork, privateUnlocked, authBusy, unlock } = useStellarWallet();
  const workspaceHref = stellarHref('');
  const effectiveNetwork = sessionNetwork ?? 'public';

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

  return (
    <div data-stellar-network={effectiveNetwork} className="mst-page">
      <StellarHeader landing />

      <main>
        <section className="mst-marketing-hero">
          <div>
            <div className="mst-kicker">Stellar multisig</div>
            <h1 className="mst-display mt-5">Share control.<br />Not custody.</h1>
            <p className="mst-lede mt-6">Create Stellar treasuries, prepare exact transactions, collect the approvals they require, and submit only when the on-chain signing rules are satisfied.</p>

            <div className="mst-actions">
              <a href={workspaceHref} onClick={(event) => void openPrivateDestination(event, '')} className="mst-action-primary">
                {authBusy ? 'Confirm in wallet…' : 'Open workspace'}<ArrowRight className="h-4 w-4" />
              </a>
              <a href={stellarHref('/demo')} className="mst-action-secondary">Try live demo</a>
            </div>

            <div className="mst-trust-line">
              <span><KeyRound className="h-4 w-4" />Keys stay in your wallet</span>
              <span><ShieldCheck className="h-4 w-4" />Signing rules stay on Stellar</span>
            </div>
          </div>

          <InteractiveTreasuryApproval />
        </section>

        <section className="mst-section">
          <div className="mst-section__inner">
            <header className="mst-section__intro">
              <div className="mst-kicker">Evidence over spectacle</div>
              <h2 className="mst-section__title">One shared authorization core for humans, wallets, and AI agents.</h2>
            </header>

            <HumanAndAgentProof />

            <div className="mst-sequence mt-10" aria-label="How MultiSig Tools works">
              {[
                ['01', 'Create shared control', 'Choose who can sign and how many approvals the Stellar account requires.'],
                ['02', 'Prepare the transaction', 'Build the payment or account-control change without moving funds yet.'],
                ['03', 'Review and sign', 'Every signer sees the exact transaction before adding a wallet signature.'],
                ['04', 'Submit to Stellar', 'Broadcast only after the current on-chain threshold and execution checks pass.'],
              ].map(([number, title, description]) => (
                <div key={number} className="mst-sequence__row">
                  <div className="mst-sequence__number">{number}</div>
                  <h3 className="mst-sequence__title">{title}</h3>
                  <p className="mst-sequence__copy">{description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mst-section mst-trust-band">
          <div className="mst-section__inner mst-trust-layout">
            <div>
              <div className="mst-kicker">Authority stays where it belongs</div>
              <h2 className="mst-section__title">Your keys stay in your wallet.</h2>
              <div className="mst-history-note mt-6">
                <strong>Why the linked-authority mark?</strong> Surviving Qin and Han tiger tallies — 虎符 — document an old authorization pattern: authority divided between holders, with a match required before an order could proceed. MultiSig Tools uses modern cryptographic signatures, not the ancient mechanism; the shared idea is that one holder alone need not be enough to act.
              </div>
            </div>

            <div className="mst-trust-copy">
              <p>MultiSig Tools does not hold treasury assets or private keys. Account signing rules live on Stellar.</p>
              <p>Private share links identify a transaction; they do not grant signing authority. Each signer can inspect the exact XDR before signing it.</p>

              <div className="mst-task-index mt-6">
                <div className="mst-task-row">
                  <Inbox className="mst-task-link__icon h-5 w-5" />
                  <span className="mst-task-link__title">Review and sign</span>
                  <span className="mst-task-link__copy">Open proposals that need your signature or attention.</span>
                  <a href={stellarHref('/inbox')} onClick={(event) => void openPrivateDestination(event, '/inbox')} className="mst-task-row__action">Open Inbox<ArrowRight className="h-4 w-4" /></a>
                </div>

                <div className="mst-task-row">
                  <Vault className="mst-task-link__icon h-5 w-5" />
                  <span className="mst-task-link__title">Create or manage a treasury</span>
                  <span className="mst-task-link__copy">Set shared control, inspect current signers, and prepare treasury work.</span>
                  <a href={stellarHref('/treasury')} className="mst-task-row__action">Open Treasury<ArrowRight className="h-4 w-4" /></a>
                </div>

                <div className="mst-task-row">
                  <UsersRound className="mst-task-link__icon h-5 w-5" />
                  <span className="mst-task-link__title">See the full flow</span>
                  <span className="mst-task-link__copy">Walk through a multisig proposal without putting real assets at risk.</span>
                  <a href={stellarHref('/demo')} className="mst-task-row__action">Open demo<ArrowRight className="h-4 w-4" /></a>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <StellarFooter />
    </div>
  );
}
