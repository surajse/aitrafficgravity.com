import {
  CRAWLER_EVIDENCE_LIMITATION,
  ImportBatchSchema,
  RequestObservationSchema,
  Sha256HexSchema,
  TELEMETRY_SCHEMA_VERSION,
  type ImportBatch,
  type RequestObservation,
} from "@aitrafficgravity/schemas";
import { minimizeRefererHost, normalizeRequestTarget, normalizeUserAgent } from "./normalize.js";

export const NGINX_COMBINED_PARSER_VERSION = "nginx-combined-1.0.0" as const;
export const NGINX_COMBINED_SCHEMA_VERSION = "nginx-ngx_http_log_module-combined-1" as const;

export const NGINX_COMBINED_LIMITS = {
  maxLineLength: { default: 8_192, max: 16_384 },
  maxLines: { default: 100_000, max: 200_000 },
  maxRejectionsRecorded: 500,
} as const;

export const NGINX_COMBINED_FORMAT_METADATA = {
  sourceKind: "nginx_combined",
  sourceSchemaVersion: NGINX_COMBINED_SCHEMA_VERSION,
  parserVersion: NGINX_COMBINED_PARSER_VERSION,
  specUrl: "https://nginx.org/en/docs/http/ngx_http_log_module.html",
  usedFields: [
    "time_local",
    "request_method",
    "request_path_without_query",
    "status",
    "body_bytes_sent",
    "http_referer_host_only",
    "http_user_agent_claim",
  ],
  droppedFields: [
    "remote_addr",
    "remote_user",
    "request_query_string",
    "request_fragment",
    "http_version",
    "http_referer_path_and_query",
  ],
  timezoneBehavior:
    "Requires explicit numeric offset (+/-HHMM) in $time_local; converts deterministically to UTC ISO-8601.",
} as const;

export const PRE_CLASSIFICATION_NOTE =
  "Parsed access-log request awaiting UA/network classification ruleset (T023).";

export type NginxRejectionCode =
  | "line_too_long"
  | "malformed_syntax"
  | "invalid_timestamp"
  | "invalid_request"
  | "invalid_status"
  | "invalid_bytes"
  | "trailing_tokens"
  | "schema_validation_failed";

export interface NginxLogRejection {
  lineNumber: number;
  code: NginxRejectionCode;
  reason: string;
}

export interface ParseNginxCombinedOptions {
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

export interface ParseNginxCombinedResult {
  metadata: typeof NGINX_COMBINED_FORMAT_METADATA;
  batch: ImportBatch;
  observations: RequestObservation[];
  rejections: NginxLogRejection[];
  rejectionsTruncated: boolean;
  lineLimitReached: boolean;
}

const MONTH_MAP: Readonly<Record<string, number>> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};

function isSpace(ch: string): boolean {
  return ch === " " || ch === "\t";
}

function skipSpaces(line: string, start: number): number {
  let idx = start;
  while (idx < line.length && isSpace(line[idx] ?? "")) {
    idx += 1;
  }
  return idx;
}

function readToken(line: string, start: number): { value: string; nextIndex: number } | null {
  const idx = skipSpaces(line, start);
  if (idx >= line.length) {
    return null;
  }
  let end = idx;
  while (end < line.length && !isSpace(line[end] ?? "")) {
    end += 1;
  }
  return { value: line.slice(idx, end), nextIndex: end };
}

function readBracketed(line: string, start: number): { value: string; nextIndex: number } | null {
  const idx = skipSpaces(line, start);
  if (idx >= line.length || line[idx] !== "[") {
    return null;
  }
  const close = line.indexOf("]", idx + 1);
  if (close === -1) {
    return null;
  }
  return { value: line.slice(idx + 1, close), nextIndex: close + 1 };
}

function readQuoted(line: string, start: number): { value: string; nextIndex: number } | null {
  const idx = skipSpaces(line, start);
  if (idx >= line.length || line[idx] !== '"') {
    return null;
  }
  let cursor = idx + 1;
  let out = "";
  while (cursor < line.length) {
    const ch = line[cursor];
    if (ch === "\\") {
      const next = line[cursor + 1];
      if (next === undefined) {
        return null;
      }
      if (next === "x") {
        const hex = line.slice(cursor + 2, cursor + 4);
        if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
          const code = Number.parseInt(hex, 16);
          // Decode printable ASCII only; drop control chars safely.
          if (code >= 0x20 && code <= 0x7e) {
            out += String.fromCharCode(code);
          }
          cursor += 4;
          continue;
        }
      }
      out += next;
      cursor += 2;
      continue;
    }
    if (ch === '"') {
      return { value: out, nextIndex: cursor + 1 };
    }
    out += ch ?? "";
    cursor += 1;
  }
  return null;
}

function isAsciiDigits(value: string): boolean {
  if (value.length === 0) {
    return false;
  }
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x30 || code > 0x39) {
      return false;
    }
  }
  return true;
}

/**
 * Parses nginx $time_local: "DD/Mon/YYYY:HH:MM:SS +HHMM" or "-HHMM" into UTC ISO-8601.
 */
function parseNginxTimestamp(raw: string): string | null {
  if (raw.length !== 26) {
    return null;
  }
  if (
    raw[2] !== "/" ||
    raw[6] !== "/" ||
    raw[11] !== ":" ||
    raw[14] !== ":" ||
    raw[17] !== ":" ||
    raw[20] !== " "
  ) {
    return null;
  }
  const dayStr = raw.slice(0, 2);
  const monStr = raw.slice(3, 6);
  const yearStr = raw.slice(7, 11);
  const hourStr = raw.slice(12, 14);
  const minStr = raw.slice(15, 17);
  const secStr = raw.slice(18, 20);
  const sign = raw[21];
  const offHourStr = raw.slice(22, 24);
  const offMinStr = raw.slice(24, 26);

  if (
    !isAsciiDigits(dayStr) ||
    !isAsciiDigits(yearStr) ||
    !isAsciiDigits(hourStr) ||
    !isAsciiDigits(minStr) ||
    !isAsciiDigits(secStr) ||
    (sign !== "+" && sign !== "-") ||
    !isAsciiDigits(offHourStr) ||
    !isAsciiDigits(offMinStr)
  ) {
    return null;
  }

  const month = MONTH_MAP[monStr];
  if (month === undefined) {
    return null;
  }
  const day = Number.parseInt(dayStr, 10);
  const year = Number.parseInt(yearStr, 10);
  const hour = Number.parseInt(hourStr, 10);
  const minute = Number.parseInt(minStr, 10);
  const second = Number.parseInt(secStr, 10);
  const offHour = Number.parseInt(offHourStr, 10);
  const offMin = Number.parseInt(offMinStr, 10);

  if (
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    offHour > 23 ||
    offMin > 59
  ) {
    return null;
  }

  // Validate calendar day (rejects e.g. 30/Feb).
  const localCheck = new Date(Date.UTC(year, month, day, hour, minute, second));
  if (
    localCheck.getUTCFullYear() !== year ||
    localCheck.getUTCMonth() !== month ||
    localCheck.getUTCDate() !== day
  ) {
    return null;
  }

  const offsetMinutes = (sign === "+" ? 1 : -1) * (offHour * 60 + offMin);
  const utcMs = localCheck.getTime() - offsetMinutes * 60_000;
  return new Date(utcMs).toISOString();
}

function normalizeRequestLine(
  rawRequest: string,
): { method: string; normalizedPath: string } | null {
  const firstSpace = rawRequest.indexOf(" ");
  if (firstSpace <= 0) {
    return null;
  }
  const method = rawRequest.slice(0, firstSpace);
  if (!/^[A-Z]{2,16}$/.test(method)) {
    return null;
  }
  const rest = rawRequest.slice(firstSpace + 1);
  const secondSpace = rest.indexOf(" ");
  const rawTarget = secondSpace === -1 ? rest : rest.slice(0, secondSpace);
  if (rawTarget.length === 0) {
    return null;
  }
  if (secondSpace !== -1) {
    const version = rest.slice(secondSpace + 1);
    if (version.length > 0 && !/^HTTP\/\d(?:\.\d)?$/.test(version)) {
      return null;
    }
  }

  const normalizedPath = normalizeRequestTarget(rawTarget);
  if (normalizedPath === null) {
    return null;
  }
  return { method, normalizedPath };
}

type LineParseResult =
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
      code: NginxRejectionCode;
      reason: string;
    };

function parseNginxCombinedLine(rawLine: string, maxLineLength: number): LineParseResult {
  if (rawLine.length > maxLineLength) {
    return {
      ok: false,
      code: "line_too_long",
      reason: `Line exceeds maximum length of ${maxLineLength} characters.`,
    };
  }

  // $remote_addr (read and immediately discarded for privacy).
  const remoteAddr = readToken(rawLine, 0);
  if (!remoteAddr) {
    return { ok: false, code: "malformed_syntax", reason: "Missing leading token." };
  }

  // Separator token (usually "-").
  const separator = readToken(rawLine, remoteAddr.nextIndex);
  if (!separator) {
    return { ok: false, code: "malformed_syntax", reason: "Missing separator token." };
  }

  // $remote_user (read and immediately discarded for privacy).
  const remoteUser = readToken(rawLine, separator.nextIndex);
  if (!remoteUser) {
    return { ok: false, code: "malformed_syntax", reason: "Missing remote user token." };
  }

  // [$time_local]
  const timeField = readBracketed(rawLine, remoteUser.nextIndex);
  if (!timeField) {
    return { ok: false, code: "malformed_syntax", reason: "Missing bracketed timestamp." };
  }
  const observedAt = parseNginxTimestamp(timeField.value);
  if (observedAt === null) {
    return {
      ok: false,
      code: "invalid_timestamp",
      reason: "Timestamp does not match DD/Mon/YYYY:HH:MM:SS +/-HHMM.",
    };
  }

  // "$request"
  const requestField = readQuoted(rawLine, timeField.nextIndex);
  if (!requestField) {
    return { ok: false, code: "malformed_syntax", reason: "Missing quoted request field." };
  }
  const parsedRequest = normalizeRequestLine(requestField.value);
  if (!parsedRequest) {
    return {
      ok: false,
      code: "invalid_request",
      reason: "Request field is malformed or uses unsupported target syntax.",
    };
  }

  // $status
  const statusField = readToken(rawLine, requestField.nextIndex);
  if (!statusField || statusField.value.length !== 3 || !isAsciiDigits(statusField.value)) {
    return { ok: false, code: "invalid_status", reason: "Status code must be a 3-digit integer." };
  }
  const statusCode = Number.parseInt(statusField.value, 10);
  if (statusCode < 100 || statusCode > 599) {
    return {
      ok: false,
      code: "invalid_status",
      reason: "Status code must be between 100 and 599.",
    };
  }

  // $body_bytes_sent
  const bytesField = readToken(rawLine, statusField.nextIndex);
  if (!bytesField) {
    return { ok: false, code: "invalid_bytes", reason: "Missing body_bytes_sent field." };
  }
  let bytesSent: number | null;
  if (bytesField.value === "-") {
    bytesSent = null;
  } else if (isAsciiDigits(bytesField.value)) {
    const parsedBytes = Number.parseInt(bytesField.value, 10);
    if (!Number.isSafeInteger(parsedBytes) || parsedBytes < 0) {
      return { ok: false, code: "invalid_bytes", reason: "body_bytes_sent is out of range." };
    }
    bytesSent = parsedBytes;
  } else {
    return {
      ok: false,
      code: "invalid_bytes",
      reason: "body_bytes_sent must be '-' or a non-negative integer.",
    };
  }

  // "$http_referer"
  const refererField = readQuoted(rawLine, bytesField.nextIndex);
  if (!refererField) {
    return { ok: false, code: "malformed_syntax", reason: "Missing quoted referer field." };
  }

  // "$http_user_agent"
  const userAgentField = readQuoted(rawLine, refererField.nextIndex);
  if (!userAgentField) {
    return { ok: false, code: "malformed_syntax", reason: "Missing quoted user-agent field." };
  }

  const trailingIndex = skipSpaces(rawLine, userAgentField.nextIndex);
  if (trailingIndex < rawLine.length) {
    return {
      ok: false,
      code: "trailing_tokens",
      reason: "Unexpected trailing data after user-agent field.",
    };
  }

  return {
    ok: true,
    observedAt,
    method: parsedRequest.method,
    normalizedPath: parsedRequest.normalizedPath,
    statusCode,
    bytesSent,
    refererHost: minimizeRefererHost(refererField.value),
    userAgentClaim: normalizeUserAgent(userAgentField.value),
  };
}

/**
 * Parses nginx `combined` access logs into minimized, schema-validated RequestObservation
 * records awaiting classification (T023). Blank/whitespace-only lines are skipped without
 * counting as seen rows. Raw client IPs, remote users, query strings, fragments, and raw
 * lines are never retained or echoed in diagnostics.
 */
export function parseNginxCombinedLog(
  rawContent: string,
  options: ParseNginxCombinedOptions,
): ParseNginxCombinedResult {
  const maxLineLength = Math.min(
    Math.max(1, options.maxLineLength ?? NGINX_COMBINED_LIMITS.maxLineLength.default),
    NGINX_COMBINED_LIMITS.maxLineLength.max,
  );
  const maxLines = Math.min(
    Math.max(1, options.maxLines ?? NGINX_COMBINED_LIMITS.maxLines.default),
    NGINX_COMBINED_LIMITS.maxLines.max,
  );

  const fileSha256 = Sha256HexSchema.parse(options.computeSha256(rawContent));
  const rulesetVersion = options.rulesetVersion ?? "unclassified-0.0.0";
  const siteId = options.siteId ?? null;

  const normalizedContent = rawContent.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rawLines = normalizedContent.split("\n");

  const observations: RequestObservation[] = [];
  const rejections: NginxLogRejection[] = [];
  let rejectionsTruncated = false;
  let lineLimitReached = false;
  let rowsSeen = 0;
  let rowsAccepted = 0;
  let rowsRejected = 0;

  const pushRejection = (lineNumber: number, code: NginxRejectionCode, reason: string): void => {
    rowsRejected += 1;
    if (rejections.length < NGINX_COMBINED_LIMITS.maxRejectionsRecorded) {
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

    const parsed = parseNginxCombinedLine(line, maxLineLength);
    if (!parsed.ok) {
      pushRejection(lineNumber, parsed.code, parsed.reason);
      continue;
    }

    // Fingerprint strictly uses minimized fields — never raw IP, remote_user, or query string.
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
    sourceKind: NGINX_COMBINED_FORMAT_METADATA.sourceKind,
    sourceSchemaVersion: NGINX_COMBINED_FORMAT_METADATA.sourceSchemaVersion,
    parserVersion: NGINX_COMBINED_FORMAT_METADATA.parserVersion,
    fileSha256,
    startedAt: options.startedAt,
    completedAt: options.completedAt,
    rowsSeen,
    rowsAccepted,
    rowsRejected,
    timezoneAssumption: "explicit_offset_in_time_local",
    rawContentRetained: false,
    status,
  });

  return {
    metadata: NGINX_COMBINED_FORMAT_METADATA,
    batch,
    observations,
    rejections,
    rejectionsTruncated,
    lineLimitReached,
  };
}
