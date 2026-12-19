import { lookup as dnsLookup } from "node:dns/promises";
import type { LookupAddress, LookupOptions } from "node:dns";
import { request as httpRequest, type IncomingHttpHeaders, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import {
  createBrotliDecompress,
  createGunzip,
  createInflate,
  type BrotliDecompress,
  type Gunzip,
  type Inflate,
} from "node:zlib";
import { AUDIT_CONFIG_LIMITS, DEFAULT_AUDIT_USER_AGENT } from "@aitrafficgravity/schemas";
import {
  validateRedirectUrl,
  validateTargetUrl,
  type DnsAddress,
  type DnsResolver,
  type SsrfRejectionReason,
  type ValidateRedirectOptions,
  type ValidatedTarget,
} from "./ssrf-guard.js";

const REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308]);

const STRIPPED_RESPONSE_HEADERS = new Set([
  "set-cookie",
  "cookie",
  "authorization",
  "proxy-authorization",
  "www-authenticate",
  "proxy-authenticate",
]);

const MAX_HEADER_VALUE_LENGTH = 1024;

export type FetchErrorReason =
  | SsrfRejectionReason
  | "invalid_user_agent"
  | "timeout"
  | "response_too_large"
  | "too_many_redirects"
  | "missing_redirect_location"
  | "unsupported_content_encoding"
  | "decompression_failed"
  | "network_error";

export interface FetchSuccess {
  readonly ok: true;
  readonly url: string;
  readonly finalUrl: string;
  readonly statusCode: number;
  readonly contentType: string | null;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Buffer;
  readonly wireBytesReceived: number;
  readonly bytesReceived: number;
  readonly redirectsFollowed: number;
}

export interface FetchFailure {
  readonly ok: false;
  readonly reason: FetchErrorReason;
  readonly detail: string;
  readonly statusCode?: number;
}

export type FetchResult = FetchSuccess | FetchFailure;

export interface FetcherConfig {
  readonly timeoutMs?: number;
  readonly maxBytesPerResponse?: number;
  readonly maxRedirects?: number;
  readonly sameOriginOnly?: boolean;
  readonly allowHttpsToHttpDowngrade?: boolean;
  readonly userAgent?: string;
  readonly stripQuery?: boolean;
  readonly resolver?: DnsResolver;
}

export interface PinnedRequestOptions {
  readonly timeoutMs: number;
  readonly maxBytesPerResponse: number;
  readonly maxRedirects: number;
  readonly userAgent: string;
  readonly validateRedirect: (
    currentUrl: string,
    locationHeader: string,
  ) => Promise<{ readonly ok: true; readonly target: ValidatedTarget } | FetchFailure>;
}

/**
 * Default DNS resolver wrapping Node's `dns.lookup({ all: true, verbatim: true })`.
 * Fails closed if any returned address family is not 4 or 6.
 */
export function createNodeDnsResolver(): DnsResolver {
  return async (hostname: string): Promise<readonly DnsAddress[]> => {
    const records = await dnsLookup(hostname, { all: true, verbatim: true });
    return records.map((record) => {
      if (record.family !== 4 && record.family !== 6) {
        throw new Error(`Unexpected DNS address family: ${String(record.family)}`);
      }
      return { address: record.address, family: record.family };
    });
  };
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function formatHostHeader(target: ValidatedTarget): string {
  const isDefaultPort =
    (target.protocol === "https:" && target.port === 443) ||
    (target.protocol === "http:" && target.port === 80);
  const host = target.hostname.includes(":") ? `[${target.hostname}]` : target.hostname;
  return isDefaultPort ? host : `${host}:${target.port}`;
}

function sanitizeHeaders(raw: IncomingHttpHeaders): Record<string, string> {
  const sanitized: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    const lower = key.toLowerCase();
    if (STRIPPED_RESPONSE_HEADERS.has(lower) || value === undefined) {
      continue;
    }
    const joined = Array.isArray(value) ? value.join(", ") : value;
    sanitized[lower] =
      joined.length > MAX_HEADER_VALUE_LENGTH ? joined.slice(0, MAX_HEADER_VALUE_LENGTH) : joined;
  }
  return sanitized;
}

function parseSingleContentEncoding(
  headerValue: string | string[] | undefined,
): { ok: true; encoding: "identity" | "gzip" | "deflate" | "br" } | { ok: false; detail: string } {
  if (headerValue === undefined) {
    return { ok: true, encoding: "identity" };
  }
  const raw = Array.isArray(headerValue) ? headerValue.join(",") : headerValue;
  const parts = raw
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0);

  if (parts.length === 0) {
    return { ok: true, encoding: "identity" };
  }
  if (parts.length > 1) {
    return {
      ok: false,
      detail: `Stacked content encodings are rejected: "${raw}".`,
    };
  }
  const single = parts[0];
  if (single === "identity") {
    return { ok: true, encoding: "identity" };
  }
  if (single === "gzip" || single === "x-gzip") {
    return { ok: true, encoding: "gzip" };
  }
  if (single === "deflate") {
    return { ok: true, encoding: "deflate" };
  }
  if (single === "br") {
    return { ok: true, encoding: "br" };
  }
  return {
    ok: false,
    detail: `Unsupported content encoding: "${single ?? ""}".`,
  };
}

function createDecompressor(
  encoding: "gzip" | "deflate" | "br",
  maxOutputLength: number,
): Gunzip | Inflate | BrotliDecompress {
  if (encoding === "gzip") {
    return createGunzip({ maxOutputLength });
  }
  if (encoding === "deflate") {
    return createInflate({ maxOutputLength });
  }
  return createBrotliDecompress({ maxOutputLength });
}

type NodeLookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/**
 * Returns a `net.connect` lookup callback strictly pinned to the single
 * pre-validated IP address. Handles both `options.all === true` (Node 24
 * autoSelectFamily) and single-address callback forms without ever calling DNS.
 */
function createPinnedLookup(pinned: DnsAddress) {
  return (_hostname: string, options: LookupOptions, callback: NodeLookupCallback): void => {
    if (options.all === true) {
      callback(null, [{ address: pinned.address, family: pinned.family }]);
      return;
    }
    callback(null, pinned.address, pinned.family);
  };
}

function parseContentLength(header: string | string[] | undefined): number | null {
  if (header === undefined) {
    return null;
  }
  const raw = (Array.isArray(header) ? header[0] : header)?.trim();
  if (raw === undefined || !/^[0-9]+$/.test(raw)) {
    return null;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

interface SingleHopSuccess {
  readonly kind: "response";
  readonly statusCode: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: Buffer;
  readonly wireBytesReceived: number;
}

interface SingleHopRedirect {
  readonly kind: "redirect";
  readonly statusCode: number;
  readonly location: string | undefined;
}

type SingleHopResult = SingleHopSuccess | SingleHopRedirect | FetchFailure;

function performSinglePinnedHop(
  target: ValidatedTarget,
  options: {
    readonly userAgent: string;
    readonly maxBytesPerResponse: number;
    readonly remainingTimeoutMs: number;
  },
): Promise<SingleHopResult> {
  const pinned = target.validatedAddresses[0];
  if (pinned === undefined) {
    return Promise.resolve({
      ok: false,
      reason: "dns_empty_result",
      detail: "No validated IP address available for pinned connection.",
    });
  }
  if (options.remainingTimeoutMs <= 0) {
    return Promise.resolve({
      ok: false,
      reason: "timeout",
      detail: "Request exceeded timeout budget before connecting.",
    });
  }

  return new Promise<SingleHopResult>((resolve) => {
    let settled = false;
    let activeRes: IncomingMessage | undefined;
    let activeDecompressor: Gunzip | Inflate | BrotliDecompress | undefined;

    const finish = (result: SingleHopResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const parsedUrl = new URL(target.url);
    const isHttps = target.protocol === "https:";
    const requestFn = isHttps ? httpsRequest : httpRequest;
    const isIpLiteral = target.hostname.includes(":") || /^[0-9.]+$/.test(target.hostname);

    const req = requestFn(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port,
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method: "GET",
        agent: false,
        lookup: createPinnedLookup(pinned),
        ...(isHttps && !isIpLiteral ? { servername: target.hostname } : {}),
        headers: {
          Host: formatHostHeader(target),
          "User-Agent": options.userAgent,
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5",
          "Accept-Encoding": "gzip, deflate, br",
          Connection: "close",
        },
      },
      (res) => {
        activeRes = res;
        const statusCode = res.statusCode ?? 0;

        if (REDIRECT_STATUS_CODES.has(statusCode)) {
          const location =
            typeof res.headers.location === "string" ? res.headers.location : undefined;
          res.resume();
          res.destroy();
          finish({ kind: "redirect", statusCode, location });
          return;
        }

        const contentLength = parseContentLength(res.headers["content-length"]);
        if (contentLength !== null && contentLength > options.maxBytesPerResponse) {
          res.destroy();
          req.destroy();
          finish({
            ok: false,
            reason: "response_too_large",
            detail: `Content-Length (${contentLength}) exceeds maxBytesPerResponse (${options.maxBytesPerResponse}).`,
            statusCode,
          });
          return;
        }

        const encodingResult = parseSingleContentEncoding(res.headers["content-encoding"]);
        if (!encodingResult.ok) {
          res.destroy();
          req.destroy();
          finish({
            ok: false,
            reason: "unsupported_content_encoding",
            detail: encodingResult.detail,
            statusCode,
          });
          return;
        }

        let wireBytes = 0;
        let outputBytes = 0;
        const chunks: Buffer[] = [];

        const abortTooLarge = (label: string, size: number): void => {
          activeDecompressor?.destroy();
          res.destroy();
          req.destroy();
          finish({
            ok: false,
            reason: "response_too_large",
            detail: `${label} (${size}) exceeds maxBytesPerResponse (${options.maxBytesPerResponse}).`,
            statusCode,
          });
        };

        const toBuffer = (chunk: unknown): Buffer =>
          Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));

        const handleIdentityChunk = (chunk: Buffer): void => {
          if (settled) {
            return;
          }
          outputBytes += chunk.length;
          if (outputBytes <= options.maxBytesPerResponse) {
            chunks.push(chunk);
          }
        };

        res.on("data", (rawChunk: unknown) => {
          const chunk = toBuffer(rawChunk);
          wireBytes += chunk.length;
          if (wireBytes > options.maxBytesPerResponse) {
            abortTooLarge("Wire response size", wireBytes);
            return;
          }
          if (encodingResult.encoding === "identity") {
            handleIdentityChunk(chunk);
          }
        });

        res.on("error", (err) => {
          finish({
            ok: false,
            reason: "network_error",
            detail: `Response stream error: ${err.message}`,
            statusCode,
          });
        });

        if (encodingResult.encoding === "identity") {
          res.on("end", () => {
            finish({
              kind: "response",
              statusCode,
              headers: res.headers,
              body: Buffer.concat(chunks, outputBytes),
              wireBytesReceived: wireBytes,
            });
          });
          return;
        }

        const decompressor = createDecompressor(
          encodingResult.encoding,
          options.maxBytesPerResponse,
        );
        activeDecompressor = decompressor;

        decompressor.on("data", (rawChunk: unknown) => {
          const chunk = toBuffer(rawChunk);
          outputBytes += chunk.length;
          if (outputBytes > options.maxBytesPerResponse) {
            abortTooLarge("Decompressed response size", outputBytes);
            return;
          }
          chunks.push(chunk);
        });

        decompressor.on("error", (err) => {
          if (settled) {
            return;
          }
          const isMaxOutput =
            (err as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE" ||
            err.message.toLowerCase().includes("maxoutputlength");
          res.destroy();
          req.destroy();
          finish({
            ok: false,
            reason: isMaxOutput ? "response_too_large" : "decompression_failed",
            detail: isMaxOutput
              ? `Decompressed response exceeded maxBytesPerResponse (${options.maxBytesPerResponse}).`
              : `Failed to decompress ${encodingResult.encoding} response: ${err.message}`,
            statusCode,
          });
        });

        decompressor.on("end", () => {
          finish({
            kind: "response",
            statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks, outputBytes),
            wireBytesReceived: wireBytes,
          });
        });

        res.pipe(decompressor);
      },
    );

    const timer = setTimeout(() => {
      activeDecompressor?.destroy();
      activeRes?.destroy();
      req.destroy();
      finish({
        ok: false,
        reason: "timeout",
        detail: `Request timed out after ${options.remainingTimeoutMs}ms.`,
      });
    }, options.remainingTimeoutMs);

    req.on("error", (err) => {
      finish({
        ok: false,
        reason: "network_error",
        detail: `Request failed: ${err.message}`,
      });
    });

    req.end();
  });
}

/**
 * Low-level pinned HTTP(S) executor accepting an already-validated target and a
 * redirect-validation callback. Used internally by `fetchUrl` (strict SSRF policy)
 * and directly by local loopback integration tests so the production SSRF guard
 * never needs a loopback bypass flag.
 */
export async function executePinnedHttpRequest(
  initialTarget: ValidatedTarget,
  options: PinnedRequestOptions,
): Promise<FetchResult> {
  if (
    options.userAgent.length === 0 ||
    options.userAgent.length > AUDIT_CONFIG_LIMITS.maxUserAgentLength ||
    hasControlChars(options.userAgent)
  ) {
    return {
      ok: false,
      reason: "invalid_user_agent",
      detail: "User-Agent must be non-empty, bounded, and contain no control characters.",
    };
  }

  const deadline = Date.now() + options.timeoutMs;
  let currentTarget = initialTarget;
  let redirectsFollowed = 0;

  while (true) {
    const remainingTimeoutMs = deadline - Date.now();
    const hop = await performSinglePinnedHop(currentTarget, {
      userAgent: options.userAgent,
      maxBytesPerResponse: options.maxBytesPerResponse,
      remainingTimeoutMs,
    });

    if ("ok" in hop) {
      return hop;
    }

    if (hop.kind === "response") {
      const headers = sanitizeHeaders(hop.headers);
      return {
        ok: true,
        url: initialTarget.url,
        finalUrl: currentTarget.url,
        statusCode: hop.statusCode,
        contentType: headers["content-type"] ?? null,
        headers,
        body: hop.body,
        wireBytesReceived: hop.wireBytesReceived,
        bytesReceived: hop.body.length,
        redirectsFollowed,
      };
    }

    if (hop.location === undefined || hop.location.length === 0) {
      return {
        ok: false,
        reason: "missing_redirect_location",
        detail: `HTTP ${hop.statusCode} redirect missing Location header.`,
        statusCode: hop.statusCode,
      };
    }

    if (redirectsFollowed >= options.maxRedirects) {
      return {
        ok: false,
        reason: "too_many_redirects",
        detail: `Exceeded maximum redirect limit (${options.maxRedirects}).`,
        statusCode: hop.statusCode,
      };
    }

    const nextValidation = await options.validateRedirect(currentTarget.url, hop.location);
    if (!nextValidation.ok) {
      return nextValidation;
    }

    currentTarget = nextValidation.target;
    redirectsFollowed += 1;
  }
}

/**
 * Fetches a public HTTP(S) URL with strict fail-closed SSRF validation,
 * connection-bound IP pinning, manual redirect revalidation, and bounded
 * timeout/byte/decompression limits.
 *
 * Production guard has NO loopback or private-IP bypass flag.
 */
export async function fetchUrl(rawUrl: string, config: FetcherConfig = {}): Promise<FetchResult> {
  const timeoutMs = config.timeoutMs ?? AUDIT_CONFIG_LIMITS.timeoutMs.default;
  const maxBytesPerResponse =
    config.maxBytesPerResponse ?? AUDIT_CONFIG_LIMITS.maxBytesPerResponse.default;
  const maxRedirects = config.maxRedirects ?? AUDIT_CONFIG_LIMITS.maxRedirects.default;
  const userAgent = config.userAgent ?? DEFAULT_AUDIT_USER_AGENT;
  const stripQuery = config.stripQuery ?? true;
  const resolver = config.resolver ?? createNodeDnsResolver();

  const initialValidation = await validateTargetUrl(rawUrl, resolver, { stripQuery });
  if (!initialValidation.ok) {
    return initialValidation;
  }

  const redirectOptions: ValidateRedirectOptions = {
    stripQuery,
    sameOriginOnly: config.sameOriginOnly ?? true,
    allowHttpsToHttpDowngrade: config.allowHttpsToHttpDowngrade ?? false,
  };

  return executePinnedHttpRequest(initialValidation, {
    timeoutMs,
    maxBytesPerResponse,
    maxRedirects,
    userAgent,
    validateRedirect: async (currentUrl, locationHeader) => {
      const next = await validateRedirectUrl(currentUrl, locationHeader, resolver, redirectOptions);
      if (!next.ok) {
        return next;
      }
      return { ok: true, target: next };
    },
  });
}
