# Data model (proposed)

All timestamps are UTC ISO-8601 / Unix milliseconds with explicit source timezone recorded where relevant. IDs are opaque. Do not store visitor IPs or full query strings by default.

## Core entities

### `workspace` (hosted phase)
- `id`, `display_name`, `created_at`, `plan_code` (nullable until billing exists), `status`.
- Hosted phase only. Workspace identity is not authorization by itself; membership is required.

### `membership`
- `workspace_id`, `user_id`, `role` (`owner`, `admin`, `analyst`, `viewer`), `created_at`.
- Composite unique key `(workspace_id, user_id)`.

### `site`
- `id`, `workspace_id`, `canonical_host`, `display_name`, `created_at`, `verification_status`, `retention_days`, `status`.
- Only a verified site owner/member can configure ingestion for the site.

### `import_batch`
- `id`, `site_id`, `source_kind`, `source_schema_version`, `parser_version`, `file_sha256`, `started_at`, `completed_at`, `rows_seen`, `rows_accepted`, `rows_rejected`, `timezone_assumption`, `status`.
- Raw file content is not stored by default. The checksum is for provenance and de-duplication; avoid exposing it as proof of source authenticity.

### `request_observation`
- `id`, `site_id`, `import_batch_id`, `observed_at`, `method`, `normalized_path`, `status_code`, `user_agent_claim`, `referer_host` (optional/minimized), `bytes_sent` (optional), `classification`, `confidence`, `evidence_type`, `ruleset_version`, `matched_signals_json`, `source_record_fingerprint`.
- Exclude IP, cookies, auth headers, query string and body by default.
- `user_agent_claim` is untrusted and must be length-capped and normalized.

### `audit_run`
- `id`, `site_id` (nullable local run), `target_origin`, `started_at`, `finished_at`, `tool_version`, `ruleset_version`, `config_json`, `status`, `summary_json`.

### `audit_finding`
- `id`, `audit_run_id`, `rule_id`, `severity`, `page_url`, `evidence_json`, `message`, `remediation`, `status`.
- Avoid persisting full extracted page content.

### `answer_observation` (future sampled testing)
- `id`, `site_id`, `observed_at`, `provider_product`, `model_label_as_reported`, `prompt_template_id`, `locale`, `run_method`, `result_hash`, `citation_url_present`, `evidence_url`, `sampling_notes`.
- Clearly sampled/manual; not proof of all answers or a global model state.

### `axp_representation` (future)
- `id`, `site_id`, `canonical_url`, `format`, `content_hash`, `generated_at`, `source_last_modified`, `transform_version`, `visibility_policy`, `status`.
- Content itself may live in object storage with lifecycle and access control; exclude private fields.

## Indexes and constraints

- Index `(site_id, observed_at)` and `(site_id, classification, observed_at)`.
- Import-batch idempotency: `(site_id, source_kind, file_sha256, parser_version)` with explicit policy on re-import.
- Every `audit_finding.audit_run_id` references a run.
- Tenant-scoped access uses server-side joins from principal -> membership -> workspace -> site; never rely on user-supplied `workspace_id` alone.
- Every retention cleanup operation is bounded, auditable, tested with dry-run and requires a separately approved production action.

## Data lifecycle

1. Local import parses rows and writes normalized event records to local output or a database only when explicitly configured.
2. Hosted phase stores provenance and minimized normalized observations.
3. Aggregates may be recomputed from retained observations; publish aggregation version.
4. Delete expired data according to tenant retention setting and contract; record deletion outcome without retaining the deleted content.
5. Export is available before deletion or account shutdown.
