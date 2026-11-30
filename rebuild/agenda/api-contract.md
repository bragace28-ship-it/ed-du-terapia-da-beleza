# Agenda API contract

- GET `/api/agenda/appointments?from=&to=&professional_id=&client_id=`: bounded range, validated ISO dates, timezone-aware.
- POST `/api/agenda/appointments`: transaction, server-computed service snapshots, conflict validation, idempotency.
- PATCH `/api/agenda/appointments/:id`: validate transition, recompute end time when services/time change, ignore same appointment in conflict checks.
- DELETE is not default: cancellation/status change preserves history.
- POST `/api/agenda/blocks`; PATCH/DELETE block endpoints with owner/admin authorization.
- POST `/api/agenda/appointments/:id/command`: idempotently create or return linked command.

All endpoints: structured JSON errors, request IDs, input validation, explicit auth, server-side authorization, SQL parameterization, time range limits, no client-controlled SQL/table names. Database writes return authoritative rows. UI updates only after successful response; failures preserve form state and show error code/message.

Conflict logic: exclude cancelled/canceled/cancelado/completed/no_show as business policy is confirmed; detect overlap using `existing.starts_at < proposed.ends_at AND existing.ends_at > proposed.starts_at`; check blocks and professional availability. Run checks inside transaction and enforce DB-level concurrency protection.
