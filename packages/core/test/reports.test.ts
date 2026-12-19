import { describe, expect, it } from "vitest";
import {
  AUDIT_SCHEMA_VERSION,
  AuditReportSchema,
  DEFAULT_AUDIT_LIMITATIONS,
  ROBOTS_NON_SECURITY_NOTE,
  type AuditReport,
} from "@aitrafficgravity/schemas";
import {
  AUDIT_RULESET_VERSION,
  buildAuditReport,
  escapeMarkdownCell,
  formatAuditReportJson,
  formatAuditReportMarkdown,
} from "../src/index.js";

function createSampleReport(): AuditReport {
  return buildAuditReport({
    toolVersion: "0.0.0",
    rulesetVersion: AUDIT_RULESET_VERSION,
    mode: "public_url",
    target: "https://example.com/baseline",
    startedAt: "2026-12-19T10:00:00Z",
    finishedAt: "2026-12-19T10:00:02Z",
    status: "completed",
    summary: {
      pagesVisited: 2,
      pagesSucceeded: 2,
      pagesFailed: 0,
      findingCounts: { info: 0, low: 1, medium: 1, high: 0, critical: 0 },
    },
    pages: [
      {
        url: "https://example.com/z-page",
        statusCode: 200,
        contentType: "text/html",
        bytesReceived: 512,
        canonicalUrl: null,
        title: "Normal | Title With <script>alert(1)</script> and [fake](https://example.net)",
        metaDescription: null,
        headingCounts: { h1: 1, h2: 0, h3: 0, h4: 0, h5: 0, h6: 0 },
        internalLinkCount: 1,
        externalLinkCount: 0,
        structuredDataStatus: "none",
        errors: [],
      },
      {
        url: "https://example.com/a-page",
        statusCode: 200,
        contentType: "text/html",
        bytesReceived: 256,
        canonicalUrl: "https://example.com/a-page",
        title: "Clean Page",
        metaDescription: "Description",
        headingCounts: { h1: 1, h2: 0, h3: 0, h4: 0, h5: 0, h6: 0 },
        internalLinkCount: 0,
        externalLinkCount: 0,
        structuredDataStatus: "valid",
        errors: [],
      },
    ],
    findings: [
      {
        ruleId: "html.missing-canonical",
        severity: "low",
        pageUrl: "https://example.com/z-page",
        message: "Missing canonical | see [evil](https://example.net)",
        remediation: "Add canonical <link> element.",
        evidence: { hasCanonical: false },
        status: "open",
      },
      {
        ruleId: "html.missing-title",
        severity: "medium",
        pageUrl: "https://example.com/a-page",
        message: "Missing `title` <script>bad()</script>",
        remediation: "Add a <title> tag.",
        evidence: { hasTitle: false },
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
        urlCount: 2,
        errors: [],
      },
    ],
  });
}

describe("audit reports (JSON and Markdown)", () => {
  it("builds a canonically sorted, schema-valid report with default limitations", () => {
    const report = createSampleReport();
    expect(report.schemaVersion).toBe(AUDIT_SCHEMA_VERSION);
    expect(report.limitations).toEqual(DEFAULT_AUDIT_LIMITATIONS);
    expect(report.pages.map((p) => p.url)).toEqual([
      "https://example.com/a-page",
      "https://example.com/z-page",
    ]);
    // Medium finding must sort before low finding.
    expect(report.findings.map((f) => f.severity)).toEqual(["medium", "low"]);
  });

  it("formats deterministic, round-trippable JSON", () => {
    const report = createSampleReport();
    const json1 = formatAuditReportJson(report);
    const json2 = formatAuditReportJson(report);
    expect(json1).toBe(json2);
    expect(json1.endsWith("\n")).toBe(true);
    expect(AuditReportSchema.parse(JSON.parse(json1))).toEqual(report);
  });

  it("renders all required Markdown sections and preserves limitations & robots note", () => {
    const report = createSampleReport();
    const md = formatAuditReportMarkdown(report);
    expect(md).toContain("# AITrafficGravity Audit Report");
    expect(md).toContain("## Limitations");
    expect(md).toContain(
      "does not prove AI model ingestion, training, answer inclusion, or citation",
    );
    expect(md).toContain("## Summary");
    expect(md).toContain("## Findings");
    expect(md).toContain("## Pages Observed");
    expect(md).toContain("## Robots & Sitemaps");
    expect(md).toContain(ROBOTS_NON_SECURITY_NOTE);
    // Repeated formatting must be byte-identical.
    expect(formatAuditReportMarkdown(report)).toBe(md);
  });

  it("escapes adversarial pipes, newlines, HTML tags, backticks, and Markdown links", () => {
    const report = createSampleReport();
    const md = formatAuditReportMarkdown(report);
    expect(md).not.toContain("<script>");
    expect(md).not.toContain("[fake](https://example.net)");
    expect(md).not.toContain("[evil](https://example.net)");
    expect(md).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(md).toContain("\\[fake\\](https://example.net)");
    expect(md).toContain("Normal \\| Title With");
    expect(escapeMarkdownCell("a|b\nc<d>`e`[f]")).toBe("a\\|b c&lt;d&gt;\\`e\\`\\[f\\]");
  });

  it("fails closed when formatting an invalid report", () => {
    const invalid = { ...createSampleReport(), schemaVersion: "9.9.9" } as unknown as AuditReport;
    expect(() => formatAuditReportJson(invalid)).toThrow();
    expect(() => formatAuditReportMarkdown(invalid)).toThrow();
  });
});
