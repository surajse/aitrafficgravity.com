# Migrations, Retention, and Backup/Restore Drill

> **Human-approval gate:** Production deletion, destructive migrations, or restoring over a live database requires **separate, explicit human approval** (`CONTINUE_WORKFLOW.md`). Never run live retention deletion with `dryRun: false` without approving the target environment, site, and cutoff timestamp.

## Initial Schema Migration

- File: `apps/api/migrations/0001_initial_schema.sql`
- Compatible with SQLite and Cloudflare D1 (metadata & bounded aggregates only; `ADR-006`, `ADR-032`).
- Privacy invariants:
  - `request_observations` omits IP, cookie, authorization, query-string, and body columns.
  - `import_batches` enforces `raw_content_retained = 0` and unique idempotency tuple `(site_id, source_kind, file_sha256, parser_version)`.
  - `CHECK` constraint enforces `ADR-003` (`user_agent_string` cannot store `verified_provider_network` or `high` confidence).

## Retention Cleanup Procedure

1. Plan with `planRetentionCleanup({ siteId, retentionDays, now, dryRun: true, maxRowsPerRun })` (`dryRun` defaults to `true`).
2. Run `RETENTION_COUNT_SQL` (`site_id`, `cutoffIso`) and record `candidatesCount`.
3. Only after human approval, execute `RETENTION_DELETE_BOUNDED_SQL` (`site_id`, `cutoffIso`, `maxRowsPerRun`).
4. Record `RetentionCleanupSummary` (`siteId`, `cutoffIso`, `dryRun`, `candidatesCount`, `deletedCount`, `batchLimitReached`) **without retaining deleted observation content**.

## Local Backup & Restore Drill (Verified via `tests/security/retention-restore.test.ts`)

1. Export minimized rows from the source DB (workspaces, memberships, sites, import_batches, request_observations, audit_runs, audit_findings).
2. Create a fresh empty database and apply `0001_initial_schema.sql`.
3. Restore exported rows inside a transaction with `PRAGMA foreign_keys = ON`.
4. Verify:
   - Exact row counts match source for every table.
   - Zero forbidden PII columns (`ip`, `client_ip`, `cookie`, `authorization`, `query_string`, `body`) exist.
   - `PRAGMA foreign_key_check` returns 0 violations.
