---
title: "Refactor Functional Parity Template"
description: "Behavioral and security parity checklist for splitting large files and removing redundant defensive boilerplate."
---

**Status:** verified & accepted  
**Date:** 2026-12-05  
**Rule:** Delete redundant boilerplate boldly, preserve every security/concurrency invariant, and verify 100% parity via automated tests + build.

---

## 1. Frontend Deduplication & `RequestApp` Split

### Parity Invariants (Must Remain True)
- [x] **Wallet-scoped privacy**: Private Inbox summary and sidebar `Needs me` badge NEVER display data from a previously unlocked wallet or different network (`owner === loaded.owner` + `body.address === unlockedAddress && body.network === unlockedNetwork`).
- [x] **Abort on switch/unmount**: Switching wallets, locking, or unmounting aborts in-flight `/api/inbox` fetches.
- [x] **Error messaging**: Every failed async action surfaces `Error.message` when present and falls back to its existing human-readable message when not.
- [x] **Request Gate / Lookup**: Loading spinner, closed capability view, private unlock prompt, access-denied view, and manual locator lookup form behave identically.
- [x] **Request Submission**: Managed MST submission, external execution notice, Mainnet explicit checkbox confirmation, Soroban effects diff structural block / numeric explicit review, and `Copy authorized XDR` behave identically.
- [x] **Request Advanced Panel**: Request ID, Soroban origin, timestamps, signature counts, hash, `Copy XDR`, `Show QR` (`XdrQrCode`), inspector/authorization summaries, and manual signed XDR merge form behave identically.

### Refactor Results
1. `apps/stellar-web/src/stellar/errorMessage.ts` — shared `errorMessage(cause, fallback)` helper.
2. `apps/stellar-web/src/stellar/useWalletScopedInbox.ts` — shared wallet-scoped `/api/inbox` hook replacing duplicated fetch/abort/scoping boilerplate in `StellarWorkspaceShell.tsx` and `StellarDashboardApp.tsx`.
3. Split `apps/stellar-web/src/RequestApp.tsx` (1,198 LOC originally → 1,003 LOC):
   - `apps/stellar-web/src/stellar/requestLocatorClient.ts`
   - `apps/stellar-web/src/RequestSubmissionPanel.tsx`
   - `apps/stellar-web/src/RequestAdvancedPanel.tsx`

---

## 2. Backend `routes/request.ts` Split

### Parity Invariants (Must Remain True)
- [x] **Auth & Capability boundary**: `authorizeRequest` preserves `active` vs `history` purpose, live signer policy checks, capability secret verification, and Agent `read`/`write`/`sign` cumulative scope checks.
- [x] **Best-effort isolation**: Activity recording, managed lease release, participant binding, and assigned-signer view marking never fail the primary request path.
- [x] **HTTP contract**: `GET`, `POST`, `PATCH`, and `PUT` status codes, response payloads, headers (`Link`, `Idempotency-Key`), and error codes remain byte-for-byte compatible.

### Refactor Results
1. Extracted `apps/stellar-api/stellar/routes/requestRouteContext.ts` (648 LOC: auth, error mapping, best-effort side-effects, private note/commitment parsers, coordination & Agent task projection).
2. Slimmed `apps/stellar-api/stellar/routes/request.ts` from 1,445 LOC → 932 LOC (focused on `GET`, `POST`, `PATCH`, `PUT`).

---

## 3. Acceptance Gates

- [x] `scripts/check-ui-design.mjs` rules: **0 violations** across all modified and newly extracted UI components.
- [x] `npm run build` (`stellar-core`, `tsconfig.stellar.json`, `tsconfig.api.json`, `stellar-web`, `directory`): **PASS (exit 0)**.
- [x] Contract & service tests: **107/107** UI/UX/Soroban contract tests passed + **49/49** backend request/access/agent/integration tests passed.
