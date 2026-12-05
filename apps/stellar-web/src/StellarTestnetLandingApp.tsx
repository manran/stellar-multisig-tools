import { ArrowRight, FlaskConical } from 'lucide-react';
import StellarHeader from './StellarHeader';
import { STELLAR_PUBLIC_DOCS_BASE } from '@multisig-tools/stellar-core/apiOrigins';
import { STELLAR_MAINNET_ORIGIN } from '@multisig-tools/stellar-core/deploymentOrigins';
import { stellarHref } from './workspaceNavigation';

const SANDBOX_HIGHLIGHTS = [
  ['Dedicated Testnet sandbox', 'Completely separate from Mainnet so your team can rehearse proposals, thresholds, and signers freely.'],
  ['Full workflow parity', 'Test Classic payments, Treasury policy changes, Soroban contract authorizations, and Agent API integrations end to end.'],
  ['Zero Mainnet value', 'Experiment with Testnet XLM and issued assets without putting real funds on the line.'],
] as const;

export default function StellarTestnetLandingApp() {
  return (
    <div data-stellar-network="testnet" className="mst-page mst-testnet-page flex min-h-screen flex-col">
      <StellarHeader landing />

      <main className="mst-testnet-layout">
        <div>
          <div className="mst-environment-chip"><FlaskConical className="h-4 w-4" />Stellar Testnet</div>
          <h1 className="mst-display mst-display--compact mt-6">Test shared Stellar approvals safely.</h1>
          <p className="mst-lede mt-6">Run real multisig payments, Treasury changes, Soroban authorizations, and agent workflows on Stellar Testnet before going live on Mainnet.</p>
          <div className="mst-actions">
            <a href={stellarHref('/inbox')} className="mst-action-primary">Open Testnet workspace<ArrowRight className="h-4 w-4" /></a>
            <a href={stellarHref('/new')} className="mst-action-secondary">New test proposal</a>
          </div>
        </div>

        <section aria-label="Testnet sandbox highlights" className="mst-boundary-list">
          {SANDBOX_HIGHLIGHTS.map(([title, description]) => (
            <div key={title} className="mst-boundary-item">
              <h2>{title}</h2>
              <p>{description}</p>
            </div>
          ))}
        </section>
      </main>

      <footer className="mst-testnet-footer">
        <div className="mst-testnet-footer__inner">
          <a href={STELLAR_PUBLIC_DOCS_BASE}>Documentation</a>
          <a href={`${STELLAR_PUBLIC_DOCS_BASE}/developers`}>Developers</a>
          <a href={STELLAR_MAINNET_ORIGIN}>Mainnet</a>
          <span className="sm:ml-auto">Stellar Testnet sandbox</span>
        </div>
      </footer>
    </div>
  );
}
