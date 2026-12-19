/**
 * Shared versioned runtime validation schemas and TypeScript contracts.
 * Audit schemas are defined in T010; telemetry/provenance schemas in T020.
 */
export const SCHEMAS_PACKAGE_VERSION = "0.0.0";

export {
  AUDIT_CONFIG_LIMITS,
  AUDIT_SCHEMA_VERSION,
  AuditConfigSchema,
  AuditEvidenceSchema,
  AuditEvidenceValueSchema,
  AuditFindingCountsSchema,
  AuditFindingSchema,
  AuditFindingStatusSchema,
  AuditModeSchema,
  AuditReportSchema,
  AuditRunStatusSchema,
  AuditSeveritySchema,
  AuditSummarySchema,
  DEFAULT_AUDIT_LIMITATIONS,
  DEFAULT_AUDIT_USER_AGENT,
  HeadingCountsSchema,
  NormalizedHttpUrlSchema,
  PageObservationSchema,
  ROBOTS_NON_SECURITY_NOTE,
  RobotsObservationSchema,
  RobotsParseStatusSchema,
  RuleIdSchema,
  SitemapObservationSchema,
  SitemapParseStatusSchema,
  StructuredDataStatusSchema,
} from "./audit.js";

export type {
  AuditConfig,
  AuditEvidence,
  AuditEvidenceValue,
  AuditFinding,
  AuditFindingCounts,
  AuditFindingStatus,
  AuditMode,
  AuditReport,
  AuditRunStatus,
  AuditSeverity,
  AuditSummary,
  HeadingCounts,
  PageObservation,
  RobotsObservation,
  RobotsParseStatus,
  SitemapObservation,
  SitemapParseStatus,
  StructuredDataStatus,
} from "./audit.js";

export {
  ANSWER_SAMPLE_LIMITATION,
  AnswerObservationSchema,
  CRAWLER_EVIDENCE_LIMITATION,
  ConfidenceLevelSchema,
  EvidenceTypeSchema,
  HttpMethodSchema,
  ImportBatchSchema,
  ImportBatchStatusSchema,
  LogSourceKindSchema,
  NormalizedPathSchema,
  OpaqueIdSchema,
  RefererHostSchema,
  RequestClassificationSchema,
  RequestObservationSchema,
  Sha256HexSchema,
  TELEMETRY_LIMITS,
  TELEMETRY_SCHEMA_VERSION,
  TrafficEvidenceCategorySchema,
  UA_UNVERIFIED_LIMITATION,
} from "./telemetry.js";

export type {
  AnswerObservation,
  ConfidenceLevel,
  EvidenceType,
  ImportBatch,
  ImportBatchStatus,
  LogSourceKind,
  RequestClassification,
  RequestObservation,
  TrafficEvidenceCategory,
} from "./telemetry.js";
