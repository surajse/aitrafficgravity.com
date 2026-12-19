import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  CrawlBudget,
  executePinnedHttpRequest,
  fetchUrl,
  resolveRedirectLocation,
  type DnsResolver,
  type ValidatedTarget,
} from "../src/index.js";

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

describe("CrawlBudget", () => {
  it("enforces maxPages, maxDepth, and deduplication deterministically", () => {
    const budget = new CrawlBudget({ maxPages: 2, maxDepth: 1 });
    expect(budget.tryConsume("https://example.com/", 0)).toEqual({ allowed: true });
    expect(budget.tryConsume("https://example.com/", 0)).toEqual({
      allowed: false,
      reason: "already_visited",
    });
    expect(budget.tryConsume("https://example.com/deep", 2)).toEqual({
      allowed: false,
      reason: "max_depth_exceeded",
    });
    expect(budget.tryConsume("https://example.com/a", 1)).toEqual({ allowed: true });
    expect(budget.tryConsume("https://example.com/b", 1)).toEqual({
      allowed: false,
      reason: "max_pages_exceeded",
    });
    expect(budget.pagesConsumed()).toBe(2);
    expect(budget.remainingPages()).toBe(0);
    expect(budget.hasVisited("https://example.com/a")).toBe(true);
  });

  it("rejects invalid constructor limits and negative depth", () => {
    expect(() => new CrawlBudget({ maxPages: 0, maxDepth: 1 })).toThrow(RangeError);
    expect(() => new CrawlBudget({ maxPages: 1, maxDepth: -1 })).toThrow(RangeError);
    const budget = new CrawlBudget({ maxPages: 5, maxDepth: 2 });
    expect(budget.tryConsume("https://example.com/", -1)).toEqual({
      allowed: false,
      reason: "invalid_depth",
    });
  });
});

describe("fetchUrl strict SSRF guard (production path)", () => {
  it("blocks loopback and cloud metadata URLs before opening any socket", async () => {
    const resolver = vi.fn<DnsResolver>(() =>
      Promise.reject(new Error("Resolver must not run for literal blocked IPs")),
    );

    const loopback = await fetchUrl("http://127.0.0.1:8080/", { resolver });
    expect(loopback.ok).toBe(false);
    expect(resolver).not.toHaveBeenCalled();

    const metadata = await fetchUrl("http://169.254.169.254/latest/meta-data/", { resolver });
    expect(metadata.ok).toBe(false);
    expect(resolver).not.toHaveBeenCalled();
  });

  it("fails closed on DNS returning private IP (rebinding simulation) and rejects CRLF user-agent", async () => {
    const rebindingResolver = vi.fn<DnsResolver>(() =>
      Promise.resolve([{ address: "10.0.0.5", family: 4 }]),
    );
    const blocked = await fetchUrl("https://example.com/", { resolver: rebindingResolver });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.reason).toBe("dns_contains_blocked_ip");
    }
    expect(rebindingResolver).toHaveBeenCalledTimes(1);

    const publicResolver: DnsResolver = () =>
      Promise.resolve([{ address: "93.184.216.34", family: 4 }]);
    const badUa = await fetchUrl("https://example.com/", {
      resolver: publicResolver,
      userAgent: "BadAgent\r\nX-Test: 1",
    });
    expect(badUa.ok).toBe(false);
    if (!badUa.ok) {
      expect(badUa.reason).toBe("invalid_user_agent");
    }
  });
});

describe("executePinnedHttpRequest (local 127.0.0.1:0 integration tests)", () => {
  let server: Server;
  let port: number;
  let observedHostHeader = "";
  let observedUserAgent = "";

  const handleRequest = (req: IncomingMessage, res: ServerResponse): void => {
    const url = req.url ?? "/";
    observedHostHeader = req.headers.host ?? "";
    observedUserAgent = req.headers["user-agent"] ?? "";

    if (url === "/ok") {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Set-Cookie": "session=synthetic_secret_drop_me; HttpOnly",
        "WWW-Authenticate": "Basic realm=test",
        "X-Safe-Header": "ok-value",
      });
      res.end("<h1>Local OK</h1>");
      return;
    }

    if (url === "/redirect-1") {
      res.writeHead(302, { Location: "/redirect-2" });
      res.end();
      return;
    }

    if (url === "/redirect-2") {
      res.writeHead(301, { Location: "/ok" });
      res.end();
      return;
    }

    if (url === "/redirect-loop") {
      res.writeHead(302, { Location: "/redirect-loop" });
      res.end();
      return;
    }

    if (url === "/redirect-no-location") {
      res.writeHead(302);
      res.end();
      return;
    }

    if (url === "/redirect-private") {
      res.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" });
      res.end();
      return;
    }

    if (url === "/slow") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.write("partial-");
      const stall = setTimeout(() => {
        if (!res.writableEnded && !res.destroyed) {
          res.end("late");
        }
      }, 2_000);
      res.on("close", () => {
        clearTimeout(stall);
      });
      return;
    }

    if (url === "/oversized-stream") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      const chunk = Buffer.alloc(16 * 1024, "A");
      for (let i = 0; i < 8; i += 1) {
        res.write(chunk);
      }
      res.end();
      return;
    }

    if (url === "/oversized-content-length") {
      res.writeHead(200, {
        "Content-Type": "text/plain",
        "Content-Length": String(10 * 1024 * 1024),
      });
      res.end("tiny");
      return;
    }

    if (url === "/gzip-bomb") {
      const expanded = Buffer.alloc(256 * 1024, "Z");
      const compressed = gzipSync(expanded);
      res.writeHead(200, {
        "Content-Type": "text/plain",
        "Content-Encoding": "gzip",
        "Content-Length": String(compressed.length),
      });
      res.end(compressed);
      return;
    }

    if (url === "/stacked-encoding") {
      res.writeHead(200, {
        "Content-Type": "text/plain",
        "Content-Encoding": "gzip, br",
      });
      res.end("bad");
      return;
    }

    res.writeHead(404);
    res.end("Not found");
  };

  beforeAll(async () => {
    server = createServer(handleRequest);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        resolve();
      });
    });
    const addr = server.address() as AddressInfo;
    port = addr.port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) {
          reject(err);
          return;
        }
        resolve();
      });
    });
  });

  const makeLocalRedirectValidator = (targetPort: number) => (current: string, loc: string) => {
    const resolved = resolveRedirectLocation(current, loc);
    if (!resolved.ok) {
      return Promise.resolve(resolved);
    }
    if (resolved.hostname !== "127.0.0.1" || resolved.port !== targetPort) {
      return Promise.resolve({
        ok: false as const,
        reason: "cross_origin_redirect_blocked" as const,
        detail: `Blocked redirect outside local test server: ${resolved.origin}`,
      });
    }
    return Promise.resolve({
      ok: true as const,
      target: makeLoopbackTarget(targetPort, resolved.pathname),
    });
  };

  it("fetches via pinned address, preserves Host/User-Agent, and strips sensitive headers", async () => {
    const result = await executePinnedHttpRequest(makeLoopbackTarget(port, "/ok"), {
      timeoutMs: 2_000,
      maxBytesPerResponse: 4_096,
      maxRedirects: 3,
      userAgent: "AITrafficGravity-Test/0.0.0",
      validateRedirect: makeLocalRedirectValidator(port),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.statusCode).toBe(200);
      expect(result.body.toString("utf8")).toBe("<h1>Local OK</h1>");
      expect(result.headers["set-cookie"]).toBeUndefined();
      expect(result.headers["www-authenticate"]).toBeUndefined();
      expect(result.headers["x-safe-header"]).toBe("ok-value");
      expect(observedHostHeader).toBe(`127.0.0.1:${port}`);
      expect(observedUserAgent).toBe("AITrafficGravity-Test/0.0.0");
    }
  });

  it("follows manual redirects within cap and enforces maxRedirects / missing Location / blocked targets", async () => {
    const okChain = await executePinnedHttpRequest(makeLoopbackTarget(port, "/redirect-1"), {
      timeoutMs: 2_000,
      maxBytesPerResponse: 4_096,
      maxRedirects: 3,
      userAgent: "AITrafficGravity-Test/0.0.0",
      validateRedirect: makeLocalRedirectValidator(port),
    });
    expect(okChain.ok).toBe(true);
    if (okChain.ok) {
      expect(okChain.redirectsFollowed).toBe(2);
      expect(okChain.finalUrl).toBe(`http://127.0.0.1:${port}/ok`);
    }

    const tooMany = await executePinnedHttpRequest(makeLoopbackTarget(port, "/redirect-loop"), {
      timeoutMs: 2_000,
      maxBytesPerResponse: 4_096,
      maxRedirects: 2,
      userAgent: "AITrafficGravity-Test/0.0.0",
      validateRedirect: makeLocalRedirectValidator(port),
    });
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) {
      expect(tooMany.reason).toBe("too_many_redirects");
    }

    const missingLoc = await executePinnedHttpRequest(
      makeLoopbackTarget(port, "/redirect-no-location"),
      {
        timeoutMs: 2_000,
        maxBytesPerResponse: 4_096,
        maxRedirects: 2,
        userAgent: "AITrafficGravity-Test/0.0.0",
        validateRedirect: makeLocalRedirectValidator(port),
      },
    );
    expect(missingLoc.ok).toBe(false);
    if (!missingLoc.ok) {
      expect(missingLoc.reason).toBe("missing_redirect_location");
    }

    const blockedMeta = await executePinnedHttpRequest(
      makeLoopbackTarget(port, "/redirect-private"),
      {
        timeoutMs: 2_000,
        maxBytesPerResponse: 4_096,
        maxRedirects: 2,
        userAgent: "AITrafficGravity-Test/0.0.0",
        validateRedirect: makeLocalRedirectValidator(port),
      },
    );
    expect(blockedMeta.ok).toBe(false);
  });

  it("aborts slow-drip responses on timeoutMs", async () => {
    const result = await executePinnedHttpRequest(makeLoopbackTarget(port, "/slow"), {
      timeoutMs: 150,
      maxBytesPerResponse: 4_096,
      maxRedirects: 1,
      userAgent: "AITrafficGravity-Test/0.0.0",
      validateRedirect: makeLocalRedirectValidator(port),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("timeout");
    }
  });

  it("enforces maxBytesPerResponse on Content-Length, raw stream, and gzip decompression bomb", async () => {
    const cl = await executePinnedHttpRequest(
      makeLoopbackTarget(port, "/oversized-content-length"),
      {
        timeoutMs: 2_000,
        maxBytesPerResponse: 4_096,
        maxRedirects: 1,
        userAgent: "AITrafficGravity-Test/0.0.0",
        validateRedirect: makeLocalRedirectValidator(port),
      },
    );
    expect(cl.ok).toBe(false);
    if (!cl.ok) {
      expect(cl.reason).toBe("response_too_large");
    }

    const stream = await executePinnedHttpRequest(makeLoopbackTarget(port, "/oversized-stream"), {
      timeoutMs: 2_000,
      maxBytesPerResponse: 4_096,
      maxRedirects: 1,
      userAgent: "AITrafficGravity-Test/0.0.0",
      validateRedirect: makeLocalRedirectValidator(port),
    });
    expect(stream.ok).toBe(false);
    if (!stream.ok) {
      expect(stream.reason).toBe("response_too_large");
    }

    const bomb = await executePinnedHttpRequest(makeLoopbackTarget(port, "/gzip-bomb"), {
      timeoutMs: 2_000,
      maxBytesPerResponse: 4_096,
      maxRedirects: 1,
      userAgent: "AITrafficGravity-Test/0.0.0",
      validateRedirect: makeLocalRedirectValidator(port),
    });
    expect(bomb.ok).toBe(false);
    if (!bomb.ok) {
      expect(bomb.reason).toBe("response_too_large");
    }
  });

  it("rejects stacked content-encoding chains", async () => {
    const res = await executePinnedHttpRequest(makeLoopbackTarget(port, "/stacked-encoding"), {
      timeoutMs: 2_000,
      maxBytesPerResponse: 4_096,
      maxRedirects: 1,
      userAgent: "AITrafficGravity-Test/0.0.0",
      validateRedirect: makeLocalRedirectValidator(port),
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe("unsupported_content_encoding");
    }
  });
});
