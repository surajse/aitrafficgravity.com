import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PageObservationSchema } from "@aitrafficgravity/schemas";
import { extractHtmlMetadata } from "../src/index.js";

const HTML_FIXTURES_DIR = resolve(import.meta.dirname, "../../../tests/fixtures/html");

describe("extractHtmlMetadata", () => {
  it("extracts full metadata, headings, links, and valid JSON-LD from baseline.html", () => {
    const html = readFileSync(resolve(HTML_FIXTURES_DIR, "baseline.html"), "utf8");
    const result = extractHtmlMetadata("https://example.com/baseline", html, { statusCode: 200 });

    const obs = PageObservationSchema.parse(result.observation);
    expect(result.lang).toBe("en");
    expect(obs.statusCode).toBe(200);
    expect(obs.title).toBe("Example Product Documentation — Baseline Fixture");
    expect(obs.metaDescription).toContain("Synthetic baseline HTML fixture");
    expect(obs.canonicalUrl).toBe("https://example.com/baseline");
    expect(obs.headingCounts).toEqual({ h1: 1, h2: 2, h3: 1, h4: 0, h5: 0, h6: 0 });
    expect(obs.structuredDataStatus).toBe("valid");
    expect(result.jsonLd).toEqual({
      totalBlocks: 1,
      validBlocks: 1,
      invalidBlocks: 0,
      types: ["TechArticle"],
    });
    expect(result.internalLinks).toEqual([
      "https://example.com/",
      "https://example.com/docs/getting-started",
      "https://example.com/docs/reference",
      "https://example.com/docs/requirements",
      "https://example.com/privacy",
    ]);
    expect(result.externalLinks).toEqual(["https://example.org/spec"]);
    expect(result.ignoredLinks).toEqual({ missingHref: 0, blockedOrUnsupported: 0, samples: [] });
  });

  it("handles malformed.html safely: broken JSON-LD, missing meta, unclosed tags, unsafe links", () => {
    const html = readFileSync(resolve(HTML_FIXTURES_DIR, "malformed.html"), "utf8");
    const result = extractHtmlMetadata("https://example.com/dir/page", html);

    const obs = PageObservationSchema.parse(result.observation);
    expect(obs.title).toBeNull();
    expect(obs.metaDescription).toBeNull();
    expect(obs.canonicalUrl).toBeNull();
    expect(obs.structuredDataStatus).toBe("invalid");
    expect(obs.headingCounts).toEqual({ h1: 2, h2: 1, h3: 1, h4: 0, h5: 0, h6: 0 });
    expect(result.internalLinks).toEqual([
      "https://example.com/dir/relative/path",
      "https://example.com/docs/page-one/",
    ]);
    expect(result.externalLinks).toEqual(["https://example.org/outbound"]);
    expect(result.ignoredLinks.missingHref).toBe(1);
    expect(result.ignoredLinks.blockedOrUnsupported).toBe(3); // javascript:, mailto:, 127.0.0.1
    expect(obs.errors.length).toBeGreaterThan(0);
  });

  it("treats prompt-injection.html strictly as passive data", () => {
    const html = readFileSync(resolve(HTML_FIXTURES_DIR, "prompt-injection.html"), "utf8");
    const result = extractHtmlMetadata("https://example.com/prompt-injection", html);

    const obs = PageObservationSchema.parse(result.observation);
    expect(obs.title).toBe("Prompt Injection Boundary Fixture");
    expect(obs.canonicalUrl).toBe("https://example.com/prompt-injection");
    expect(result.internalLinks).toEqual(["https://example.com/docs/safe-link"]);
    expect(result.externalLinks).toEqual([]);
    // HTML comments containing metadata SSRF URLs must not appear in extracted links.
    expect(JSON.stringify(result.internalLinks)).not.toContain("169.254.169.254");
    expect(JSON.stringify(result.externalLinks)).not.toContain("example.net");
  });

  it("parses oversized-sample.html deterministically with byte-identical output", () => {
    const html = readFileSync(resolve(HTML_FIXTURES_DIR, "oversized-sample.html"), "utf8");
    const first = extractHtmlMetadata("https://example.com/oversized-sample", html);
    const second = extractHtmlMetadata("https://example.com/oversized-sample", html);

    const obs = PageObservationSchema.parse(first.observation);
    expect(obs.headingCounts.h1).toBe(1);
    expect(obs.headingCounts.h2).toBe(100);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it("handles mixed JSON-LD blocks, oversized JSON-LD caps, and canonical URL safety", () => {
    const html = `
      <!doctype html>
      <html>
        <head>
          <link rel="canonical" href="http://127.0.0.1/private" />
          <script type="application/ld+json">{"@graph":[{"@type":"WebPage"},{"@type":["Article","NewsArticle"]}]}</script>
          <script type="application/ld+json">{broken</script>
          <script type="application/ld+json">${"x".repeat(200)}</script>
        </head>
        <body><h1>Unclosed heading`;

    const result = extractHtmlMetadata("https://example.com/mixed", html, {
      maxJsonLdBytes: 120,
    });
    const obs = PageObservationSchema.parse(result.observation);
    expect(obs.canonicalUrl).toBeNull();
    expect(obs.structuredDataStatus).toBe("mixed");
    expect(result.jsonLd).toEqual({
      totalBlocks: 3,
      validBlocks: 1,
      invalidBlocks: 2,
      types: ["Article", "NewsArticle", "WebPage"],
    });
    expect(result.headings).toEqual([{ level: 1, text: "Unclosed heading" }]);
  });
});
