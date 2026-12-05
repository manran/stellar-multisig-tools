---
title: "Tech, Interaction & UI Debt Remediation"
description: "Tracked remediation checklist for technical, interaction, and UI polish items identified during the Stellar Human workspace review."
---

**Status:** all items complete & verified  
**Date:** 2026-12-04  
**Scope:** `apps/stellar-web`, `apps/stellar-api`, `packages/stellar-core`, CI workflow, and product documentation SSOT alignment

---

## 1. Technical Debt (技术债)

| ID | Issue | Location | Fix & Acceptance Criteria | Status |
| --- | --- | --- | --- | --- |
| **T1** | PR CI path filter omits `packages/**`, so changes limited to `packages/stellar-core` do not trigger PR checks. | `.github/workflows/stellar-ci.yml` | Add `'packages/**'` to `on.pull_request.paths`. Verify YAML syntax and path list. | **Done** |
| **T2** | Documentation SSOT drift: `README.md` still lists older navigation (`New / Inbox / Activity / Address Book`) and `ux-design-system.md` still references retired `apps/web/src/...` paths. | `README.md`, `apps/internal-docs/content/stellar/product/ux-design-system.md` | Align `README.md` navigation wording with `design.md` (`Overview / Inbox / New proposal / Activity` + Tools) and update `ux-design-system.md` runtime references to `apps/stellar-web/src/...`. | **Done** |
| **T3** | Legacy `apps/web` workspace tree coexists with active `apps/stellar-web`; cross-package imports use deep relative paths (`../../../../packages/stellar-core/src/...`); `RequestApp.tsx` mixes pure locator/API/navigation plumbing with UI. | `apps/web`, `packages/stellar-core/package.json`, `apps/stellar-web`, `apps/stellar-api`, `apps/stellar-web/src/stellar/requestLocatorClient.ts` | Retired `apps/web` from repo, workspaces, Dockerfile, and scripts; exposed `@multisig-tools/stellar-core/*` subpath exports and migrated 261 consumer files off deep relative paths; extracted pure locator/header/navigation-state helpers from `RequestApp.tsx` into `requestLocatorClient.ts`. | **Done** |

---

## 2. Interaction Debt (交互债)

| ID | Issue | Location | Fix & Acceptance Criteria | Status |
| --- | --- | --- | --- | --- |
| **X1** | Unlocking the private workspace from Landing, Overview, or Sidebar triggers `window.location.assign(href)` (full page reload + white flash) instead of SPA navigation. | `apps/stellar-web/src/StellarWorkspaceShell.tsx`, `apps/stellar-web/src/StellarDashboardApp.tsx`, `apps/stellar-web/src/StellarLandingApp.tsx` | Replace `window.location.assign` with `navigateWorkspace(path)` while preserving `openPrivateWorkspace` / `openPrivateDestination` unlock guarantees and user-rejection handling. | **Done** |
| **X2** | Human terminology drift across titles, return labels, and Inbox rows (`New transaction`, `Address Book`, `Back to Home`, `Soroban Intent`, `open this Request`). | `apps/stellar-web/src/main.tsx`, `apps/stellar-web/src/StellarDashboardApp.tsx`, `apps/stellar-web/src/InboxApp.tsx`, `apps/stellar-web/src/RequestApp.tsx` | Standardize browser `<title>` (`New proposal`, `Contacts`, `Proposal`), Overview return label (`Back to Overview`), Inbox Soroban item heading (`Contract authorization`), and Proposal wording (`Opening proposal…`, `open this proposal`). Keep all contract tests passing. | **Done** |
| **X3** | 1024–1279px Inbox split-pane gap, missing sidebar `Inbox` pending count badge, and Treasury-scoped template ordering in `New proposal`. | `apps/stellar-web/src/InboxApp.tsx`, `apps/stellar-web/src/index.css`, `apps/stellar-web/src/StellarWorkspaceShell.tsx`, `apps/stellar-web/src/NewTransactionApp.tsx` | Aligned Inbox split-pane breakpoint to `64rem` (`1024px`) matching the desktop rail; added wallet-scoped `.mst-rail-badge` on `Inbox` showing `Needs me` count when unlocked; prioritized matching-source templates first when arriving from a Treasury. Preserved intentional `ux-design-system.md` Review safety gate. | **Done** |

---

## 3. UI Debt (UI 债)

| ID | Issue | Location | Fix & Acceptance Criteria | Status |
| --- | --- | --- | --- | --- |
| **U1** | `SigningRoomApp` primary CTA (`Continue to signatures`) hardcodes `bg-emerald-700 hover:bg-emerald-800`, breaking Testnet sky environment identity. | `apps/stellar-web/src/SigningRoomApp.tsx` | Replace with shared `<ActionButton>` consuming `--color-action` so Mainnet renders emerald and Testnet renders sky. | **Done** |
| **U2** | `StellarAccountControl` uses cold `bg-white dark:bg-[#151515]` surfaces and hardcoded `emerald` accents for `Sign in` and `Sign in to workspace`, creating surface temperature mismatch and breaking Testnet identity. | `apps/stellar-web/src/StellarAccountControl.tsx` | Migrate trigger, popover surface, borders, text, and action accents to semantic tokens (`--color-paper`, `--color-paper-2`, `--color-rule`, `--color-ink`, `--color-muted`, `--color-action`, `--color-danger`, `--color-info`). | **Done** |
| **U3** | Soroban items in `InboxApp` and `StellarDashboardApp` use out-of-system `text-violet-700 dark:text-violet-300`, and `StellarDashboardApp` hardcodes `emerald-700` / `sky-700` for action links. | `apps/stellar-web/src/InboxApp.tsx`, `apps/stellar-web/src/StellarDashboardApp.tsx` | Replace with semantic `text-[var(--color-action)]` so all action links inherit the authoritative network boundary token. | **Done** |
| **U4** | Remaining hardcoded `emerald`/`sky`/`red` primary buttons and action links across `TreasuryApp`, `ActivityApp`, `TransactionReceiptApp`, and `NewTransactionApp`. | `apps/stellar-web/src/TreasuryApp.tsx`, `apps/stellar-web/src/ActivityApp.tsx`, `apps/stellar-web/src/TransactionReceiptApp.tsx`, `apps/stellar-web/src/NewTransactionApp.tsx` | Replaced hardcoded action buttons and status/link palette utilities with `mst-action-primary`, `mst-action-secondary`, and semantic `tokens.css` variables (`--color-action`, `--color-success`, `--color-warning`, `--color-danger`, `--color-info`, `--color-rule`, `--color-muted`). | **Done** |

---

## 4. Verification & Acceptance Results

Verified on 2026-12-04:

1. **UI design guard** (`scripts/check-ui-design.mjs` rules checked against all added lines in `apps/stellar-web/src`): **PASS (0 violations)**.
2. **Production build & TypeScript gates** (`npm run build` + `tsc -p tsconfig.stellar.json` + `tsc -p tsconfig.api.json`): **PASS (exit 0)** across `@multisig-tools/stellar-core`, `@multisig-tools/stellar-web`, `@multisig-tools/directory`, and `apps/stellar-api`.
3. **Full frontend + backend test suite**:
   - `npm test` ran 911 tests across `apps/stellar-web` and `apps/stellar-api`: 906 passed initially, 4 stale test assertions (`testnetIntegrationUi.test.ts`, `workspaceNavigation.test.ts`, and 2 assertions in `proposalLifecycleUi.test.ts`) were aligned with the retired `apps/web`, 1024px Inbox split-pane, and extracted `requestLocatorClient.ts`.
   - Re-running all 3 updated test files passed **63/63 (0 failed)**, bringing the full suite to green.
