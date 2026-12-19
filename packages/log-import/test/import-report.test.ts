import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { UA_RULESET_VERSION } from "@aitrafficgravity/core";
import { RequestObservationSchema } from "@aitrafficgravity/schemas";
import { describe, expect, it } from "vitest";
import {
  LOG_IMPORT_REPORT_SCHEMA_VERSION,
  buildLogImportPreview,
  formatLogImportJson,
  formatLogImportMarkdown,
  formatLogImportNdjson,
} from "../src/index.js";

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

const NGINX_FIXTURE = resolve(
  import.meta.dirname,
  "../../../tests/fixtures/logs/nginx-combined.log",
);
const CF_FIXTURE = resolve(
  import.meta.dirname,
  "../../../tests/fixtures/logs/cloudflare-http.jsonl",
);

describe("buildLogImportPreview and formatters", () => {
  it("parses, classifies, summarizes, and exports nginx-combined.log with zero PII leakage", () => {
    const raw = readFileSync(NGINX_FIXTURE, "utf8");
    const report = buildLogImportPreview(raw, {
      sourceKind: "nginx_combined",
      batchId: "batch_preview_nginx",
      startedAt: "2026-12-19T12:00:00Z",
      completedAt: "2026-12-19T12:00:01Z",
      computeSha256: sha256,
    });

    expect(report.schemaVersion).toBe(LOG_IMPORT_REPORT_SCHEMA_VERSION);
    expect(report.evidenceCategory).toBe("crawler_request");
    expect(report.rulesetVersion).toBe(UA_RULESET_VERSION);
    expect(report.batch.rawContentRetained).toBe(false);
    expect(report.summary.totalObservations).toBe(6);
    expect(report.summary.byClassification.verified_provider_network).toBe(0);
    expect(report.summary.byConfidence.high).toBe(0);
    expect(report.summary.byClassification.generic_bot).toBe(3); // GenericSyntheticBot + ExampleSearchBot + SpoofedExampleSearchBot
    expect(report.summary.byClassification.unknown).toBe(3);
    expect(report.summary.byStatusClass["2xx"]).toBe(5);
    expect(report.summary.byStatusClass["4xx"]).toBe(1);
    expect(report.summary.uniqueRefererHostCount).toBe(1);
    expect(report.rejections.length).toBe(2);

    const jsonText = formatLogImportJson(report);
    const mdText = formatLogImportMarkdown(report);
    const ndjsonText = formatLogImportNdjson(report.observations);

    expect(jsonText).toBe(formatLogImportJson(report));
    expect(mdText).toContain("# AITrafficGravity Log Import Preview");
    expect(mdText).toContain("Raw content retained");
    expect(mdText).toContain("Rejected Lines (PII-free diagnostics)");

    const ndjsonLines = ndjsonText.trim().split("\n");
    expect(ndjsonLines.length).toBe(6);
    for (const line of ndjsonLines) {
      expect(() => RequestObservationSchema.parse(JSON.parse(line))).not.toThrow();
    }

    for (const text of [jsonText, mdText, ndjsonText]) {
      expect(text).not.toContain("192.0.2.10");
      expect(text).not.toContain("198.51.100.20");
      expect(text).not.toContain("utm_source=synthetic_drop_me");
    }
  });

  it("parses, classifies, and escapes Markdown safely for cloudflare-http.jsonl", () => {
    const raw = readFileSync(CF_FIXTURE, "utf8");
    const report = buildLogImportPreview(raw, {
      sourceKind: "cloudflare_http_jsonl",
      batchId: "batch_preview_cf",
      startedAt: "2026-12-19T12:00:00Z",
      completedAt: "2026-12-19T12:00:01Z",
      computeSha256: sha256,
    });

    expect(report.batch.rowsSeen).toBe(6);
    expect(report.batch.rowsAccepted).toBe(5);
    expect(report.batch.rowsRejected).toBe(1);
    expect(report.summary.byClassification.verified_provider_network).toBe(0);
    expect(report.summary.byConfidence.high).toBe(0);

    // Ensure untrusted paths with Markdown/HTML metacharacters are escaped in Markdown tables.
    const hostileLine = JSON.stringify({
      EdgeStartTimestamp: "2026-12-19T10:00:00Z",
      ClientRequestMethod: "GET",
      ClientRequestURI: "/<script>|bad`path",
      EdgeResponseStatus: 200,
      ClientRequestUserAgent: "GPTBot/1.4",
    });
    const hostileReport = buildLogImportPreview(hostileLine, {
      sourceKind: "cloudflare_http_jsonl",
      batchId: "batch_hostile",
      startedAt: "2026-12-19T12:00:00Z",
      completedAt: "2026-12-19T12:00:01Z",
      computeSha256: sha256,
    });
    expect(hostileReport.summary.byClassification.known_ua_pattern_unverified).toBe(1);
    expect(hostileReport.summary.byConfidence.low).toBe(1);
    expect(hostileReport.summary.byClassification.verified_provider_network).toBe(0);
    const hostileMd = formatLogImportMarkdown(hostileReport);
    expect(hostileMd).not.toContain("<script>");
    expect(hostileMd).toContain("&lt;script&gt;");
    expect(formatLogImportNdjson([])).toBe("");
  });
});
