import { getCoreRuntimeInfo } from "@aitrafficgravity/core";

/**
 * Source-specific access-log parsers (Phase 2).
 * `nginx_combined` (T021) and `cloudflare_http_jsonl` (T022) parsers implemented;
 * UA ruleset (T023) and preview/export (T024) follow.
 */
export const LOG_IMPORT_PACKAGE_VERSION = "0.0.0";

export function getLogImportPackageStatus(): string {
  const info = getCoreRuntimeInfo();
  return `log-import@${LOG_IMPORT_PACKAGE_VERSION} (core@${info.coreVersion}, schemas@${info.schemasVersion})`;
}

export {
  NGINX_COMBINED_FORMAT_METADATA,
  NGINX_COMBINED_LIMITS,
  NGINX_COMBINED_PARSER_VERSION,
  NGINX_COMBINED_SCHEMA_VERSION,
  PRE_CLASSIFICATION_NOTE,
  parseNginxCombinedLog,
} from "./nginx-combined.js";

export type {
  NginxLogRejection,
  NginxRejectionCode,
  ParseNginxCombinedOptions,
  ParseNginxCombinedResult,
} from "./nginx-combined.js";

export {
  CLOUDFLARE_JSONL_FORMAT_METADATA,
  CLOUDFLARE_JSONL_LIMITS,
  CLOUDFLARE_JSONL_PARSER_VERSION,
  CLOUDFLARE_JSONL_SCHEMA_VERSION,
  parseCloudflareJsonlLog,
} from "./cloudflare-jsonl.js";

export type {
  CloudflareLogRejection,
  CloudflareRejectionCode,
  ParseCloudflareJsonlOptions,
  ParseCloudflareJsonlResult,
} from "./cloudflare-jsonl.js";

export {
  LOG_IMPORT_REPORT_SCHEMA_VERSION,
  SUPPORTED_LOG_SOURCE_KINDS,
  buildLogImportPreview,
  formatLogImportJson,
  formatLogImportMarkdown,
  formatLogImportNdjson,
} from "./import-report.js";

export type {
  BuildLogImportPreviewOptions,
  LogImportFormatMetadata,
  LogImportPathCount,
  LogImportPreviewReport,
  LogImportRejection,
  LogImportStatusClassCounts,
  LogImportSummary,
  SupportedLogSourceKind,
} from "./import-report.js";
