# Agenda acceptance & regression test plan

## CRUD
- Create with valid client/professional/service; expect 201 and persisted rows.
- Reload/list and confirm identical persisted record.
- Edit notes and verify reload.
- Change service/time; verify server recomputes duration/end.
- Cancel; verify history and no longer blocks slot per policy.

## Validation
- Missing/invalid IDs, inactive entities, invalid timestamps, end <= start, past-policy if configured.
- Client-side duration/price tampering ignored.
- Professional appointment overlap rejected; adjacent appointments allowed.
- Block overlap rejected; appointment overlapping a block rejected.
- Updating appointment does not self-conflict.
- Concurrent requests for same professional/slot: exactly one succeeds.

## Reliability
- API timeout and malformed response: readable error, preserve entered data.
- Network retry with same idempotency key: no duplicate.
- Auth expiry: explicit session handling.
- Empty, long-range and paginated list tests.
- Convert appointment to command twice: same command, no duplicates.

## Deployment
- Vercel preview branch build and API integration tests.
- Cloudflare Pages preview: asset loading, routing, `/api` proxy and origin configuration verified.
- Production rollout only after explicit acceptance; branch isolation retained.
