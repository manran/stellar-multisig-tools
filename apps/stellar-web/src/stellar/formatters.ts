import { Networks } from '@stellar/stellar-sdk';
import type { StellarNetwork } from '@multisig-tools/stellar-core/types';

export function shortAddress(address: string, head = 10, tail = 8): string {
  const minLength = head + tail + 4;
  return address.length <= minLength ? address : `${address.slice(0, head)}…${address.slice(-tail)}`;
}

export function displayRequestId(id: string): string {
  return id.match(/.{1,4}/g)?.join('-') ?? id;
}

export function stellarExpertTransactionUrl(hash: string, network: StellarNetwork): string {
  return `https://stellar.expert/explorer/${network === 'testnet' ? 'testnet' : 'public'}/tx/${encodeURIComponent(hash)}`;
}

export function initialSourceFromUrl(): string {
  return new URLSearchParams(window.location.search).get('source')?.trim().toUpperCase() ?? '';
}

export function networkPassphrase(network: StellarNetwork): string {
  return network === 'testnet' ? Networks.TESTNET : Networks.PUBLIC;
}

export function timelineDotClass(tone: 'neutral' | 'positive' | 'warning' | 'danger'): string {
  if (tone === 'positive') return 'bg-[var(--color-success)]';
  if (tone === 'warning') return 'bg-[var(--color-warning)]';
  if (tone === 'danger') return 'bg-[var(--color-danger)]';
  return 'bg-[var(--color-muted)]';
}

