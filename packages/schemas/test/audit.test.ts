import { describe, expect, it } from "vitest";
import {
  AUDIT_CONFIG_LIMITS,
  AUDIT_SCHEMA_VERSION,
  AuditConfigSchema,
  AuditFindingSchema,
  AuditReportSchema,
  DEFAULT_AUDIT_LIMITATIONS,
  DEFAULT_AUDIT_USER_AGENT,
  NormalizedHttpUrlSchema,
  ROBOTS_NON_SECURITY_NOTE,
  RobotsObservationSchema,
  type AuditReport,
} from "../src/index.js";

function createMinimalValidReport(): Record<string, unknown> {
  return {
    schemaVersion: AUDIT_SCHEMA_VERSION,
    toolVersion: "0.0.0",
    rulesetVersion: "audit-rules-0.0.0",
    mode: "local_fixture",
    target: "tests/fixtures/html/baseline.html",
    startedAt: "2026-12-19T10:00:00Z",
    finishedAt: "2026-12-19T10:00:01Z",
    status: "completed",
    config: {},
    summary: {
      pagesVisited: 0,
      pagesSucceeded: 0,
      pagesFailed: 0,
      findingCounts: {
        info: 0,
        low: 0,
        medium: 0,
        high: 0,
        critical: 0,
      },
    },
    pages: [],
    findings: [],
    robots: null,
    sitemaps: [],
  };
}

describe("AuditConfigSchema", () => {
  it("applies safe bounded defaults", () => {
    const config = AuditConfigSchema.parse({});
    expect(config).toEqual({
      maxPages: AUDIT_CONFIG_LIMITS.maxPages.default,
      maxDepth: AUDIT_CONFIG_LIMITS.maxDepth.default,
      timeoutMs: AUDIT_CONFIG_LIMITS.timeoutMs.default,
      maxBytesPerResponse: AUDIT_CONFIG_LIMITS.maxBytesPerResponse.default,
      maxRedirects: AUDIT_CONFIG_LIMITS.maxRedirects.default,
      sameOriginOnly: true,
      respectRobots: true,
      userAgent: DEFAULT_AUDIT_USER_AGENT,
    });
  });

  it("rejects negative, zero-page, or unbounded crawl caps", () => {
    expect(AuditConfigSchema.safeParse({ maxPages: 0 }).success).toBe(false);
    expect(AuditConfigSchema.safeParse({ maxPages: 1000 }).success).toBe(false);
    expect(AuditConfigSchema.safeParse({ maxDepth: -1 }).success).toBe(false);
    expect(AuditConfigSchema.safeParse({ maxDepth: 99 }).success).toBe(false);
    expect(AuditConfigSchema.safeParse({ timeoutMs: 10 }).success).toBe(false);
    expect(AuditConfigSchema.safeParse({ timeoutMs: 600_000 }).success).toBe(false);
    expect(AuditConfigSchema.safeParse({ maxBytesPerResponse: 1024 * 1024 * 500 }).success).toBe(
      false,
    );
    expect(AuditConfigSchema.safeParse({ maxRedirects: 25 }).success).toBe(false);
  });

  it("rejects unknown keys and control characters in userAgent", () => {
    expect(AuditConfigSchema.safeParse({ unexpectedOption: true }).success).toBe(false);
    expect(AuditConfigSchema.safeParse({ userAgent: "Agent\r\nX-Injected: 1" }).success).toBe(
      false,
    );
  });
});

describe("NormalizedHttpUrlSchema", () => {
  it("accepts clean HTTP and HTTPS URLs", () => {
    expect(NormalizedHttpUrlSchema.safeParse("https://example.com/docs").success).toBe(true);
    expect(NormalizedHttpUrlSchema.safeParse("http://example.org/").success).toBe(true);
    expect(NormalizedHttpUrlSchema.safeParse("https://example.com/@author/post").success).toBe(
      true,
    );
  });

  it("rejects non-HTTP schemes, credentials, queries, fragments, backslashes, and control chars", () => {
    const rejected = [
      "javascript:alert(1)",
      "file:///etc/passwd",
      "ftp://example.com/file",
      "https://user:pass@example.com/page",
      "https://example.com\\@example.org/page",
      "https://example.com/page?token=secret",
      "https://example.com/page#fragment",
      "https://example.com/bad\npath",
      "not-a-url",
    ];
    for (const candidate of rejected) {
      expect(NormalizedHttpUrlSchema.safeParse(candidate).success).toBe(false);
    }
  });
});

describe("AuditFindingSchema", () => {
  it("accepts a valid finding and rejects sensitive evidence keys or missing fields", () => {
    const valid = AuditFindingSchema.parse({
      ruleId: "html.missing-canonical",
      severity: "medium",
      pageUrl: "https://example.com/page",
      message: "No canonical link element was observed.",
      remediation: "Add a <link rel='canonical'> element pointing to the preferred URL.",
      evidence: { observedCount: 0, hasCanonical: false },
    });
    expect(valid.status).toBe("open");

    expect(
      AuditFindingSchema.safeParse({
        ruleId: "html.missing-canonical",
        severity: "medium",
        pageUrl: "https://example.com/page",
        message: "Missing canonical.",
        // missing remediation
        evidence: {},
      }).success,
    ).toBe(false);

    expect(
      AuditFindingSchema.safeParse({
        ruleId: "html.test",
        severity: "info",
        pageUrl: "https://example.com/page",
        message: "Test.",
        remediation: "None.",
        evidence: { Cookie: "session=synthetic" },
      }).success,
    ).toBe(false);

    expect(
      AuditFindingSchema.safeParse({
        ruleId: "html.test",
        severity: "info",
        pageUrl: "https://example.com/page",
        message: "Test.",
        remediation: "None.",
        evidence: {},
        extraField: "disallowed",
      }).success,
    ).toBe(false);
  });
});

describe("RobotsObservationSchema", () => {
  it("includes explicit non-security note by default", () => {
    const obs = RobotsObservationSchema.parse({
      url: "https://example.com/robots.txt",
      fetched: true,
      statusCode: 200,
      parseStatus: "parsed",
    });
    expect(obs.note).toBe(ROBOTS_NON_SECURITY_NOTE);
  });
});

describe("AuditReportSchema", () => {
  it("parses a minimal valid local_fixture report with default limitations", () => {
    const parsed: AuditReport = AuditReportSchema.parse(createMinimalValidReport());
    expect(parsed.schemaVersion).toBe(AUDIT_SCHEMA_VERSION);
    expect(parsed.limitations).toEqual(DEFAULT_AUDIT_LIMITATIONS);
    expect(parsed.config.sameOriginOnly).toBe(true);
    expect(parsed.config.respectRobots).toBe(true);
  });

  it("round-trips a full public_url report deterministically", () => {
    const full = {
      schemaVersion: AUDIT_SCHEMA_VERSION,
      toolVersion: "0.1.0",
      rulesetVersion: "audit-rules-2026-12-19",
      mode: "public_url",
      target: "https://example.com/baseline",
      startedAt: "2026-12-19T10:00:00+00:00",
      finishedAt: "2026-12-19T10:00:02+00:00",
      status: "completed",
      config: {
        maxPages: 10,
        maxDepth: 1,
        timeoutMs: 5000,
        maxBytesPerResponse: 1024 * 1024,
        maxRedirects: 3,
        sameOriginOnly: true,
        respectRobots: true,
        userAgent: DEFAULT_AUDIT_USER_AGENT,
      },
      limitations: [...DEFAULT_AUDIT_LIMITATIONS],
      summary: {
        pagesVisited: 1,
        pagesSucceeded: 1,
        pagesFailed: 0,
        findingCounts: { info: 1, low: 0, medium: 0, high: 0, critical: 0 },
      },
      pages: [
        {
          url: "https://example.com/baseline",
          statusCode: 200,
          contentType: "text/html; charset=utf-8",
          bytesReceived: 1200,
          canonicalUrl: "https://example.com/baseline",
          title: "Example Product Documentation — Baseline Fixture",
          metaDescription: "Synthetic baseline HTML fixture.",
          headingCounts: { h1: 1, h2: 2, h3: 1, h4: 0, h5: 0, h6: 0 },
          internalLinkCount: 5,
          externalLinkCount: 1,
          structuredDataStatus: "valid",
          errors: [],
        },
      ],
      findings: [
        {
          ruleId: "meta.observed-ok",
          severity: "info",
          pageUrl: "https://example.com/baseline",
          message: "Title, description, canonical, and JSON-LD parsed on this scan.",
          remediation: "No action required.",
          evidence: { structuredDataStatus: "valid" },
          status: "open",
        },
      ],
      robots: {
        url: "https://example.com/robots.txt",
        fetched: true,
        statusCode: 200,
        parseStatus: "parsed",
        disallowedPaths: ["/admin/"],
        sitemapUrls: ["https://example.com/sitemap.xml"],
        note: ROBOTS_NON_SECURITY_NOTE,
      },
      sitemaps: [
        {
          url: "https://example.com/sitemap.xml",
          fetched: true,
          statusCode: 200,
          parseStatus: "parsed",
          urlCount: 4,
          errors: [],
        },
      ],
    };

    const first = AuditReportSchema.parse(full);
    const second = AuditReportSchema.parse(JSON.parse(JSON.stringify(first)));
    expect(second).toEqual(first);
  });

  it("rejects wrong schemaVersion, unknown keys, reversed timestamps, and invalid public target", () => {
    expect(
      AuditReportSchema.safeParse({ ...createMinimalValidReport(), schemaVersion: "2.0.0" })
        .success,
    ).toBe(false);

    expect(
      AuditReportSchema.safeParse({ ...createMinimalValidReport(), extraRootKey: true }).success,
    ).toBe(false);

    expect(
      AuditReportSchema.safeParse({
        ...createMinimalValidReport(),
        startedAt: "2026-12-19T10:05:00Z",
        finishedAt: "2026-12-19T10:00:00Z",
      }).success,
    ).toBe(false);

    expect(
      AuditReportSchema.safeParse({
        ...createMinimalValidReport(),
        mode: "public_url",
        target: "https://example.com/baseline?query=drop-me",
      }).success,
    ).toBe(false);

    expect(
      AuditReportSchema.safeParse({
        ...createMinimalValidReport(),
        mode: "public_url",
        target: "file:///etc/passwd",
      }).success,
    ).toBe(false);
  });
});
