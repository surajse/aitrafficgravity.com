import { SCHEMAS_PACKAGE_VERSION } from "@aitrafficgravity/schemas";

/**
 * Shared domain types, audit rules, and future classification rules.
 * Keeps `types: []` for runtime portability across Node and edge runtimes.
 */
export const CORE_PACKAGE_VERSION = "0.0.0";

export interface WorkspaceRuntimeInfo {
  readonly schemasVersion: string;
  readonly coreVersion: string;
}

export function getCoreRuntimeInfo(): WorkspaceRuntimeInfo {
  return {
    schemasVersion: SCHEMAS_PACKAGE_VERSION,
    coreVersion: CORE_PACKAGE_VERSION,
  };
}

export {
  AUDIT_RULESET_VERSION,
  AUDIT_RULE_CATALOG,
  evaluatePageRules,
  evaluateSiteRules,
} from "./audit-rules.js";
export type {
  AuditPageInput,
  AuditRuleDefinition,
  EvaluateSiteRulesInput,
  HeadingSample,
  IgnoredLinksInput,
  JsonLdInput,
  SiteRuleEvaluation,
} from "./audit-rules.js";

export {
  buildAuditReport,
  escapeMarkdownCell,
  formatAuditReportJson,
  formatAuditReportMarkdown,
} from "./reports.js";
export type { BuildAuditReportInput } from "./reports.js";

export {
  UA_PATTERN_CATALOG,
  UA_RULESET_VERSION,
  UA_SPOOF_LIMITATION,
  UA_UNKNOWN_LIMITATION,
  classifyRequestObservation,
  classifyUserAgent,
} from "./ua-classifier.js";
export type {
  DeclaredCrawlerRole,
  UaClassificationResult,
  UaPatternRule,
} from "./ua-classifier.js";
