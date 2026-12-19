import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CLOUDFLARE_JSONL_FORMAT_METADATA,
  CLOUDFLARE_JSONL_PARSER_VERSION,
  PRE_CLASSIFICATION_NOTE,
  parseCloudflareJsonlLog,
} from "../src/index.js";

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

const BASE_OPTS = {
  batchId: "batch_cf_001",
  startedAt: "2026-12-19T12:00:00Z",
  completedAt: "2026-12-19T12:00:01Z",
  computeSha256: sha256,
};

const FIXTURE_PATH = resolve(
  import.meta.dirname,
  "../../../tests/fixtures/logs/cloudflare-http.jsonl",
);

describe("parseCloudflareJsonlLog", () => {
  it("parses the synthetic cloudflare-http.jsonl fixture with minimization and exact counts", () => {
    const raw = readFileSync(FIXTURE_PATH, "utf8");
    const result = parseCloudflareJsonlLog(raw, BASE_OPTS);

    expect(result.metadata).toEqual(CLOUDFLARE_JSONL_FORMAT_METADATA);
    expect(result.batch.sourceKind).toBe("cloudflare_http_jsonl");
    expect(result.batch.parserVersion).toBe(CLOUDFLARE_JSONL_PARSER_VERSION);
    expect(result.batch.rawContentRetained).toBe(false);
    expect(result.batch.status).toBe("completed");
    expect(result.batch.rowsSeen).toBe(6);
    expect(result.batch.rowsAccepted).toBe(5);
    expect(result.batch.rowsRejected).toBe(1);
    expect(result.rejectionsTruncated).toBe(false);
    expect(result.lineLimitReached).toBe(false);

    // Line 1: valid row with referer minimized and unknown metadata dropped.
    expect(result.observations[0]).toMatchObject({
      observedAt: "2026-12-19T10:00:00.000Z",
      method: "GET",
      normalizedPath: "/docs/getting-started",
      statusCode: 200,
      bytesSent: 4123,
      refererHost: "example.org",
      classification: "unknown",
      confidence: "none",
      evidenceType: "unknown",
    });
    expect(result.observations[0]?.limitations).toContain(PRE_CLASSIFICATION_NOTE);

    // Line 2: +05:30 converted to UTC and query string stripped.
    expect(result.observations[1]).toMatchObject({
      observedAt: "2026-12-19T10:00:05.000Z",
      normalizedPath: "/baseline",
      refererHost: null,
      bytesSent: 2048,
    });

    // Line 3: missing optional EdgeResponseBytes defaults to null.
    expect(result.observations[2]?.bytesSent).toBeNull();

    // Line 6: malformed JSON rejected without raw line echo.
    expect(result.rejections).toEqual([
      {
        lineNumber: 6,
        code: "invalid_json",
        reason: "Line is not valid JSON.",
      },
    ]);

    const serialized = JSON.stringify(result);
    for (const dropped of [
      "192.0.2.10",
      "198.51.100.20",
      "203.0.113.30",
      "session=synthetic_drop_me",
      "_synthetic_note",
      "UNVERIFIED PLACEHOLDER",
      "malformed_json",
    ]) {
      expect(serialized).not.toContain(dropped);
    }
  });

  it("is deterministic across repeated runs", () => {
    const raw = readFileSync(FIXTURE_PATH, "utf8");
    expect(parseCloudflareJsonlLog(raw, BASE_OPTS)).toEqual(
      parseCloudflareJsonlLog(raw, BASE_OPTS),
    );
  });

  it("supports RFC 3339 ms/ns, unix seconds, and unixnano timestamps and drops extra sensitive fields", () => {
    const lines = [
      JSON.stringify({
        EdgeStartTimestamp: "2026-12-19T10:00:00.123456789Z",
        ClientRequestMethod: "GET",
        ClientRequestURI: "/a#frag?token=drop_secret",
        EdgeResponseStatus: 200,
        ClientIP: "192.0.2.55",
        ClientRequestHeaders: { Cookie: "sid=drop_cookie", Authorization: "Bearer drop_tok" },
        ClientRequestReferer: "https://user:pw@Sub.Example.ORG:8443/path?x=1",
        ClientRequestUserAgent: "Bot\r\nName/1.0",
      }),
      JSON.stringify({
        EdgeStartTimestamp: 1797674400, // unix seconds: 2026-12-19T10:00:00.000Z
        ClientRequestMethod: "HEAD",
        ClientRequestURI: "/b",
        EdgeResponseStatus: 204,
      }),
      JSON.stringify({
        EdgeStartTimestamp: 1797674400000000000, // unixnano: 2026-12-19T10:00:00.000Z
        ClientRequestMethod: "GET",
        ClientRequestURI: "/c",
        EdgeResponseStatus: 200,
      }),
    ].join("\n");

    const result = parseCloudflareJsonlLog(`${lines}\n\n`, BASE_OPTS);
    expect(result.batch.rowsSeen).toBe(3);
    expect(result.batch.rowsAccepted).toBe(3);
    expect(result.observations[0]).toMatchObject({
      observedAt: "2026-12-19T10:00:00.123Z",
      normalizedPath: "/a",
      refererHost: "sub.example.org",
      userAgentClaim: "BotName/1.0",
    });
    expect(result.observations[1]?.observedAt).toBe("2026-12-19T10:00:00.000Z");
    expect(result.observations[2]?.observedAt).toBe("2026-12-19T10:00:00.000Z");

    const serialized = JSON.stringify(result);
    for (const secret of ["192.0.2.55", "drop_secret", "drop_cookie", "drop_tok", "user:pw"]) {
      expect(serialized).not.toContain(secret);
    }
  });

  it("rejects malformed JSON, non-objects, invalid/naive/calendar-invalid timestamps, bad fields, and oversized lines", () => {
    const lines = [
      "{not json",
      "[1,2,3]",
      JSON.stringify({
        EdgeStartTimestamp: "2026-12-19T10:00:00", // missing offset
        ClientRequestMethod: "GET",
        ClientRequestURI: "/a",
        EdgeResponseStatus: 200,
      }),
      JSON.stringify({
        EdgeStartTimestamp: "2026-02-30T10:00:00Z", // invalid calendar date
        ClientRequestMethod: "GET",
        ClientRequestURI: "/a",
        EdgeResponseStatus: 200,
      }),
      JSON.stringify({
        EdgeStartTimestamp: "2026-12-19T10:00:00Z",
        ClientRequestMethod: "get",
        ClientRequestURI: "/a",
        EdgeResponseStatus: 200,
      }),
      JSON.stringify({
        EdgeStartTimestamp: "2026-12-19T10:00:00Z",
        ClientRequestMethod: "GET",
        ClientRequestURI: "relative/no-slash",
        EdgeResponseStatus: 200,
      }),
      JSON.stringify({
        EdgeStartTimestamp: "2026-12-19T10:00:00Z",
        ClientRequestMethod: "GET",
        ClientRequestURI: "/a",
        EdgeResponseStatus: 999,
      }),
      JSON.stringify({
        EdgeStartTimestamp: "2026-12-19T10:00:00Z",
        ClientRequestMethod: "GET",
        ClientRequestURI: "/a",
        EdgeResponseStatus: 200,
        EdgeResponseBytes: -5,
      }),
      JSON.stringify({
        EdgeStartTimestamp: "2026-12-19T10:00:00Z",
        ClientRequestMethod: "GET",
        ClientRequestURI: `/${"x".repeat(300)}`,
        EdgeResponseStatus: 200,
      }),
    ].join("\n");

    const result = parseCloudflareJsonlLog(lines, { ...BASE_OPTS, maxLineLength: 200 });
    expect(result.batch.status).toBe("failed");
    expect(result.batch.rowsSeen).toBe(9);
    expect(result.batch.rowsAccepted).toBe(0);
    expect(result.batch.rowsRejected).toBe(9);
    expect(result.rejections.map((r) => r.code)).toEqual([
      "invalid_json",
      "invalid_record_type",
      "invalid_timestamp",
      "invalid_timestamp",
      "invalid_method",
      "invalid_uri",
      "invalid_status",
      "invalid_bytes",
      "line_too_long",
    ]);
  });

  it("enforces maxLines and caps long ClientRequestUserAgent strings", () => {
    const line1 = JSON.stringify({
      EdgeStartTimestamp: "2026-12-19T10:00:00Z",
      ClientRequestMethod: "GET",
      ClientRequestURI: "/one",
      EdgeResponseStatus: 200,
      ClientRequestUserAgent: "B".repeat(1200),
    });
    const line2 = JSON.stringify({
      EdgeStartTimestamp: "2026-12-19T10:00:01Z",
      ClientRequestMethod: "GET",
      ClientRequestURI: "/two",
      EdgeResponseStatus: 200,
    });

    const result = parseCloudflareJsonlLog(`${line1}\n${line2}`, {
      ...BASE_OPTS,
      maxLines: 1,
    });

    expect(result.lineLimitReached).toBe(true);
    expect(result.batch.status).toBe("partial");
    expect(result.batch.rowsSeen).toBe(1);
    expect(result.batch.rowsAccepted).toBe(1);
    expect(result.observations[0]?.userAgentClaim?.length).toBe(512);
  });
});
