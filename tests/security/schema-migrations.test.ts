import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

const MIGRATION_PATH = resolve(
  import.meta.dirname,
  "../../apps/api/migrations/0001_initial_schema.sql",
);
const SHA256_A = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function createMigratedDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  const sql = readFileSync(MIGRATION_PATH, "utf8");
  db.exec(sql);
  db.exec("PRAGMA foreign_keys = ON;");
  return db;
}

describe("0001_initial_schema.sql (D1/SQLite migration constraints)", () => {
  it("applies cleanly and omits IP/cookie/auth/query/body columns from request_observations", () => {
    const db = createMigratedDb();
    const columns = db.prepare("PRAGMA table_info(request_observations)").all() as Array<{
      name: string;
    }>;
    const names = columns.map((c) => c.name);
    for (const forbidden of [
      "ip",
      "client_ip",
      "remote_addr",
      "cookie",
      "authorization",
      "query_string",
      "body",
    ]) {
      expect(names).not.toContain(forbidden);
    }
    db.close();
  });

  it("enforces import_batch idempotency, raw_content_retained = 0, and ADR-003 UA CHECK", () => {
    const db = createMigratedDb();
    db.prepare("INSERT INTO workspaces (id, display_name, created_at) VALUES (?, ?, ?)").run(
      "ws_1",
      "Workspace One",
      "2026-12-19T12:00:00Z",
    );
    db.prepare(
      "INSERT INTO sites (id, workspace_id, canonical_host, display_name, created_at) VALUES (?, ?, ?, ?, ?)",
    ).run("site_1", "ws_1", "example.com", "Example", "2026-12-19T12:00:00Z");

    const insertBatch = db.prepare(
      `INSERT INTO import_batches
        (id, site_id, source_kind, source_schema_version, parser_version, file_sha256,
         started_at, rows_seen, rows_accepted, rows_rejected, timezone_assumption, raw_content_retained, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    // Valid batch succeeds.
    insertBatch.run(
      "batch_1",
      "site_1",
      "nginx_combined",
      "nginx-ngx_http_log_module-combined-1",
      "nginx-combined-1.0.0",
      SHA256_A,
      "2026-12-19T12:00:00Z",
      1,
      1,
      0,
      "explicit_offset_in_time_local",
      0,
      "completed",
    );

    // Duplicate idempotency tuple must fail.
    expect(() =>
      insertBatch.run(
        "batch_2",
        "site_1",
        "nginx_combined",
        "nginx-ngx_http_log_module-combined-1",
        "nginx-combined-1.0.0",
        SHA256_A,
        "2026-12-19T12:01:00Z",
        1,
        1,
        0,
        "explicit_offset_in_time_local",
        0,
        "completed",
      ),
    ).toThrow();

    // raw_content_retained = 1 must fail.
    expect(() =>
      insertBatch.run(
        "batch_raw",
        "site_1",
        "cloudflare_http_jsonl",
        "cloudflare-http_requests-1",
        "cloudflare-http-jsonl-1.0.0",
        SHA256_A,
        "2026-12-19T12:01:00Z",
        1,
        1,
        0,
        "UTC",
        1,
        "completed",
      ),
    ).toThrow();

    const insertObs = db.prepare(
      `INSERT INTO request_observations
        (id, site_id, import_batch_id, evidence_category, observed_at, method, normalized_path,
         status_code, classification, confidence, evidence_type, ruleset_version, source_record_fingerprint)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    // Valid unverified UA row succeeds.
    insertObs.run(
      "obs_ok",
      "site_1",
      "batch_1",
      "crawler_request",
      "2026-12-19T12:00:00Z",
      "GET",
      "/docs",
      200,
      "known_ua_pattern_unverified",
      "low",
      "user_agent_string",
      "ua-rules-1.0.0",
      SHA256_A,
    );

    // ADR-003: user_agent_string + verified_provider_network must fail at DB layer.
    expect(() =>
      insertObs.run(
        "obs_bad_class",
        "site_1",
        "batch_1",
        "crawler_request",
        "2026-12-19T12:00:00Z",
        "GET",
        "/docs",
        200,
        "verified_provider_network",
        "low",
        "user_agent_string",
        "ua-rules-1.0.0",
        SHA256_A,
      ),
    ).toThrow();

    // ADR-003: user_agent_string + high confidence must fail at DB layer.
    expect(() =>
      insertObs.run(
        "obs_bad_conf",
        "site_1",
        "batch_1",
        "crawler_request",
        "2026-12-19T12:00:00Z",
        "GET",
        "/docs",
        200,
        "known_ua_pattern_unverified",
        "high",
        "user_agent_string",
        "ua-rules-1.0.0",
        SHA256_A,
      ),
    ).toThrow();

    db.close();
  });
});
