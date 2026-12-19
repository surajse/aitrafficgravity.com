import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ROBOTS_NON_SECURITY_NOTE,
  RobotsObservationSchema,
  SitemapObservationSchema,
} from "@aitrafficgravity/schemas";
import {
  fetchRobotsObservation,
  isPathAllowedByRobots,
  matchRobotsPattern,
  parseRobotsTxt,
  parseSitemapXml,
} from "../src/index.js";

const FIXTURES_DIR = resolve(import.meta.dirname, "../../../tests/fixtures/robots-sitemaps");

describe("robots.txt parser and matcher", () => {
  it("parses valid fixture, matches schema, and includes non-security disclaimer", () => {
    const raw = readFileSync(resolve(FIXTURES_DIR, "robots-valid.txt"), "utf8");
    const parsed = parseRobotsTxt("https://example.com/robots.txt", `\uFEFF${raw}`, 200);

    const validated = RobotsObservationSchema.parse(parsed.observation);
    expect(validated.parseStatus).toBe("parsed");
    expect(validated.disallowedPaths).toEqual(["/admin/", "/private/", "/tmp/"]);
    expect(validated.sitemapUrls).toEqual(["https://example.com/sitemap.xml"]);
    expect(validated.note).toBe(ROBOTS_NON_SECURITY_NOTE);

    expect(isPathAllowedByRobots(parsed, "/docs/guide", "ExampleSearchBot/1.0")).toBe(true);
    expect(isPathAllowedByRobots(parsed, "/tmp/cache", "ExampleSearchBot/1.0")).toBe(false);
    expect(isPathAllowedByRobots(parsed, "/admin/panel", "UnknownBot/1.0")).toBe(false);
    expect(isPathAllowedByRobots(parsed, "/public/page", "UnknownBot/1.0")).toBe(true);
  });

  it("handles malformed fixture gracefully without throwing", () => {
    const raw = readFileSync(resolve(FIXTURES_DIR, "robots-malformed.txt"), "utf8");
    const parsed = parseRobotsTxt("https://example.com/robots.txt", raw, 200);

    const validated = RobotsObservationSchema.parse(parsed.observation);
    expect(validated.parseStatus).toBe("malformed");
    expect(validated.note).toBe(ROBOTS_NON_SECURITY_NOTE);
    expect(parsed.warnings.length).toBeGreaterThan(0);
  });

  it("classifies empty/comment-only robots.txt as empty and filters dangerous sitemap URLs", () => {
    const empty = parseRobotsTxt("https://example.com/robots.txt", "\uFEFF# just a comment\r\n");
    expect(empty.observation.parseStatus).toBe("empty");
    expect(empty.observation.note).toBe(ROBOTS_NON_SECURITY_NOTE);

    const hostile = parseRobotsTxt(
      "https://example.com/robots.txt",
      [
        "User-agent: *",
        "Disallow: /secret",
        "Sitemap: javascript:alert(1)",
        "Sitemap: http://127.0.0.1/sitemap.xml",
        "Sitemap: http://169.254.169.254/latest/meta-data/",
        "Sitemap: https://example.com/real-sitemap.xml?token=drop",
      ].join("\n"),
    );
    expect(hostile.observation.sitemapUrls).toEqual(["https://example.com/real-sitemap.xml"]);
  });

  it("supports *, $, longest-match precedence, and stays fast on repeated-wildcard input", () => {
    expect(matchRobotsPattern("/docs/*.html", "/docs/a.html/extra")).toBe(true);
    expect(matchRobotsPattern("/docs/*.html$", "/docs/a.html/extra")).toBe(false);
    expect(matchRobotsPattern("/docs/*.html$", "/docs/a.html")).toBe(true);
    expect(matchRobotsPattern("/admin$", "/admin/")).toBe(false);
    expect(matchRobotsPattern("/admin$", "/admin")).toBe(true);

    // ReDoS-resistance check: repeated wildcards and non-matching tail must terminate immediately.
    const trickyPattern = `/${"*".repeat(80)}end$`;
    const trickyPath = `/${"a".repeat(2_000)}x`;
    const start = Date.now();
    expect(matchRobotsPattern(trickyPattern, trickyPath)).toBe(false);
    expect(Date.now() - start).toBeLessThan(200);

    const tie = parseRobotsTxt(
      "https://example.com/robots.txt",
      ["User-agent: *", "Disallow: /docs/", "Allow: /docs/"].join("\n"),
    );
    expect(isPathAllowedByRobots(tie, "/docs/page")).toBe(true);
  });

  it("handles fetchRobotsObservation errors and 404 cleanly using an injected fetcher", async () => {
    const notFound = await fetchRobotsObservation("https://example.com", () =>
      Promise.resolve({
        ok: true,
        url: "https://example.com/robots.txt",
        finalUrl: "https://example.com/robots.txt",
        statusCode: 404,
        contentType: "text/plain",
        headers: {},
        body: Buffer.from(""),
        wireBytesReceived: 0,
        bytesReceived: 0,
        redirectsFollowed: 0,
      }),
    );
    expect(notFound.observation.parseStatus).toBe("not_fetched");
    expect(notFound.observation.note).toBe(ROBOTS_NON_SECURITY_NOTE);

    const errored = await fetchRobotsObservation("https://example.com", () =>
      Promise.resolve({
        ok: false,
        reason: "timeout",
        detail: "Timed out.",
      }),
    );
    expect(errored.observation.fetched).toBe(false);
    expect(errored.observation.parseStatus).toBe("error");
    expect(errored.observation.note).toBe(ROBOTS_NON_SECURITY_NOTE);
  });
});

describe("sitemap XML parser", () => {
  it("parses valid sitemap fixture and separates same-origin vs out-of-origin URLs", () => {
    const raw = readFileSync(resolve(FIXTURES_DIR, "sitemap-valid.xml"), "utf8");
    const parsed = parseSitemapXml("https://example.com/sitemap.xml", raw, 200);

    const validated = SitemapObservationSchema.parse(parsed.observation);
    expect(validated.parseStatus).toBe("parsed");
    expect(parsed.kind).toBe("urlset");
    expect(validated.urlCount).toBe(4);
    expect(parsed.sameOriginUrls).toEqual([
      "https://example.com/",
      "https://example.com/baseline",
      "https://example.com/docs/getting-started",
    ]);
    expect(parsed.outOfOriginUrls).toEqual(["https://example.org/out-of-origin"]);
  });

  it("ignores XXE/DTD declarations and filters dangerous <loc> URLs", () => {
    const hostileXml = `<?xml version="1.0"?>
<!DOCTYPE foo [ <!ENTITY xxe SYSTEM "file:///etc/passwd"> ]>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.com/safe?drop=1</loc></url>
  <url><loc>&xxe;</loc></url>
  <url><loc>http://127.0.0.1/internal</loc></url>
  <url><loc>javascript:alert(1)</loc></url>
</urlset>`;

    const parsed = parseSitemapXml("https://example.com/sitemap.xml", hostileXml, 200);
    const validated = SitemapObservationSchema.parse(parsed.observation);
    expect(validated.urlCount).toBe(1);
    expect(parsed.urls).toEqual(["https://example.com/safe"]);
    expect(validated.errors.some((e) => e.includes("DTD/ENTITY"))).toBe(true);
  });

  it("handles malformed/truncated XML cleanly without throwing", () => {
    const truncated = `<urlset><url><loc>https://example.com/incomplete`;
    const parsed = parseSitemapXml("https://example.com/sitemap.xml", truncated, 200);
    const validated = SitemapObservationSchema.parse(parsed.observation);
    expect(validated.parseStatus).toBe("malformed");
    expect(validated.errors.length).toBeGreaterThan(0);

    const notXml = `<html><body>not a sitemap</body></html>`;
    const parsedNon = parseSitemapXml("https://example.com/sitemap.xml", notXml, 200);
    expect(parsedNon.observation.parseStatus).toBe("malformed");
    expect(parsedNon.kind).toBe("unknown");
  });
});
