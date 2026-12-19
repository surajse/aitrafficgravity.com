import {
  UA_RULESET_VERSION,
  classifyRequestObservation,
  escapeMarkdownCell,
} from "@aitrafficgravity/core";
import {
  CRAWLER_EVIDENCE_LIMITATION,
  UA_UNVERIFIED_LIMITATION,
  type ConfidenceLevel,
  type EvidenceType,
  type ImportBatch,
  type RequestClassification,
  type RequestObservation,
} from "@aitrafficgravity/schemas";
import {
  CLOUDFLARE_JSONL_FORMAT_METADATA,
  parseCloudflareJsonlLog,
  type CloudflareLogRejection,
} from "./cloudflare-jsonl.js";
import {
  NGINX_COMBINED_FORMAT_METADATA,
  parseNginxCombinedLog,
  type NginxLogRejection,
} from "./nginx-combined.js";

export const LOG_IMPORT_REPORT_SCHEMA_VERSION = "1.0.0" as const;

export const SUPPORTED_LOG_SOURCE_KINDS = ["nginx_combined", "cloudflare_http_jsonl"] as const;
export type SupportedLogSourceKind = (typeof SUPPORTED_LOG_SOURCE_KINDS)[number];

const TOP_PATHS_LIMIT = 20;

export interface LogImportPathCount {
  path: string;
  count: number;
}

export interface LogImportStatusClassCounts {
  "1xx": number;
  "2xx": number;
  "3xx": number;
  "4xx": number;
  "5xx": number;
}

export interface LogImportSummary {
  totalObservations: number;
  byClassification: Record<RequestClassification, number>;
  byConfidence: Record<ConfidenceLevel, number>;
  byEvidenceType: Record<EvidenceType, number>;
  byStatusClass: LogImportStatusClassCounts;
  uniqueRefererHostCount: number;
  topPaths: LogImportPathCount[];
}

export interface LogImportRejection {
  lineNumber: number;
  code: string;
  reason: string;
}

export interface LogImportFormatMetadata {
  readonly sourceKind: SupportedLogSourceKind;
  readonly sourceSchemaVersion: string;
  readonly parserVersion: string;
  readonly specUrl: string;
  readonly usedFields: readonly string[];
  readonly droppedFields: readonly string[];
  readonly timezoneBehavior: string;
}

export interface LogImportPreviewReport {
  schemaVersion: typeof LOG_IMPORT_REPORT_SCHEMA_VERSION;
  evidenceCategory: "crawler_request";
  rulesetVersion: string;
  metadata: LogImportFormatMetadata;
  batch: ImportBatch;
  summary: LogImportSummary;
  limitations: string[];
  rejections: LogImportRejection[];
  rejectionsTruncated: boolean;
  lineLimitReached: boolean;
  observations: RequestObservation[];
}

export interface BuildLogImportPreviewOptions {
  sourceKind: SupportedLogSourceKind;
  batchId: string;
  siteId?: string | null;
  startedAt: string;
  completedAt: string;
  maxLineLength?: number;
  maxLines?: number;
  /**
   * Injectable SHA-256 hex digest function so @aitrafficgravity/log-import stays
   * runtime-agnostic (ADR-013). Node callers can pass crypto.createHash("sha256").
   */
  computeSha256: (input: string) => string;
}

function summarizeObservations(observations: readonly RequestObservation[]): LogImportSummary {
  const byClassification: Record<RequestClassification, number> = {
    known_ua_pattern_unverified: 0,
    verified_provider_network: 0,
    generic_bot: 0,
    human_or_unknown: 0,
    unknown: 0,
  };
  const byConfidence: Record<ConfidenceLevel, number> = {
    none: 0,
    low: 0,
    medium: 0,
    high: 0,
  };
  const byEvidenceType: Record<EvidenceType, number> = {
    user_agent_string: 0,
    provider_ip_range: 0,
    reverse_dns_and_forward_confirm: 0,
    http_referer: 0,
    manual_sample: 0,
    unknown: 0,
  };
  const byStatusClass: LogImportStatusClassCounts = {
    "1xx": 0,
    "2xx": 0,
    "3xx": 0,
    "4xx": 0,
    "5xx": 0,
  };

  const pathCounts = new Map<string, number>();
  const refererHosts = new Set<string>();

  for (const obs of observations) {
    byClassification[obs.classification] += 1;
    byConfidence[obs.confidence] += 1;
    byEvidenceType[obs.evidenceType] += 1;

    if (obs.statusCode >= 500) {
      byStatusClass["5xx"] += 1;
    } else if (obs.statusCode >= 400) {
      byStatusClass["4xx"] += 1;
    } else if (obs.statusCode >= 300) {
      byStatusClass["3xx"] += 1;
    } else if (obs.statusCode >= 200) {
      byStatusClass["2xx"] += 1;
    } else {
      byStatusClass["1xx"] += 1;
    }

    pathCounts.set(obs.normalizedPath, (pathCounts.get(obs.normalizedPath) ?? 0) + 1);
    if (obs.refererHost !== null) {
      refererHosts.add(obs.refererHost);
    }
  }

  const topPaths: LogImportPathCount[] = [...pathCounts.entries()]
    .map(([path, count]) => ({ path, count }))
    .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.path.localeCompare(b.path)))
    .slice(0, TOP_PATHS_LIMIT);

  return {
    totalObservations: observations.length,
    byClassification,
    byConfidence,
    byEvidenceType,
    byStatusClass,
    uniqueRefererHostCount: refererHosts.size,
    topPaths,
  };
}

/**
 * Parses an access log using the selected adapter, classifies each accepted observation
 * with the UA-only ruleset (T023), and builds a minimized preview report without retaining
 * raw log content, client IPs, query strings, cookies, or authorization headers.
 */
export function buildLogImportPreview(
  rawContent: string,
  options: BuildLogImportPreviewOptions,
): LogImportPreviewReport {
  const parserOpts = {
    batchId: options.batchId,
    ...(options.siteId !== undefined ? { siteId: options.siteId } : {}),
    startedAt: options.startedAt,
    completedAt: options.completedAt,
    rulesetVersion: UA_RULESET_VERSION,
    ...(options.maxLineLength !== undefined ? { maxLineLength: options.maxLineLength } : {}),
    ...(options.maxLines !== undefined ? { maxLines: options.maxLines } : {}),
    computeSha256: options.computeSha256,
  };

  let metadata: LogImportFormatMetadata;
  let batch: ImportBatch;
  let rawObservations: RequestObservation[];
  let rejections: Array<NginxLogRejection | CloudflareLogRejection>;
  let rejectionsTruncated: boolean;
  let lineLimitReached: boolean;

  if (options.sourceKind === "nginx_combined") {
    const parsed = parseNginxCombinedLog(rawContent, parserOpts);
    metadata = NGINX_COMBINED_FORMAT_METADATA;
    batch = parsed.batch;
    rawObservations = parsed.observations;
    rejections = parsed.rejections;
    rejectionsTruncated = parsed.rejectionsTruncated;
    lineLimitReached = parsed.lineLimitReached;
  } else {
    const parsed = parseCloudflareJsonlLog(rawContent, parserOpts);
    metadata = CLOUDFLARE_JSONL_FORMAT_METADATA;
    batch = parsed.batch;
    rawObservations = parsed.observations;
    rejections = parsed.rejections;
    rejectionsTruncated = parsed.rejectionsTruncated;
    lineLimitReached = parsed.lineLimitReached;
  }

  const observations = rawObservations.map((obs) => classifyRequestObservation(obs));
  const summary = summarizeObservations(observations);

  return {
    schemaVersion: LOG_IMPORT_REPORT_SCHEMA_VERSION,
    evidenceCategory: "crawler_request",
    rulesetVersion: UA_RULESET_VERSION,
    metadata,
    batch,
    summary,
    limitations: [
      UA_UNVERIFIED_LIMITATION,
      CRAWLER_EVIDENCE_LIMITATION,
      "Raw log content is not retained by default (rawContentRetained: false).",
      "Request observations are kept separate from human referrals and sampled answer observations (ADR-004).",
    ],
    rejections: rejections.map((r) => ({
      lineNumber: r.lineNumber,
      code: r.code,
      reason: r.reason,
    })),
    rejectionsTruncated,
    lineLimitReached,
    observations,
  };
}

export function formatLogImportJson(report: LogImportPreviewReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

export function formatLogImportNdjson(observations: readonly RequestObservation[]): string {
  if (observations.length === 0) {
    return "";
  }
  return `${observations.map((obs) => JSON.stringify(obs)).join("\n")}\n`;
}

export function formatLogImportMarkdown(report: LogImportPreviewReport): string {
  const lines: string[] = [
    "# AITrafficGravity Log Import Preview",
    "",
    `- **Schema version:** \`${escapeMarkdownCell(report.schemaVersion)}\``,
    `- **Batch ID:** \`${escapeMarkdownCell(report.batch.id)}\``,
    `- **Source format:** \`${escapeMarkdownCell(report.metadata.sourceKind)}\` (\`${escapeMarkdownCell(report.metadata.sourceSchemaVersion)}\`)`,
    `- **Parser version:** \`${escapeMarkdownCell(report.metadata.parserVersion)}\``,
    `- **Ruleset version:** \`${escapeMarkdownCell(report.rulesetVersion)}\``,
    `- **Status:** \`${escapeMarkdownCell(report.batch.status)}\``,
    `- **Raw content retained:** \`false\``,
    `- **Rows seen / accepted / rejected:** ${report.batch.rowsSeen} / ${report.batch.rowsAccepted} / ${report.batch.rowsRejected}`,
    `- **File SHA-256:** \`${escapeMarkdownCell(report.batch.fileSha256)}\``,
    `- **Timezone assumption:** \`${escapeMarkdownCell(report.batch.timezoneAssumption)}\``,
    "",
    "## Limitations",
    "",
    ...report.limitations.map((item) => `- ${escapeMarkdownCell(item)}`),
    "",
    "## Classification Breakdown (crawler_request)",
    "",
    "| Classification | Count |",
    "| --- | ---: |",
    `| \`known_ua_pattern_unverified\` | ${report.summary.byClassification.known_ua_pattern_unverified} |`,
    `| \`verified_provider_network\` | ${report.summary.byClassification.verified_provider_network} |`,
    `| \`generic_bot\` | ${report.summary.byClassification.generic_bot} |`,
    `| \`human_or_unknown\` | ${report.summary.byClassification.human_or_unknown} |`,
    `| \`unknown\` | ${report.summary.byClassification.unknown} |`,
    "",
    "## Confidence Breakdown",
    "",
    "| Confidence | Count |",
    "| --- | ---: |",
    `| \`high\` | ${report.summary.byConfidence.high} |`,
    `| \`medium\` | ${report.summary.byConfidence.medium} |`,
    `| \`low\` | ${report.summary.byConfidence.low} |`,
    `| \`none\` | ${report.summary.byConfidence.none} |`,
    "",
    "## Status Classes",
    "",
    `| 1xx | 2xx | 3xx | 4xx | 5xx |`,
    `| ---: | ---: | ---: | ---: | ---: |`,
    `| ${report.summary.byStatusClass["1xx"]} | ${report.summary.byStatusClass["2xx"]} | ${report.summary.byStatusClass["3xx"]} | ${report.summary.byStatusClass["4xx"]} | ${report.summary.byStatusClass["5xx"]} |`,
  ];

  if (report.summary.topPaths.length > 0) {
    lines.push("", "## Top Normalized Paths", "", "| Path | Requests |", "| --- | ---: |");
    for (const entry of report.summary.topPaths) {
      lines.push(`| \`${escapeMarkdownCell(entry.path)}\` | ${entry.count} |`);
    }
  }

  if (report.rejections.length > 0) {
    lines.push(
      "",
      "## Rejected Lines (PII-free diagnostics)",
      "",
      "| Line | Code | Reason |",
      "| ---: | --- | --- |",
    );
    for (const rej of report.rejections) {
      lines.push(
        `| ${rej.lineNumber} | \`${escapeMarkdownCell(rej.code)}\` | ${escapeMarkdownCell(rej.reason)} |`,
      );
    }
    if (report.rejectionsTruncated) {
      lines.push("", "_Additional rejections were omitted due to the reporting cap._");
    }
  }

  lines.push("");
  return lines.join("\n");
}
