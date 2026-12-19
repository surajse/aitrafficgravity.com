import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AuditReportSchema, RequestObservationSchema } from "@aitrafficgravity/schemas";
import { runCli, type CliIo } from "../src/cli.js";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");
const BASELINE_FIXTURE = resolve(REPO_ROOT, "tests/fixtures/html/baseline.html");
const MALFORMED_FIXTURE = resolve(REPO_ROOT, "tests/fixtures/html/malformed.html");
const NGINX_LOG_FIXTURE = resolve(REPO_ROOT, "tests/fixtures/logs/nginx-combined.log");
const CF_LOG_FIXTURE = resolve(REPO_ROOT, "tests/fixtures/logs/cloudflare-http.jsonl");

function createCaptureIo(extra: Partial<CliIo> = {}) {
  let out = "";
  let err = "";
  const io: CliIo = {
    stdout: (chunk) => {
      out += chunk;
    },
    stderr: (chunk) => {
      err += chunk;
    },
    now: () => new Date("2026-12-19T12:00:00Z"),
    ...extra,
  };
  return {
    io,
    getStdout: () => out,
    getStderr: () => err,
  };
}

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe("gravity CLI", () => {
  it("prints root help, audit help, and version with exit code 0", async () => {
    const rootHelp = createCaptureIo();
    expect(await runCli(["--help"], rootHelp.io)).toBe(0);
    expect(rootHelp.getStdout()).toContain("Examples:");
    expect(rootHelp.getStdout()).toContain("robots.txt is not a");

    const auditHelp = createCaptureIo();
    expect(await runCli(["audit", "--help"], auditHelp.io)).toBe(0);
    expect(auditHelp.getStdout()).toContain("--fixture <path>");
    expect(auditHelp.getStdout()).toContain("--max-pages");

    const version = createCaptureIo();
    expect(await runCli(["--version"], version.io)).toBe(0);
    expect(version.getStdout().trim()).toBe("0.0.0");
  });

  it("audits local HTML fixtures offline in json, markdown, and both modes deterministically", async () => {
    const cap1 = createCaptureIo();
    const code1 = await runCli(
      ["audit", "--fixture", BASELINE_FIXTURE, "--format", "json"],
      cap1.io,
    );
    expect(code1).toBe(0);
    const report1 = AuditReportSchema.parse(JSON.parse(cap1.getStdout()));
    expect(report1.mode).toBe("local_fixture");
    expect(report1.status).toBe("completed");
    expect(report1.pages[0]?.structuredDataStatus).toBe("valid");

    const cap2 = createCaptureIo();
    const code2 = await runCli(
      ["audit", "--fixture", BASELINE_FIXTURE, "--format", "json"],
      cap2.io,
    );
    expect(code2).toBe(0);
    expect(cap2.getStdout()).toBe(cap1.getStdout());

    const tempDir = await mkdtemp(resolve(tmpdir(), "gravity-cli-test-"));
    tempDirs.push(tempDir);
    const outBase = resolve(tempDir, "malformed-report");

    const capBoth = createCaptureIo();
    const codeBoth = await runCli(
      ["audit", "--fixture", MALFORMED_FIXTURE, "--format", "both", "--output", outBase],
      capBoth.io,
    );
    expect(codeBoth).toBe(0);

    const jsonText = await readFile(`${outBase}.json`, "utf8");
    const mdText = await readFile(`${outBase}.md`, "utf8");
    const malformedReport = AuditReportSchema.parse(JSON.parse(jsonText));
    expect(malformedReport.findings.length).toBeGreaterThan(0);
    expect(mdText).toContain("# AITrafficGravity Audit Report");
    expect(mdText).toContain("## Limitations");
  });

  it("crawls public URLs via injected fetcher obeying CrawlBudget, robots.txt, and sitemaps", async () => {
    const responses = new Map<string, { status: number; contentType: string; body: string }>([
      [
        "https://example.com/robots.txt",
        {
          status: 200,
          contentType: "text/plain",
          body: [
            "User-agent: *",
            "Disallow: /blocked",
            "Sitemap: https://example.com/sitemap.xml",
          ].join("\n"),
        },
      ],
      [
        "https://example.com/sitemap.xml",
        {
          status: 200,
          contentType: "application/xml",
          body: `<urlset><url><loc>https://example.com/</loc></url><url><loc>https://example.com/about</loc></url></urlset>`,
        },
      ],
      [
        "https://example.com/",
        {
          status: 200,
          contentType: "text/html",
          body: `<!doctype html><html lang="en"><head><title>Home</title><meta name="description" content="Home page"><link rel="canonical" href="https://example.com/"></head><body><h1>Home</h1><a href="/about">About</a><a href="/blocked">Blocked</a></body></html>`,
        },
      ],
      [
        "https://example.com/about",
        {
          status: 200,
          contentType: "text/html",
          body: `<!doctype html><html lang="en"><head><title>About</title><meta name="description" content="About page"><link rel="canonical" href="https://example.com/about"></head><body><h1>About</h1></body></html>`,
        },
      ],
    ]);

    const requestedUrls: string[] = [];
    const cap = createCaptureIo({
      publicAuditDeps: {
        now: () => new Date("2026-12-19T12:00:00Z"),
        fetcher: (url) => {
          requestedUrls.push(url);
          const entry = responses.get(url);
          if (entry === undefined) {
            return Promise.resolve({
              ok: false as const,
              reason: "network_error" as const,
              detail: `Unexpected URL: ${url}`,
            });
          }
          const body = Buffer.from(entry.body, "utf8");
          return Promise.resolve({
            ok: true as const,
            url,
            finalUrl: url,
            statusCode: entry.status,
            contentType: entry.contentType,
            headers: { "content-type": entry.contentType },
            body,
            wireBytesReceived: body.length,
            bytesReceived: body.length,
            redirectsFollowed: 0,
          });
        },
      },
    });

    const code = await runCli(
      ["audit", "https://example.com", "--max-pages", "5", "--max-depth", "1", "--format", "json"],
      cap.io,
    );
    expect(code).toBe(0);
    const report = AuditReportSchema.parse(JSON.parse(cap.getStdout()));
    expect(report.mode).toBe("public_url");
    expect(report.status).toBe("partial"); // /blocked skipped cleanly by robots.txt preference
    expect(report.robots?.parseStatus).toBe("parsed");
    expect(report.sitemaps[0]?.urlCount).toBe(2);
    expect(requestedUrls).toContain("https://example.com/about");
    expect(requestedUrls).not.toContain("https://example.com/blocked");
  });

  it("refuses SSRF-blocked targets and invalid/unbounded flags with non-zero exit codes", async () => {
    const loopback = createCaptureIo();
    expect(await runCli(["audit", "http://127.0.0.1:8080/"], loopback.io)).toBe(1);
    expect(loopback.getStderr()).toContain("SSRF policy");

    const metadata = createCaptureIo();
    expect(await runCli(["audit", "http://169.254.169.254/latest/meta-data/"], metadata.io)).toBe(
      1,
    );
    expect(metadata.getStderr()).toContain("SSRF policy");

    const unbounded = createCaptureIo();
    expect(
      await runCli(["audit", "--fixture", BASELINE_FIXTURE, "--max-pages", "9999"], unbounded.io),
    ).toBe(2);
    expect(unbounded.getStderr()).toContain("Invalid audit configuration");

    const badFlag = createCaptureIo();
    expect(await runCli(["audit", "--unknown-flag"], badFlag.io)).toBe(2);

    const conflict = createCaptureIo();
    expect(
      await runCli(["audit", "https://example.com", "--fixture", BASELINE_FIXTURE], conflict.io),
    ).toBe(2);

    const missingFile = createCaptureIo();
    expect(
      await runCli(["audit", "--fixture", "tests/fixtures/html/nope.html"], missingFile.io),
    ).toBe(1);
  });

  it("supports gravity import --help and imports both fixture log formats in json, markdown, and ndjson", async () => {
    const helpCap = createCaptureIo();
    expect(await runCli(["import", "--help"], helpCap.io)).toBe(0);
    expect(helpCap.getStdout()).toContain("nginx_combined");
    expect(helpCap.getStdout()).toContain("cloudflare_http_jsonl");

    const nginxJson = createCaptureIo();
    expect(
      await runCli(
        [
          "import",
          "--file",
          NGINX_LOG_FIXTURE,
          "--format-in",
          "nginx_combined",
          "--export",
          "json",
        ],
        nginxJson.io,
      ),
    ).toBe(0);
    expect(nginxJson.getStdout()).toContain('"sourceKind": "nginx_combined"');
    expect(nginxJson.getStdout()).toContain('"rawContentRetained": false');
    expect(nginxJson.getStdout()).not.toContain("192.0.2.10");

    const cfMd = createCaptureIo();
    expect(
      await runCli(
        [
          "import",
          "--file",
          CF_LOG_FIXTURE,
          "--format-in",
          "cloudflare_http_jsonl",
          "--export",
          "markdown",
        ],
        cfMd.io,
      ),
    ).toBe(0);
    expect(cfMd.getStdout()).toContain("# AITrafficGravity Log Import Preview");

    const tempDir = await mkdtemp(resolve(tmpdir(), "gravity-import-test-"));
    tempDirs.push(tempDir);
    const outFile = resolve(tempDir, "events.ndjson");
    const ndjsonCap = createCaptureIo();
    expect(
      await runCli(
        [
          "import",
          "--file",
          CF_LOG_FIXTURE,
          "--format-in",
          "cloudflare_http_jsonl",
          "--export",
          "ndjson",
          "--output",
          outFile,
        ],
        ndjsonCap.io,
      ),
    ).toBe(0);
    const lines = (await readFile(outFile, "utf8")).trim().split("\n");
    expect(lines.length).toBe(5);
    for (const line of lines) {
      expect(() => RequestObservationSchema.parse(JSON.parse(line))).not.toThrow();
    }

    const badFormat = createCaptureIo();
    expect(
      await runCli(["import", "--file", NGINX_LOG_FIXTURE, "--format-in", "apache"], badFormat.io),
    ).toBe(2);

    const missing = createCaptureIo();
    expect(
      await runCli(
        ["import", "--file", "tests/fixtures/logs/nope.log", "--format-in", "nginx_combined"],
        missing.io,
      ),
    ).toBe(1);

    const tooLarge = createCaptureIo();
    expect(
      await runCli(
        [
          "import",
          "--file",
          NGINX_LOG_FIXTURE,
          "--format-in",
          "nginx_combined",
          "--max-file-bytes",
          "10",
        ],
        tooLarge.io,
      ),
    ).toBe(1);
    expect(tooLarge.getStderr()).toContain("exceeds max-file-bytes");
  });
});
