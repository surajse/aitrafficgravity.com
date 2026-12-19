import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  RETENTION_COUNT_SQL,
  RETENTION_DELETE_BOUNDED_SQL,
  planRetentionCleanup,
  type RetentionCleanupSummary,
} from "../../apps/api/src/retention.js";

const MIGRATION_PATH = resolve(
  import.meta.dirname,
  "../../apps/api/migrations/0001_initial_schema.sql",
);
const SHA256_A = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function createMigratedDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(MIGRATION_PATH, "utf8"));
  db.exec("PRAGMA foreign_keys = ON;");
  return db;
}

function seedTwoTenants(db: DatabaseSync): void {
  const insWs = db.prepare(
    "INSERT INTO workspaces (id, display_name, created_at) VALUES (?, ?, ?)",
  );
  insWs.run("ws_a", "WS A", "2026-01-01T00:00:00Z");
  insWs.run("ws_b", "WS B", "2026-01-01T00:00:00Z");

  const insSite = db.prepare(
    "INSERT INTO sites (id, workspace_id, canonical_host, display_name, created_at, retention_days) VALUES (?, ?, ?, ?, ?, ?)",
  );
  insSite.run("site_a", "ws_a", "example.com", "Site A", "2026-01-01T00:00:00Z", 30);
  insSite.run("site_b", "ws_b", "example.org", "Site B", "2026-01-01T00:00:00Z", 30);

  const insBatch = db.prepare(
    `INSERT INTO import_batches
      (id, site_id, source_kind, source_schema_version, parser_version, file_sha256,
       started_at, rows_seen, rows_accepted, rows_rejected, timezone_assumption, raw_content_retained, status)
     VALUES (?, ?, 'nginx_combined', 'v1', 'p1', ?, '2026-01-01T00:00:00Z', 1, 1, 0, 'UTC', 0, 'completed')`,
  );
  insBatch.run("batch_a", "site_a", SHA256_A);
  insBatch.run("batch_b", "site_b", SHA256_A);

  const insObs = db.prepare(
    `INSERT INTO request_observations
      (id, site_id, import_batch_id, evidence_category, observed_at, method, normalized_path,
       status_code, classification, confidence, evidence_type, ruleset_version, source_record_fingerprint)
     VALUES (?, ?, ?, 'crawler_request', ?, 'GET', '/docs', 200, 'known_ua_pattern_unverified', 'low', 'user_agent_string', 'ua-rules-1.0.0', ?)`,
  );
  // 3 expired rows on site_a, 1 fresh row on site_a, 1 expired row on site_b (must stay untouched!)
  insObs.run("obs_a_old_1", "site_a", "batch_a", "2026-10-01T00:00:00.000Z", SHA256_A);
  insObs.run("obs_a_old_2", "site_a", "batch_a", "2026-10-02T00:00:00.000Z", SHA256_A);
  insObs.run("obs_a_old_3", "site_a", "batch_a", "2026-10-03T00:00:00.000Z", SHA256_A);
  insObs.run("obs_a_fresh", "site_a", "batch_a", "2026-12-10T00:00:00.000Z", SHA256_A);
  insObs.run("obs_b_old", "site_b", "batch_b", "2026-10-01T00:00:00.000Z", SHA256_A);
}

describe("retention cleanup and local backup/restore drill (node:sqlite)", () => {
  it("defaults to dry-run, deletes bounded tenant-scoped expired rows, and leaves other tenants/fresh rows intact", () => {
    const db = createMigratedDb();
    seedTwoTenants(db);

    const now = new Date("2026-12-19T00:00:00.000Z");
    const dryPlan = planRetentionCleanup({ siteId: "site_a", retentionDays: 30, now });
    expect(dryPlan.dryRun).toBe(true);
    expect(dryPlan.cutoffIso).toBe("2026-11-19T00:00:00.000Z");

    const countRow = db.prepare(RETENTION_COUNT_SQL).get(dryPlan.siteId, dryPlan.cutoffIso) as {
      count: number;
    };
    expect(countRow.count).toBe(3);

    // Dry-run leaves all 5 rows intact.
    const totalAfterDry = db
      .prepare("SELECT COUNT(*) AS count FROM request_observations")
      .get() as {
      count: number;
    };
    expect(totalAfterDry.count).toBe(5);

    // Execute bounded delete with maxRowsPerRun: 2 -> deletes only 2 oldest expired site_a rows.
    const deletePlan = planRetentionCleanup({
      siteId: "site_a",
      retentionDays: 30,
      now,
      dryRun: false,
      maxRowsPerRun: 2,
    });
    const result = db
      .prepare(RETENTION_DELETE_BOUNDED_SQL)
      .run(deletePlan.siteId, deletePlan.cutoffIso, deletePlan.maxRowsPerRun);

    const summary: RetentionCleanupSummary = {
      siteId: deletePlan.siteId,
      cutoffIso: deletePlan.cutoffIso,
      dryRun: false,
      candidatesCount: countRow.count,
      deletedCount: Number(result.changes),
      batchLimitReached: Number(result.changes) >= deletePlan.maxRowsPerRun,
    };
    expect(summary.deletedCount).toBe(2);
    expect(summary.batchLimitReached).toBe(true);

    const remainingIds = (
      db.prepare("SELECT id FROM request_observations ORDER BY id").all() as Array<{ id: string }>
    ).map((r) => r.id);
    expect(remainingIds).toEqual(["obs_a_fresh", "obs_a_old_3", "obs_b_old"]);

    db.close();
  });

  it("completes a clean local backup and restore drill with zero FK violations", () => {
    const source = createMigratedDb();
    seedTwoTenants(source);

    const wsRows = source
      .prepare("SELECT id, display_name, created_at FROM workspaces")
      .all() as Array<Record<string, string>>;
    const siteRows = source
      .prepare(
        "SELECT id, workspace_id, canonical_host, display_name, created_at, retention_days FROM sites",
      )
      .all() as Array<Record<string, string | number>>;
    const batchRows = source
      .prepare(
        `SELECT id, site_id, source_kind, source_schema_version, parser_version, file_sha256,
                started_at, rows_seen, rows_accepted, rows_rejected, timezone_assumption, raw_content_retained, status
         FROM import_batches`,
      )
      .all() as Array<Record<string, string | number>>;
    const obsRows = source
      .prepare(
        `SELECT id, site_id, import_batch_id, evidence_category, observed_at, method, normalized_path,
                status_code, classification, confidence, evidence_type, ruleset_version, source_record_fingerprint
         FROM request_observations`,
      )
      .all() as Array<Record<string, string | number>>;

    const restored = createMigratedDb();
    restored.exec("BEGIN");
    for (const r of wsRows) {
      restored
        .prepare("INSERT INTO workspaces (id, display_name, created_at) VALUES (?, ?, ?)")
        .run(r["id"] ?? "", r["display_name"] ?? "", r["created_at"] ?? "");
    }
    for (const r of siteRows) {
      restored
        .prepare(
          "INSERT INTO sites (id, workspace_id, canonical_host, display_name, created_at, retention_days) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(
          r["id"] ?? "",
          r["workspace_id"] ?? "",
          r["canonical_host"] ?? "",
          r["display_name"] ?? "",
          r["created_at"] ?? "",
          r["retention_days"] ?? 30,
        );
    }
    for (const r of batchRows) {
      restored
        .prepare(
          `INSERT INTO import_batches
            (id, site_id, source_kind, source_schema_version, parser_version, file_sha256,
             started_at, rows_seen, rows_accepted, rows_rejected, timezone_assumption, raw_content_retained, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          r["id"] ?? "",
          r["site_id"] ?? "",
          r["source_kind"] ?? "",
          r["source_schema_version"] ?? "",
          r["parser_version"] ?? "",
          r["file_sha256"] ?? "",
          r["started_at"] ?? "",
          r["rows_seen"] ?? 0,
          r["rows_accepted"] ?? 0,
          r["rows_rejected"] ?? 0,
          r["timezone_assumption"] ?? "",
          r["raw_content_retained"] ?? 0,
          r["status"] ?? "",
        );
    }
    for (const r of obsRows) {
      restored
        .prepare(
          `INSERT INTO request_observations
            (id, site_id, import_batch_id, evidence_category, observed_at, method, normalized_path,
             status_code, classification, confidence, evidence_type, ruleset_version, source_record_fingerprint)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          r["id"] ?? "",
          r["site_id"] ?? "",
          r["import_batch_id"] ?? "",
          r["evidence_category"] ?? "",
          r["observed_at"] ?? "",
          r["method"] ?? "",
          r["normalized_path"] ?? "",
          r["status_code"] ?? 200,
          r["classification"] ?? "",
          r["confidence"] ?? "",
          r["evidence_type"] ?? "",
          r["ruleset_version"] ?? "",
          r["source_record_fingerprint"] ?? "",
        );
    }
    restored.exec("COMMIT");

    expect(restored.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(
      (
        restored.prepare("SELECT COUNT(*) AS count FROM request_observations").get() as {
          count: number;
        }
      ).count,
    ).toBe(5);

    source.close();
    restored.close();
  });
});
