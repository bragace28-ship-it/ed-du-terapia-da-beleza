# Master MASTER — Final Homologation Gate

This branch is the controlled gate between local Master validation, Cloudflare preview testing and production.

## Immutable rules
- The approved V33 visual baseline and Master HTML lock remain untouched.
- Production deployment is blocked until the build, security policies, sandbox payments and all 86 browser E2E cases pass.
- The 86-item matrix is a test contract, not proof of completion.
- E2E evidence must identify the exact commit being promoted and the Cloudflare Pages preview URL.

## Gate order
1. Master syntax, approved visual lock and matrix validation.
2. Modal open/close, click bubbling, explicit button types and delegated action validation.
3. Agenda, Comandas, Checkout, Portal do Cliente and Financeiro save/edit/delete flows.
4. Neon schema, RLS, role isolation and transactional persistence tests.
5. Asaas/PagBank/Stripe sandbox payment, idempotency and webhook tests.
6. Google Calendar OAuth and event creation test.
7. Cloudflare Pages preview deployment for the candidate commit.
8. Execute all 86 E2E cases against that preview, each with evidence.
9. Verify the evidence manifest's tested SHA matches the exact release commit.
10. Promote that same commit to Cloudflare production and run smoke tests.

## E2E evidence contract

Production branch pushes run `scripts/e2e-release-gate.mjs` before any production Pages settings or deployment steps. It requires `test-results/e2e/manifest.json` with:
- `suite: "EDDU_86_E2E"`
- `tested_commit` equal to `GITHUB_SHA`
- `environment_url` pointing to the Cloudflare Pages preview
- `executed_at` as an ISO timestamp
- exactly 86 unique cases, IDs `001`–`086`, each status `passed` and each with a nonempty evidence reference

Missing, failed, duplicate, incomplete or wrong-commit evidence fails the workflow and prevents production deployment. A manually marked matrix or static QA result is not accepted as E2E evidence.

## Current status
- Build / canonical Master static QA: validated on PR CI; latest commits still under CI.
- Modal close and delegated action bubbling: corrected; regression checks added.
- Neon RLS: exact two-admin rules validated in isolated QA; production migration not applied.
- Smart Gateway config: Neon persistence and checkout enforcement implemented; end-to-end gateway sandbox remains unverified.
- Receivables/partial payments: transactional SQL and installment allocation validated in isolated QA; browser flow remains unverified.
- Card invoices: transaction creates invoice, linked payable and ledger; RLS and ledger isolation validated in isolated QA.
- Recurring payables: first occurrence persists in Neon; automatic future scheduling is not enabled.
- Edgard Neon Auth identity: provisioned and linked, but email remains unverified and no password credential exists.
- Cloudflare production: NOT DEPLOYED by this PR.
- 86 E2E: NOT EXECUTED; release remains blocked.
