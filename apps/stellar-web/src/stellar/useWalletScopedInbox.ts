import { useEffect, useMemo, useState } from 'react';
import { inboxViewerActionNeedsAction } from '@multisig-tools/stellar-core/inboxPresentation';
import type { InboxActionCounts, InboxRequestSnapshot } from '@multisig-tools/stellar-core/inboxPresentation';
import type { InboxSorobanIntentSnapshot } from '@multisig-tools/stellar-core/sorobanIntentApiTypes';
import type { StellarNetwork } from '@multisig-tools/stellar-core/types';
import { inboxHasFailedSignerEmail } from './inboxSenderProgress';

interface InboxApiPayload {
  address?: string;
  network?: StellarNetwork;
  pending_count?: number;
  action_counts?: InboxActionCounts;
  requests?: InboxRequestSnapshot[];
  intents?: InboxSorobanIntentSnapshot[];
}

export interface WalletScopedInboxSummary {
  pendingCount: number;
  actionCounts: InboxActionCounts;
  requests: InboxRequestSnapshot[];
  intents: InboxSorobanIntentSnapshot[];
}

export function useWalletScopedInbox(
  privateUnlocked: boolean,
  unlockedAddress: string,
  unlockedNetwork: StellarNetwork | null,
) {
  const owner = privateUnlocked && unlockedAddress && unlockedNetwork
    ? `${unlockedNetwork}:${unlockedAddress}`
    : '';
  const [loaded, setLoaded] = useState<{ owner: string; summary: WalletScopedInboxSummary } | null>(null);
  // Never render a previous wallet's private Inbox summary, even briefly.
  const summary = owner && loaded?.owner === owner ? loaded.summary : null;

  useEffect(() => {
    if (!owner || !unlockedAddress || !unlockedNetwork) {
      setLoaded(null);
      return;
    }
    const controller = new AbortController();
    void fetch('/api/inbox', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => (response.ok ? await response.json() as InboxApiPayload : null))
      .then((body) => {
        if (controller.signal.aborted) return;
        if (
          body?.address === unlockedAddress
          && body.network === unlockedNetwork
          && typeof body.pending_count === 'number'
          && body.action_counts
          && typeof body.action_counts.actionRequired === 'number'
          && Array.isArray(body.requests)
        ) {
          setLoaded({
            owner,
            summary: {
              pendingCount: body.pending_count,
              actionCounts: body.action_counts,
              requests: body.requests,
              intents: Array.isArray(body.intents) ? body.intents : [],
            },
          });
        } else {
          setLoaded(null);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoaded(null);
      });
    return () => controller.abort();
  }, [owner, unlockedAddress, unlockedNetwork]);

  const failedEmails = useMemo(() => new Set(
    (summary?.requests ?? [])
      .filter((request) => inboxHasFailedSignerEmail(request, unlockedAddress))
      .map((request) => request.id),
  ), [summary, unlockedAddress]);

  const actionRequired = (summary?.actionCounts.actionRequired ?? 0) +
    (summary?.requests ?? []).filter((request) =>
      failedEmails.has(request.id) && !inboxViewerActionNeedsAction(request.viewerAction),
    ).length;

  return { summary, failedEmails, actionRequired };
}
