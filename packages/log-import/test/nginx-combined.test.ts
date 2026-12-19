import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  NGINX_COMBINED_FORMAT_METADATA,
  NGINX_COMBINED_PARSER_VERSION,
  PRE_CLASSIFICATION_NOTE,
  parseNginxCombinedLog,
} from "../src/index.js";

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

const BASE_OPTS = {
  batchId: "batch_nginx_001",
  startedAt: "2026-12-19T12:00:00Z",
  completedAt: "2026-12-19T12:00:01Z",
  computeSha256: sha256,
};

const FIXTURE_PATH = resolve(
  import.meta.dirname,
  "../../../tests/fixtures/logs/nginx-combined.log",
);

describe("parseNginxCombinedLog", () => {
  it("parses the synthetic nginx-combined.log fixture with minimization and exact counts", () => {
    const raw = readFileSync(FIXTURE_PATH, "utf8");
    const result = parseNginxCombinedLog(raw, BASE_OPTS);

    expect(result.metadata).toEqual(NGINX_COMBINED_FORMAT_METADATA);
    expect(result.batch.sourceKind).toBe("nginx_combined");
    expect(result.batch.parserVersion).toBe(NGINX_COMBINED_PARSER_VERSION);
    expect(result.batch.rawContentRetained).toBe(false);
    expect(result.batch.status).toBe("completed");
    expect(result.batch.rowsSeen).toBe(8);
    expect(result.batch.rowsAccepted).toBe(6);
    expect(result.batch.rowsRejected).toBe(2);
    expect(result.rejectionsTruncated).toBe(false);
    expect(result.lineLimitReached).toBe(false);

    // Line 1: normal browser request with referer minimized to hostname.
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

    // Line 2: +0530 converted to UTC and query string stripped.
    expect(result.observations[1]).toMatchObject({
      observedAt: "2026-12-19T10:00:05.000Z",
      normalizedPath: "/baseline",
      refererHost: null,
      bytesSent: 2048,
    });

    // Rejections correspond to lines 7 and 8 with zero raw line / IP echo.
    expect(result.rejections).toEqual([
      {
        lineNumber: 7,
        code: "malformed_syntax",
        reason: "Missing bracketed timestamp.",
      },
      {
        lineNumber: 8,
        code: "invalid_timestamp",
        reason: "Timestamp does not match DD/Mon/YYYY:HH:MM:SS +/-HHMM.",
      },
    ]);

    const serialized = JSON.stringify(result);
    for (const dropped of [
      "192.0.2.10",
      "198.51.100.20",
      "203.0.113.30",
      "192.0.2.40",
      "198.51.100.50",
      "203.0.113.60",
      "192.0.2.70",
      "utm_source=synthetic_drop_me",
      "THIS IS A MALFORMED LOG LINE",
      "not-a-valid-date",
    ]) {
      expect(serialized).not.toContain(dropped);
    }
  });

  it("is deterministic across repeated runs", () => {
    const raw = readFileSync(FIXTURE_PATH, "utf8");
    const first = parseNginxCombinedLog(raw, BASE_OPTS);
    const second = parseNginxCombinedLog(raw, BASE_OPTS);
    expect(second).toEqual(first);
  });

  it("drops remote_user, fragments, referer paths/queries, and escapes/control chars", () => {
    const line =
      '192.0.2.99 - alice_drop_me [19/Dec/2026:08:30:00 -0130] "GET /page#frag?tok=drop_secret HTTP/1.1" 200 - "https://user:pw@Ref.Example.ORG:8443/path?x=1" "Bot\\x0AName/1.0 \\"test\\""';
    const result = parseNginxCombinedLog(`${line}\n\n`, BASE_OPTS);

    expect(result.batch.rowsSeen).toBe(1);
    expect(result.batch.rowsAccepted).toBe(1);
    expect(result.observations[0]).toMatchObject({
      observedAt: "2026-12-19T10:00:00.000Z",
      normalizedPath: "/page",
      bytesSent: null,
      refererHost: "ref.example.org",
      userAgentClaim: 'BotName/1.0 "test"',
    });

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("192.0.2.99");
    expect(serialized).not.toContain("alice_drop_me");
    expect(serialized).not.toContain("drop_secret");
    expect(serialized).not.toContain("user:pw");
  });

  it("rejects malformed lines, invalid calendar dates, trailing tokens, and oversized lines", () => {
    const lines = [
      '192.0.2.1 - - [30/Feb/2026:10:00:00 +0000] "GET /a HTTP/1.1" 200 1 "-" "UA"',
      '192.0.2.1 - - [19/Dec/2026:10:00:00 +0000] "BADREQUEST" 200 1 "-" "UA"',
      '192.0.2.1 - - [19/Dec/2026:10:00:00 +0000] "GET /a HTTP/1.1" 999 1 "-" "UA"',
      '192.0.2.1 - - [19/Dec/2026:10:00:00 +0000] "GET /a HTTP/1.1" 200 abc "-" "UA"',
      '192.0.2.1 - - [19/Dec/2026:10:00:00 +0000] "GET /a HTTP/1.1" 200 1 "-" "UA" extra',
      `192.0.2.1 - - [19/Dec/2026:10:00:00 +0000] "GET /${"a".repeat(300)} HTTP/1.1" 200 1 "-" "UA"`,
    ].join("\n");

    const result = parseNginxCombinedLog(lines, { ...BASE_OPTS, maxLineLength: 200 });
    expect(result.batch.status).toBe("failed");
    expect(result.batch.rowsSeen).toBe(6);
    expect(result.batch.rowsAccepted).toBe(0);
    expect(result.batch.rowsRejected).toBe(6);
    expect(result.rejections.map((r) => r.code)).toEqual([
      "invalid_timestamp",
      "invalid_request",
      "invalid_status",
      "invalid_bytes",
      "trailing_tokens",
      "line_too_long",
    ]);
  });

  it("enforces maxLines and caps long userAgentClaim strings", () => {
    const longUa = "U".repeat(1200);
    const line1 = `192.0.2.1 - - [19/Dec/2026:10:00:00 +0000] "GET /one HTTP/1.1" 200 10 "-" "${longUa}"`;
    const line2 =
      '192.0.2.2 - - [19/Dec/2026:10:00:01 +0000] "GET /two HTTP/1.1" 200 10 "-" "SecondBot"';

    const result = parseNginxCombinedLog(`${line1}\n${line2}`, {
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
