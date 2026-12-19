import {
  CRAWLER_EVIDENCE_LIMITATION,
  HttpMethodSchema,
  ImportBatchSchema,
  RequestObservationSchema,
  Sha256HexSchema,
  TELEMETRY_SCHEMA_VERSION,
  type ImportBatch,
  type RequestObservation,
} from "@aitrafficgravity/schemas";
import { PRE_CLASSIFICATION_NOTE } from "./nginx-combined.js";
import { minimizeRefererHost, normalizeRequestTarget, normalizeUserAgent } from "./normalize.js";

export const CLOUDFLARE_JSONL_PARSER_VERSION = "cloudflare-http-jsonl-1.0.0" as const;
export const CLOUDFLARE_JSONL_SCHEMA_VERSION = "cloudflare-http_requests-1" as const;

export const CLOUDFLARE_JSONL_LIMITS = {
  maxLineLength: { default: 8_192, max: 16_384 },
  maxLines: { default: 100_000, max: 200_000 },
  maxRejectionsRecorded: 500,
} as const;

export const CLOUDFLARE_JSONL_FORMAT_METADATA = {
  sourceKind: "cloudflare_http_jsonl",
  sourceSchemaVersion: CLOUDFLARE_JSONL_SCHEMA_VERSION,
  parserVersion: CLOUDFLARE_JSONL_PARSER_VERSION,
  specUrl: "https://developers.cloudflare.com/logs/reference/log-fields/zone/http_requests/",
  usedFields: [
    "EdgeStartTimestamp",
    "ClientRequestMethod",
    "ClientRequestURI_path_without_query",
    "EdgeResponseStatus",
    "EdgeResponseBytes",
    "ClientRequestReferer_host_only",
    "ClientRequestUserAgent_claim",
  ],
  droppedFields: [
    "ClientIP",
    "ClientRequestURI_query_string",
    "ClientRequestURI_fragment",
    "ClientRequestReferer_path_and_query",
    "cookies_auth_headers_and_all_unlisted_fields",
  ],
  timezoneBehavior:
    "Accepts RFC 3339 strings with explicit offset (Z or +/-HH:MM), UNIX seconds, or UNIX nanoseconds; normalizes to UTC ISO-8601.",
} as const;

export type CloudflareRejectionCode =
  | "line_too_long"
  | "invalid_json"
  | "invalid_record_type"
  | "invalid_timestamp"
  | "invalid_method"
  | "invalid_uri"
  | "invalid_status"
  | "invalid_bytes"
  | "schema_validation_failed";

export interface CloudflareLogRejection {
  lineNumber: number;
  code: CloudflareRejectionCode;
  reason: string;
}

export interface ParseCloudflareJsonlOptions {
  batchId: string;
  siteId?: string | null;
  startedAt: string;
  completedAt: string;
  rulesetVersion?: string;
  maxLineLength?: number;
  maxLines?: number;
  /**
   * Injectable SHA-256 hex digest function so @aitrafficgravity/log-import stays
   * runtime-agnostic (ADR-013). Node callers can pass crypto.createHash("sha256").
   */
  computeSha256: (input: string) => string;
}

export interface ParseCloudflareJsonlResult {
  metadata: typeof CLOUDFLARE_JSONL_FORMAT_METADATA;
  batch: ImportBatch;
  observations: RequestObservation[];
  rejections: CloudflareLogRejection[];
  rejectionsTruncated: boolean;
  lineLimitReached: boolean;
}

const RFC3339_WITH_OFFSET_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

function parseEdgeStartTimestamp(raw: unknown): string | null {
  if (typeof raw === "string") {
    if (!RFC3339_WITH_OFFSET_RE.test(raw)) {
      return null;
    }
    const year = Number.parseInt(raw.slice(0, 4), 10);
    const month = Number.parseInt(raw.slice(5, 7), 10) - 1;
    const day = Number.parseInt(raw.slice(8, 10), 10);
    const hour = Number.parseInt(raw.slice(11, 13), 10);
    const minute = Number.parseInt(raw.slice(14, 16), 10);
    const second = Number.parseInt(raw.slice(17, 19), 10);
    if (month < 0 || month > 11 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
      return null;
    }
    const localCheck = new Date(Date.UTC(year, month, day, hour, minute, second));
    if (
      localCheck.getUTCFullYear() !== year ||
      localCheck.getUTCMonth() !== month ||
      localCheck.getUTCDate() !== day
    ) {
      return null;
    }
    const ms = Date.parse(raw);
    if (!Number.isFinite(ms)) {
      return null;
    }
    return new Date(ms).toISOString();
  }

  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    // Official Cloudflare Logpush supports `unix` (seconds) and `unixnano` (nanoseconds).
    // Heuristic range separation (1973–5138 for seconds vs 2001–2286 for nanoseconds).
    if (Number.isInteger(raw) && raw >= 100_000_000 && raw < 100_000_000_000) {
      return new Date(raw * 1_000).toISOString();
    }
    if (raw >= 1_000_000_000_000_000_000 && raw < 10_000_000_000_000_000_000) {
      return new Date(Math.floor(raw / 1_000_000)).toISOString();
    }
  }

  return null;
}

type RecordParseResult =
  | {
      ok: true;
      observedAt: string;
      method: string;
      normalizedPath: string;
      statusCode: number;
      bytesSent: number | null;
      refererHost: string | null;
      userAgentClaim: string | null;
    }
  | {
      ok: false;
      code: CloudflareRejectionCode;
      reason: string;
    };

function parseCloudflareLine(rawLine: string, maxLineLength: number): RecordParseResult {
  if (rawLine.length > maxLineLength) {
    return {
      ok: false,
      code: "line_too_long",
      reason: `Line exceeds maximum length of ${maxLineLength} characters.`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawLine) as unknown;
  } catch {
    return {
      ok: false,
      code: "invalid_json",
      reason: "Line is not valid JSON.",
    };
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      code: "invalid_record_type",
      reason: "JSON line must decode to a plain object.",
    };
  }

  const record = parsed as Record<string, unknown>;

  const observedAt = parseEdgeStartTimestamp(record["EdgeStartTimestamp"]);
  if (observedAt === null) {
    return {
      ok: false,
      code: "invalid_timestamp",
      reason:
        "EdgeStartTimestamp must be RFC 3339 with explicit offset, UNIX seconds, or UNIX nanoseconds.",
    };
  }

  const rawMethod = record["ClientRequestMethod"];
  const methodCheck = HttpMethodSchema.safeParse(rawMethod);
  if (!methodCheck.success) {
    return {
      ok: false,
      code: "invalid_method",
      reason: "ClientRequestMethod must be an uppercase ASCII HTTP method.",
    };
  }

  const rawUri = record["ClientRequestURI"];
  if (typeof rawUri !== "string") {
    return {
      ok: false,
      code: "invalid_uri",
      reason: "ClientRequestURI must be a string.",
    };
  }
  const normalizedPath = normalizeRequestTarget(rawUri);
  if (normalizedPath === null) {
    return {
      ok: false,
      code: "invalid_uri",
      reason: "ClientRequestURI is malformed or exceeds maximum path length.",
    };
  }

  const rawStatus = record["EdgeResponseStatus"];
  if (
    typeof rawStatus !== "number" ||
    !Number.isInteger(rawStatus) ||
    rawStatus < 100 ||
    rawStatus > 599
  ) {
    return {
      ok: false,
      code: "invalid_status",
      reason: "EdgeResponseStatus must be an integer between 100 and 599.",
    };
  }

  const rawBytes = record["EdgeResponseBytes"];
  let bytesSent: number | null;
  if (rawBytes === undefined || rawBytes === null) {
    bytesSent = null;
  } else if (typeof rawBytes === "number" && Number.isSafeInteger(rawBytes) && rawBytes >= 0) {
    bytesSent = rawBytes;
  } else {
    return {
      ok: false,
      code: "invalid_bytes",
      reason: "EdgeResponseBytes must be omitted, null, or a non-negative integer.",
    };
  }

  const rawReferer = record["ClientRequestReferer"];
  const refererHost = typeof rawReferer === "string" ? minimizeRefererHost(rawReferer) : null;

  const rawUa = record["ClientRequestUserAgent"];
  const userAgentClaim = typeof rawUa === "string" ? normalizeUserAgent(rawUa) : null;

  return {
    ok: true,
    observedAt,
    method: methodCheck.data,
    normalizedPath,
    statusCode: rawStatus,
    bytesSent,
    refererHost,
    userAgentClaim,
  };
}

/**
 * Parses Cloudflare Logpush `http_requests` JSONL records into minimized, schema-validated
 * RequestObservation drafts awaiting classification (T023). Blank/whitespace-only lines are
 * skipped without counting as seen rows. ClientIP, query strings, fragments, headers, cookies,
 * and unlisted fields are dropped immediately and never retained or echoed in diagnostics.
 */
export function parseCloudflareJsonlLog(
  rawContent: string,
  options: ParseCloudflareJsonlOptions,
): ParseCloudflareJsonlResult {
  const maxLineLength = Math.min(
    Math.max(1, options.maxLineLength ?? CLOUDFLARE_JSONL_LIMITS.maxLineLength.default),
    CLOUDFLARE_JSONL_LIMITS.maxLineLength.max,
  );
  const maxLines = Math.min(
    Math.max(1, options.maxLines ?? CLOUDFLARE_JSONL_LIMITS.maxLines.default),
    CLOUDFLARE_JSONL_LIMITS.maxLines.max,
  );

  const fileSha256 = Sha256HexSchema.parse(options.computeSha256(rawContent));
  const rulesetVersion = options.rulesetVersion ?? "unclassified-0.0.0";
  const siteId = options.siteId ?? null;

  const normalizedContent = rawContent.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rawLines = normalizedContent.split("\n");

  const observations: RequestObservation[] = [];
  const rejections: CloudflareLogRejection[] = [];
  let rejectionsTruncated = false;
  let lineLimitReached = false;
  let rowsSeen = 0;
  let rowsAccepted = 0;
  let rowsRejected = 0;

  const pushRejection = (
    lineNumber: number,
    code: CloudflareRejectionCode,
    reason: string,
  ): void => {
    rowsRejected += 1;
    if (rejections.length < CLOUDFLARE_JSONL_LIMITS.maxRejectionsRecorded) {
      rejections.push({ lineNumber, code, reason });
    } else {
      rejectionsTruncated = true;
    }
  };

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i] ?? "";
    if (line.trim().length === 0) {
      continue;
    }
    if (rowsSeen >= maxLines) {
      lineLimitReached = true;
      break;
    }

    const lineNumber = i + 1;
    rowsSeen += 1;

    const parsed = parseCloudflareLine(line, maxLineLength);
    if (!parsed.ok) {
      pushRejection(lineNumber, parsed.code, parsed.reason);
      continue;
    }

    // Fingerprint strictly uses minimized fields — never ClientIP, query string, or raw JSON.
    const minimizedKey = [
      String(lineNumber),
      parsed.observedAt,
      parsed.method,
      parsed.normalizedPath,
      String(parsed.statusCode),
      parsed.bytesSent === null ? "" : String(parsed.bytesSent),
      parsed.refererHost ?? "",
      parsed.userAgentClaim ?? "",
    ].join("\0");

    const sourceRecordFingerprint = options.computeSha256(minimizedKey);
    const candidate = {
      schemaVersion: TELEMETRY_SCHEMA_VERSION,
      id: `obs_${options.batchId}_${String(lineNumber)}`,
      siteId,
      importBatchId: options.batchId,
      evidenceCategory: "crawler_request" as const,
      observedAt: parsed.observedAt,
      method: parsed.method,
      normalizedPath: parsed.normalizedPath,
      statusCode: parsed.statusCode,
      userAgentClaim: parsed.userAgentClaim,
      refererHost: parsed.refererHost,
      bytesSent: parsed.bytesSent,
      classification: "unknown" as const,
      confidence: "none" as const,
      evidenceType: "unknown" as const,
      rulesetVersion,
      matchedSignals: [],
      limitations: [PRE_CLASSIFICATION_NOTE, CRAWLER_EVIDENCE_LIMITATION],
      sourceRecordFingerprint,
    };

    const validated = RequestObservationSchema.safeParse(candidate);
    if (!validated.success) {
      pushRejection(
        lineNumber,
        "schema_validation_failed",
        "Parsed fields did not satisfy RequestObservationSchema.",
      );
      continue;
    }

    observations.push(validated.data);
    rowsAccepted += 1;
  }

  const status = lineLimitReached
    ? "partial"
    : rowsSeen > 0 && rowsAccepted === 0
      ? "failed"
      : "completed";

  const batch = ImportBatchSchema.parse({
    schemaVersion: TELEMETRY_SCHEMA_VERSION,
    id: options.batchId,
    siteId,
    sourceKind: CLOUDFLARE_JSONL_FORMAT_METADATA.sourceKind,
    sourceSchemaVersion: CLOUDFLARE_JSONL_FORMAT_METADATA.sourceSchemaVersion,
    parserVersion: CLOUDFLARE_JSONL_FORMAT_METADATA.parserVersion,
    fileSha256,
    startedAt: options.startedAt,
    completedAt: options.completedAt,
    rowsSeen,
    rowsAccepted,
    rowsRejected,
    timezoneAssumption: "explicit_rfc3339_offset_or_utc_unix_epoch",
    rawContentRetained: false,
    status,
  });

  return {
    metadata: CLOUDFLARE_JSONL_FORMAT_METADATA,
    batch,
    observations,
    rejections,
    rejectionsTruncated,
    lineLimitReached,
  };
}
