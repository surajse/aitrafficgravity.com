import { execFile } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { brotliCompressSync, deflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  executePinnedHttpRequest,
  resolveRedirectLocation,
  validateRedirectUrl,
  type DnsResolver,
  type ValidatedTarget,
} from "../../packages/audit/src/index.js";
import { AuditReportSchema, ROBOTS_NON_SECURITY_NOTE } from "../../packages/schemas/src/index.js";

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const CLI_ENTRY = resolve(REPO_ROOT, "cli/gravity/dist/index.js");
const HTML_FIXTURES = resolve(REPO_ROOT, "tests/fixtures/html");

interface SubprocessResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

function runCompiledCli(args: readonly string[]): Promise<SubprocessResult> {
  return new Promise((resolvePromise) => {
    execFile(
      process.execPath,
      [CLI_ENTRY, ...args],
      { cwd: REPO_ROOT, timeout: 10_000 },
      (error, stdout, stderr) => {
        if (error === null) {
          resolvePromise({ code: 0, stdout, stderr });
          return;
        }
        const exitCode = typeof error.code === "number" ? error.code : 1;
        resolvePromise({ code: exitCode, stdout, stderr });
      },
    );
  });
}

function makeLoopbackTarget(port: number, path: string): ValidatedTarget {
  return {
    ok: true,
    url: `http://127.0.0.1:${port}${path}`,
    origin: `http://127.0.0.1:${port}`,
    protocol: "http:",
    hostname: "127.0.0.1",
    port,
    validatedAddresses: [{ address: "127.0.0.1", family: 4 }],
  };
}

describe("Security E2E: compiled CLI subprocess", () => {
  it("exits 0 for --help, audit --help, and --version", async () => {
    expect((await runCompiledCli(["--help"])).code).toBe(0);
    expect((await runCompiledCli(["audit", "--help"])).code).toBe(0);
    expect((await runCompiledCli(["--version"])).code).toBe(0);
  });

  it("audits all 4 synthetic HTML fixtures cleanly with schema validity and safe Markdown", async () => {
    const fixtureNames = [
      "baseline.html",
      "malformed.html",
      "prompt-injection.html",
      "oversized-sample.html",
    ] as const;

    for (const name of fixtureNames) {
      const fixturePath = resolve(HTML_FIXTURES, name);
      const jsonRun = await runCompiledCli(["audit", "--fixture", fixturePath, "--format", "json"]);
      expect(jsonRun.code, `JSON run failed for ${name}: ${jsonRun.stderr}`).toBe(0);
      const report = AuditReportSchema.parse(JSON.parse(jsonRun.stdout));
      expect(report.mode).toBe("local_fixture");
      expect(
        report.limitations.some((line) => line.includes("robots.txt")),
        `Missing robots non-security limitation in ${name}`,
      ).toBe(true);

      const mdRun = await runCompiledCli([
        "audit",
        "--fixture",
        fixturePath,
        "--format",
        "markdown",
      ]);
      expect(mdRun.code, `Markdown run failed for ${name}: ${mdRun.stderr}`).toBe(0);
      expect(mdRun.stdout).toContain(ROBOTS_NON_SECURITY_NOTE);
      expect(mdRun.stdout).not.toContain("<script>");
      expect(mdRun.stdout).not.toContain("169.254.169.254");
    }
  });

  it("produces deterministic JSON output ignoring timestamps on repeated fixture runs", async () => {
    const fixturePath = resolve(HTML_FIXTURES, "baseline.html");
    const run1 = await runCompiledCli(["audit", "--fixture", fixturePath, "--format", "json"]);
    const run2 = await runCompiledCli(["audit", "--fixture", fixturePath, "--format", "json"]);
    expect(run1.code).toBe(0);
    expect(run2.code).toBe(0);

    const parsed1 = AuditReportSchema.parse(JSON.parse(run1.stdout));
    const parsed2 = AuditReportSchema.parse(JSON.parse(run2.stdout));
    const stripTime = (r: typeof parsed1) => ({ ...r, startedAt: "", finishedAt: "" });
    expect(stripTime(parsed2)).toEqual(stripTime(parsed1));
  });

  it("rejects oversized local fixture files when exceeding --max-bytes", async () => {
    const fixturePath = resolve(HTML_FIXTURES, "oversized-sample.html");
    const res = await runCompiledCli([
      "audit",
      "--fixture",
      fixturePath,
      "--max-bytes",
      "1024",
      "--format",
      "json",
    ]);
    expect(res.code).toBe(1);
    expect(res.stderr).toContain("exceeds maxBytesPerResponse");
  });

  it("refuses SSRF target matrix in the compiled CLI binary", async () => {
    const blockedTargets = [
      "http://127.0.0.1/",
      "http://[::1]/",
      "http://2130706433/",
      "http://0177.0.0.1/",
      "http://169.254.169.254/latest/meta-data/",
      "http://metadata.google.internal/",
      "http://localhost./",
      "https://user:pass@example.com/",
      "file:///etc/passwd",
    ];

    for (const target of blockedTargets) {
      const res = await runCompiledCli(["audit", target]);
      expect(res.code, `Expected non-zero exit for SSRF target ${target}`).not.toBe(0);
      expect(res.stderr.length).toBeGreaterThan(0);
    }
  });
});

describe("Security hardening: deflate & brotli decompression bombs", () => {
  let server: Server;
  let port: number;

  beforeAll(async () => {
    const largePayload = Buffer.alloc(256 * 1024, "B");
    const deflateBomb = deflateSync(largePayload);
    const brotliBomb = brotliCompressSync(largePayload);

    server = createServer((req, res) => {
      if (req.url === "/deflate-bomb") {
        res.writeHead(200, {
          "Content-Type": "text/plain",
          "Content-Encoding": "deflate",
          "Content-Length": String(deflateBomb.length),
        });
        res.end(deflateBomb);
        return;
      }
      if (req.url === "/brotli-bomb") {
        res.writeHead(200, {
          "Content-Type": "text/plain",
          "Content-Encoding": "br",
          "Content-Length": String(brotliBomb.length),
        });
        res.end(brotliBomb);
        return;
      }
      res.writeHead(404);
      res.end("not found");
    });

    await new Promise<void>((resolvePromise) => {
      server.listen(0, "127.0.0.1", () => {
        resolvePromise();
      });
    });
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolvePromise, rejectPromise) => {
      server.close((err) => {
        if (err) {
          rejectPromise(err);
          return;
        }
        resolvePromise();
      });
    });
  });

  const allowLocalOnly = (current: string, loc: string) => {
    const resolved = resolveRedirectLocation(current, loc);
    if (!resolved.ok) {
      return Promise.resolve(resolved);
    }
    return Promise.resolve({
      ok: true as const,
      target: makeLoopbackTarget(port, resolved.pathname),
    });
  };

  it("aborts deflate decompression bombs exceeding maxBytesPerResponse", async () => {
    const res = await executePinnedHttpRequest(makeLoopbackTarget(port, "/deflate-bomb"), {
      timeoutMs: 2_000,
      maxBytesPerResponse: 4_096,
      maxRedirects: 1,
      userAgent: "AITrafficGravity-SecurityTest/0.0.0",
      validateRedirect: allowLocalOnly,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe("response_too_large");
    }
  });

  it("aborts brotli decompression bombs exceeding maxBytesPerResponse", async () => {
    const res = await executePinnedHttpRequest(makeLoopbackTarget(port, "/brotli-bomb"), {
      timeoutMs: 2_000,
      maxBytesPerResponse: 4_096,
      maxRedirects: 1,
      userAgent: "AITrafficGravity-SecurityTest/0.0.0",
      validateRedirect: allowLocalOnly,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe("response_too_large");
    }
  });
});

describe("Security hardening: DNS-rebinding redirect hops", () => {
  it("blocks redirect hop 2 when DNS rebinds to RFC1918 or IPv4-mapped loopback", async () => {
    let callCount = 0;
    const rebindRfc1918 = vi.fn<DnsResolver>(() => {
      callCount += 1;
      if (callCount === 1) {
        return Promise.resolve([{ address: "93.184.216.34", family: 4 }]);
      }
      return Promise.resolve([{ address: "10.0.0.1", family: 4 }]);
    });

    const firstHop = await validateRedirectUrl(
      "https://example.com/",
      "https://example.com/step-1",
      rebindRfc1918,
    );
    expect(firstHop.ok).toBe(true);
    const secondHop = await validateRedirectUrl(
      "https://example.com/step-1",
      "https://example.com/step-2",
      rebindRfc1918,
    );
    expect(secondHop.ok).toBe(false);
    if (!secondHop.ok) {
      expect(secondHop.reason).toBe("dns_contains_blocked_ip");
    }
    expect(rebindRfc1918).toHaveBeenCalledTimes(2);

    const rebindMappedIpv6: DnsResolver = () =>
      Promise.resolve([{ address: "::ffff:127.0.0.1", family: 6 }]);
    const mappedHop = await validateRedirectUrl(
      "https://example.com/step-1",
      "https://example.com/step-2",
      rebindMappedIpv6,
    );
    expect(mappedHop.ok).toBe(false);
    if (!mappedHop.ok) {
      expect(mappedHop.reason).toBe("dns_contains_blocked_ip");
    }
  });
});
