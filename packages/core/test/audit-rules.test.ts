import { describe, expect, it } from "vitest";
import {
  AuditFindingSchema,
  AuditSummarySchema,
  ROBOTS_NON_SECURITY_NOTE,
  type PageObservation,
} from "@aitrafficgravity/schemas";
import {
  AUDIT_RULESET_VERSION,
  AUDIT_RULE_CATALOG,
  evaluatePageRules,
  evaluateSiteRules,
} from "../src/index.js";

function makeBaselineObservation(overrides: Partial<PageObservation> = {}): PageObservation {
  return {
    url: "https://example.com/baseline",
    statusCode: 200,
    contentType: "text/html; charset=utf-8",
    bytesReceived: 1200,
    canonicalUrl: "https://example.com/baseline",
    title: "Example Product Documentation",
    metaDescription: "Clean synthetic baseline page.",
    headingCounts: { h1: 1, h2: 2, h3: 1, h4: 0, h5: 0, h6: 0 },
    internalLinkCount: 5,
    externalLinkCount: 1,
    structuredDataStatus: "valid",
    errors: [],
    ...overrides,
  };
}

describe("audit rule pack", () => {
  it("exposes stable unique rule IDs in AUDIT_RULE_CATALOG", () => {
    const ids = AUDIT_RULE_CATALOG.map((r) => r.ruleId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(14);
    expect(AUDIT_RULESET_VERSION).toBe("audit-rules-1.0.0");
  });

  it("emits zero findings for a clean baseline page with valid metadata and JSON-LD", () => {
    const findings = evaluatePageRules({
      observation: makeBaselineObservation(),
      lang: "en",
      headings: [
        { level: 1, text: "Main Title" },
        { level: 2, text: "Section" },
        { level: 3, text: "Subsection" },
      ],
      ignoredLinks: { missingHref: 0, blockedOrUnsupported: 0 },
      jsonLd: { totalBlocks: 1, validBlocks: 1, invalidBlocks: 0 },
    });
    expect(findings).toEqual([]);
  });

  it("emits schema-valid findings with evidence and remediation on malformed pages", () => {
    const findings = evaluatePageRules({
      observation: makeBaselineObservation({
        url: "https://example.com/malformed",
        statusCode: 200,
        canonicalUrl: null,
        title: null,
        metaDescription: null,
        headingCounts: { h1: 2, h2: 1, h3: 1, h4: 0, h5: 0, h6: 0 },
        structuredDataStatus: "invalid",
      }),
      lang: null,
      headings: [
        { level: 1, text: "First" },
        { level: 3, text: "Skipped" },
        { level: 2, text: "   " },
        { level: 1, text: "Second" },
      ],
      ignoredLinks: { missingHref: 1, blockedOrUnsupported: 3 },
      jsonLd: { totalBlocks: 1, validBlocks: 0, invalidBlocks: 1 },
    });

    const ids = new Set(findings.map((f) => f.ruleId));
    expect(ids).toEqual(
      new Set([
        "html.missing-title",
        "html.missing-meta-description",
        "html.missing-canonical",
        "html.missing-lang",
        "html.multiple-h1",
        "html.skipped-heading-level",
        "html.empty-heading",
        "structured-data.invalid",
        "links.unsafe-or-unsupported",
      ]),
    );
    for (const finding of findings) {
      expect(() => AuditFindingSchema.parse(finding)).not.toThrow();
    }
  });

  it("skips HTML/metadata SEO findings on non-HTML resources like robots.txt and sitemap.xml (BUG-2026-003)", () => {
    for (const contentType of ["text/plain; charset=utf-8", "application/xml"]) {
      const findings = evaluatePageRules({
        observation: makeBaselineObservation({
          url: "https://example.com/non-html",
          statusCode: 200,
          contentType,
          canonicalUrl: null,
          title: null,
          metaDescription: null,
          headingCounts: { h1: 0, h2: 0, h3: 0, h4: 0, h5: 0, h6: 0 },
          structuredDataStatus: "none",
        }),
        mode: "public_url",
        lang: null,
      });
      expect(findings).toEqual([]);
    }
  });

  it("suppresses HTML/metadata SEO findings on 4xx/5xx error pages (BUG-2026-002)", () => {
    for (const statusCode of [403, 404, 500]) {
      const findings = evaluatePageRules({
        observation: makeBaselineObservation({
          url: "https://example.com/error",
          statusCode,
          canonicalUrl: null,
          title: `${statusCode} Error`,
          metaDescription: null,
          structuredDataStatus: "none",
        }),
        mode: "public_url",
        lang: null,
      });
      expect(findings.map((f) => f.ruleId)).toEqual(["http.status-error"]);
    }
  });

  it("handles local_fixture mode without raising http.status-error for null statusCode", () => {
    const findings = evaluatePageRules({
      observation: makeBaselineObservation({ statusCode: null }),
      mode: "local_fixture",
      lang: "en",
    });
    expect(findings.some((f) => f.ruleId === "http.status-error")).toBe(false);
  });

  it("evaluates robots/sitemap observations cautiously and produces deterministic summaries", () => {
    const input = {
      targetUrl: "https://example.com/",
      pages: [
        {
          observation: makeBaselineObservation({
            url: "https://example.com/a",
            structuredDataStatus: "none",
            headingCounts: { h1: 0, h2: 1, h3: 0, h4: 0, h5: 0, h6: 0 },
          }),
        },
        {
          observation: makeBaselineObservation({
            url: "https://example.com/fail",
            statusCode: null,
            errors: ["timeout"],
          }),
        },
      ],
      robots: {
        url: "https://example.com/robots.txt",
        fetched: true,
        statusCode: 200,
        parseStatus: "malformed" as const,
        disallowedPaths: [],
        sitemapUrls: [],
        note: ROBOTS_NON_SECURITY_NOTE,
      },
      sitemaps: [
        {
          url: "https://example.com/sitemap.xml",
          fetched: true,
          statusCode: 200,
          parseStatus: "malformed" as const,
          urlCount: 0,
          errors: ["unclosed tag"],
        },
      ],
    };

    const first = evaluateSiteRules(input);
    const second = evaluateSiteRules(input);

    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    const summary = AuditSummarySchema.parse(first.summary);
    expect(summary.pagesVisited).toBe(2);
    expect(summary.pagesSucceeded).toBe(1);
    expect(summary.pagesFailed).toBe(1);

    const robotsFinding = first.findings.find((f) => f.ruleId === "robots.missing-or-unparseable");
    expect(robotsFinding?.message).toContain("not a security control");
    expect(first.findings.some((f) => f.ruleId === "sitemap.missing-or-malformed")).toBe(true);
    expect(first.findings.some((f) => f.ruleId === "html.missing-h1")).toBe(true);
    expect(first.findings.some((f) => f.ruleId === "structured-data.none")).toBe(true);
    for (const finding of first.findings) {
      expect(() => AuditFindingSchema.parse(finding)).not.toThrow();
    }
  });
});
