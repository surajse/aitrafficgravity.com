-- AITrafficGravity initial metadata/telemetry schema (T032)
-- Compatible with SQLite and Cloudflare D1 (metadata & bounded aggregates only; ADR-006, ADR-032).
-- Privacy baseline: NO visitor IP, cookies, authorization headers, query strings, or raw log bodies.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  plan_code TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deleted'))
);

CREATE TABLE IF NOT EXISTS memberships (
  workspace_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'analyst', 'viewer')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, user_id),
  FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sites (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  canonical_host TEXT NOT NULL,
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'failed')),
  retention_days INTEGER NOT NULL DEFAULT 30 CHECK (retention_days >= 1 AND retention_days <= 365),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'deleted')),
  UNIQUE (workspace_id, canonical_host),
  FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS import_batches (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('nginx_combined', 'apache_combined', 'cloudflare_http_jsonl', 'custom')),
  source_schema_version TEXT NOT NULL,
  parser_version TEXT NOT NULL,
  file_sha256 TEXT NOT NULL CHECK (length(file_sha256) = 64),
  started_at TEXT NOT NULL,
  completed_at TEXT,
  rows_seen INTEGER NOT NULL CHECK (rows_seen >= 0),
  rows_accepted INTEGER NOT NULL CHECK (rows_accepted >= 0),
  rows_rejected INTEGER NOT NULL CHECK (rows_rejected >= 0),
  timezone_assumption TEXT NOT NULL,
  raw_content_retained INTEGER NOT NULL DEFAULT 0 CHECK (raw_content_retained = 0),
  status TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'partial', 'failed')),
  CHECK (rows_accepted + rows_rejected <= rows_seen),
  UNIQUE (site_id, source_kind, file_sha256, parser_version),
  FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS request_observations (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  import_batch_id TEXT NOT NULL,
  evidence_category TEXT NOT NULL CHECK (evidence_category IN ('crawler_request', 'human_referral')),
  observed_at TEXT NOT NULL,
  method TEXT NOT NULL,
  normalized_path TEXT NOT NULL,
  status_code INTEGER NOT NULL CHECK (status_code >= 100 AND status_code <= 599),
  user_agent_claim TEXT,
  referer_host TEXT,
  bytes_sent INTEGER CHECK (bytes_sent IS NULL OR bytes_sent >= 0),
  classification TEXT NOT NULL CHECK (classification IN ('known_ua_pattern_unverified', 'verified_provider_network', 'generic_bot', 'human_or_unknown', 'unknown')),
  confidence TEXT NOT NULL CHECK (confidence IN ('none', 'low', 'medium', 'high')),
  evidence_type TEXT NOT NULL CHECK (evidence_type IN ('user_agent_string', 'provider_ip_range', 'reverse_dns_and_forward_confirm', 'http_referer', 'unknown')),
  ruleset_version TEXT NOT NULL,
  matched_signals_json TEXT NOT NULL DEFAULT '[]',
  source_record_fingerprint TEXT NOT NULL CHECK (length(source_record_fingerprint) = 64),
  -- ADR-003: User-Agent is spoofable and cannot establish verified identity or high confidence.
  CHECK (
    NOT (
      evidence_type = 'user_agent_string'
      AND (classification = 'verified_provider_network' OR confidence = 'high')
    )
  ),
  FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE CASCADE,
  FOREIGN KEY (import_batch_id) REFERENCES import_batches (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_request_observations_site_observed
  ON request_observations (site_id, observed_at);

CREATE INDEX IF NOT EXISTS idx_request_observations_site_class_observed
  ON request_observations (site_id, classification, observed_at);

CREATE TABLE IF NOT EXISTS audit_runs (
  id TEXT PRIMARY KEY,
  site_id TEXT,
  target_origin TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT NOT NULL,
  tool_version TEXT NOT NULL,
  ruleset_version TEXT NOT NULL,
  config_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('completed', 'partial', 'failed')),
  summary_json TEXT NOT NULL,
  FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS audit_findings (
  id TEXT PRIMARY KEY,
  audit_run_id TEXT NOT NULL,
  rule_id TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('info', 'low', 'medium', 'high', 'critical')),
  page_url TEXT NOT NULL,
  evidence_json TEXT NOT NULL,
  message TEXT NOT NULL,
  remediation TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved', 'ignored')),
  FOREIGN KEY (audit_run_id) REFERENCES audit_runs (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_audit_findings_run_id
  ON audit_findings (audit_run_id);
