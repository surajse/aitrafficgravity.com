import { z } from "zod";
import { NormalizedHttpUrlSchema } from "./audit.js";

export const TELEMETRY_SCHEMA_VERSION = "1.0.0" as const;

export const TELEMETRY_LIMITS = {
  maxUserAgentClaimLength: 512,
  maxNormalizedPathLength: 2048,
  maxRefererHostLength: 253,
  maxVersionLength: 64,
  maxMatchedSignals: 20,
  maxSignalLength: 128,
  maxLimitations: 20,
  maxLimitationLength: 512,
} as const;

export const CRAWLER_EVIDENCE_LIMITATION =
  "A crawler request does not prove AI model training, knowledge ingestion, answer inclusion, or citation.";

export const UA_UNVERIFIED_LIMITATION =
  "User-Agent is self-declared and can be spoofed; a UA match does not prove provider identity, model ingestion, training, or citation.";

export const ANSWER_SAMPLE_LIMITATION =
  "Sampled answer observations are point-in-time samples and do not prove all answers or global model state.";

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

const BoundedTextSchema = (maxLength: number) =>
  z
    .string()
    .max(maxLength)
    .refine((value) => !hasControlChars(value), {
      message: "Must not contain control characters.",
    });

function isNormalizedPath(value: string): boolean {
  if (hasControlChars(value)) {
    return false;
  }
  if (value === "*") {
    return true;
  }
  if (!value.startsWith("/")) {
    return false;
  }
  // Query strings, fragments, and backslashes are dropped/rejected by default for privacy & safety.
  if (value.includes("?") || value.includes("#") || value.includes("\\")) {
    return false;
  }
  return true;
}

const DNS_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function isMinimizedRefererHost(value: string): boolean {
  if (value.length === 0 || value.length > TELEMETRY_LIMITS.maxRefererHostLength) {
    return false;
  }
  if (hasControlChars(value) || value !== value.toLowerCase()) {
    return false;
  }
  if (
    value.includes("://") ||
    value.includes("/") ||
    value.includes("?") ||
    value.includes("#") ||
    value.includes("@") ||
    value.includes(":") ||
    value.includes("\\") ||
    value.includes(" ")
  ) {
    return false;
  }
  const labels = value.split(".");
  return labels.every((label) => DNS_LABEL_RE.test(label));
}

export const OpaqueIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{1,127}$/, "ID must be an opaque bounded identifier.");

export const Sha256HexSchema = z
  .string()
  .regex(/^[a-f0-9]{64}$/, "SHA-256 digest must be 64 lowercase hexadecimal characters.");

export const HttpMethodSchema = z
  .string()
  .regex(/^[A-Z]{2,16}$/, "HTTP method must be an uppercase ASCII token.");

export const NormalizedPathSchema = z
  .string()
  .min(1)
  .max(TELEMETRY_LIMITS.maxNormalizedPathLength)
  .refine(isNormalizedPath, {
    message:
      "normalizedPath must be '*' or start with '/' and exclude query strings, fragments, backslashes, and control characters.",
  });

export const RefererHostSchema = z
  .string()
  .min(1)
  .max(TELEMETRY_LIMITS.maxRefererHostLength)
  .refine(isMinimizedRefererHost, {
    message:
      "refererHost must be a lowercase hostname only (no scheme, path, query, port, credentials, or control characters).",
  });

/**
 * Distinct evidence categories (ADR-004). Never merge these into a single metric or score.
 */
export const TrafficEvidenceCategorySchema = z.enum([
  "crawler_request",
  "human_referral",
  "sampled_answer_observation",
]);

/**
 * Request-level classification labels (PRD FR-03, ADR-003).
 */
export const RequestClassificationSchema = z.enum([
  "known_ua_pattern_unverified",
  "verified_provider_network",
  "generic_bot",
  "human_or_unknown",
  "unknown",
]);

export const ConfidenceLevelSchema = z.enum(["none", "low", "medium", "high"]);

export const EvidenceTypeSchema = z.enum([
  "user_agent_string",
  "provider_ip_range",
  "reverse_dns_and_forward_confirm",
  "http_referer",
  "manual_sample",
  "unknown",
]);

/**
 * Source format identifiers. Note: `cloudflare_http_jsonl` schema details remain unverified
 * pending real authorized samples and docs review (ADR-017).
 */
export const LogSourceKindSchema = z.enum([
  "nginx_combined",
  "apache_combined",
  "cloudflare_http_jsonl",
  "custom",
]);

export const ImportBatchStatusSchema = z.enum(["pending", "completed", "partial", "failed"]);

export const ImportBatchSchema = z
  .object({
    schemaVersion: z.literal(TELEMETRY_SCHEMA_VERSION),
    id: OpaqueIdSchema,
    siteId: OpaqueIdSchema.nullable().default(null),
    sourceKind: LogSourceKindSchema,
    sourceSchemaVersion: BoundedTextSchema(TELEMETRY_LIMITS.maxVersionLength).min(1),
    parserVersion: BoundedTextSchema(TELEMETRY_LIMITS.maxVersionLength).min(1),
    fileSha256: Sha256HexSchema,
    startedAt: z.iso.datetime({ offset: true }),
    completedAt: z.iso.datetime({ offset: true }).nullable().default(null),
    rowsSeen: z.number().int().min(0),
    rowsAccepted: z.number().int().min(0),
    rowsRejected: z.number().int().min(0),
    timezoneAssumption: BoundedTextSchema(64).min(1),
    rawContentRetained: z.literal(false).default(false),
    status: ImportBatchStatusSchema,
  })
  .strict()
  .superRefine((batch, ctx) => {
    if (batch.rowsAccepted + batch.rowsRejected > batch.rowsSeen) {
      ctx.addIssue({
        code: "custom",
        path: ["rowsAccepted"],
        message: "rowsAccepted + rowsRejected must not exceed rowsSeen.",
      });
    }
    if (batch.status === "completed") {
      if (batch.completedAt === null) {
        ctx.addIssue({
          code: "custom",
          path: ["completedAt"],
          message: "completedAt is required when status is 'completed'.",
        });
      }
      if (batch.rowsAccepted + batch.rowsRejected !== batch.rowsSeen) {
        ctx.addIssue({
          code: "custom",
          path: ["rowsSeen"],
          message: "Completed batches must account for every seen row (accepted + rejected).",
        });
      }
    }
    if (batch.completedAt !== null && Date.parse(batch.completedAt) < Date.parse(batch.startedAt)) {
      ctx.addIssue({
        code: "custom",
        path: ["completedAt"],
        message: "completedAt must not be earlier than startedAt.",
      });
    }
  });

/**
 * Minimized normalized HTTP request observation (ADR-003, ADR-004, DATA_MODEL.md).
 * Strictly rejects unknown keys (including IP addresses, cookies, authorization headers, and raw query strings).
 */
export const RequestObservationSchema = z
  .object({
    schemaVersion: z.literal(TELEMETRY_SCHEMA_VERSION),
    id: OpaqueIdSchema,
    siteId: OpaqueIdSchema.nullable().default(null),
    importBatchId: OpaqueIdSchema,
    evidenceCategory: z.enum(["crawler_request", "human_referral"]),
    observedAt: z.iso.datetime({ offset: true }),
    method: HttpMethodSchema,
    normalizedPath: NormalizedPathSchema,
    statusCode: z.number().int().min(100).max(599),
    userAgentClaim: BoundedTextSchema(TELEMETRY_LIMITS.maxUserAgentClaimLength).nullable(),
    refererHost: RefererHostSchema.nullable().default(null),
    bytesSent: z.number().int().min(0).nullable().default(null),
    classification: RequestClassificationSchema,
    confidence: ConfidenceLevelSchema,
    evidenceType: EvidenceTypeSchema,
    rulesetVersion: BoundedTextSchema(TELEMETRY_LIMITS.maxVersionLength).min(1),
    matchedSignals: z
      .array(BoundedTextSchema(TELEMETRY_LIMITS.maxSignalLength).min(1))
      .max(TELEMETRY_LIMITS.maxMatchedSignals)
      .default([]),
    limitations: z
      .array(BoundedTextSchema(TELEMETRY_LIMITS.maxLimitationLength).min(1))
      .min(1)
      .max(TELEMETRY_LIMITS.maxLimitations)
      .default([CRAWLER_EVIDENCE_LIMITATION]),
    sourceRecordFingerprint: Sha256HexSchema,
  })
  .strict()
  .superRefine((obs, ctx) => {
    // ADR-004: manual_sample belongs only in AnswerObservationSchema.
    if (obs.evidenceType === "manual_sample") {
      ctx.addIssue({
        code: "custom",
        path: ["evidenceType"],
        message: "manual_sample evidence is only valid for sampled_answer_observation records.",
      });
    }

    // ADR-003: User-Agent is spoofable and cannot establish verified provider identity or high confidence.
    if (obs.evidenceType === "user_agent_string") {
      if (obs.classification === "verified_provider_network") {
        ctx.addIssue({
          code: "custom",
          path: ["classification"],
          message:
            "user_agent_string evidence cannot produce verified_provider_network classification (ADR-003).",
        });
      }
      if (obs.confidence === "high") {
        ctx.addIssue({
          code: "custom",
          path: ["confidence"],
          message: "user_agent_string evidence cannot claim high confidence (ADR-003).",
        });
      }
    }

    // verified_provider_network requires network-level verification evidence.
    if (
      obs.classification === "verified_provider_network" &&
      obs.evidenceType !== "provider_ip_range" &&
      obs.evidenceType !== "reverse_dns_and_forward_confirm"
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["evidenceType"],
        message:
          "verified_provider_network requires provider_ip_range or reverse_dns_and_forward_confirm evidence.",
      });
    }

    // Unknown evidence/classification cannot claim high confidence.
    if (
      (obs.evidenceType === "unknown" || obs.classification === "unknown") &&
      obs.confidence === "high"
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["confidence"],
        message: "Unknown classification or evidence cannot claim high confidence.",
      });
    }

    // Human referrals and http_referer evidence require a minimized refererHost.
    if (obs.evidenceCategory === "human_referral" && obs.refererHost === null) {
      ctx.addIssue({
        code: "custom",
        path: ["refererHost"],
        message: "human_referral observations require a minimized refererHost.",
      });
    }
    if (obs.evidenceType === "http_referer" && obs.evidenceCategory !== "human_referral") {
      ctx.addIssue({
        code: "custom",
        path: ["evidenceCategory"],
        message: "http_referer evidence must use evidenceCategory 'human_referral'.",
      });
    }
    if (obs.evidenceType === "http_referer" && obs.refererHost === null) {
      ctx.addIssue({
        code: "custom",
        path: ["refererHost"],
        message: "http_referer evidence requires a minimized refererHost.",
      });
    }
  });

/**
 * Sampled answer / citation observation (DATA_MODEL.md, ADR-004).
 * Stored separately from HTTP request observations.
 */
export const AnswerObservationSchema = z
  .object({
    schemaVersion: z.literal(TELEMETRY_SCHEMA_VERSION),
    id: OpaqueIdSchema,
    siteId: OpaqueIdSchema.nullable().default(null),
    evidenceCategory: z.literal("sampled_answer_observation").default("sampled_answer_observation"),
    evidenceType: z.literal("manual_sample").default("manual_sample"),
    observedAt: z.iso.datetime({ offset: true }),
    providerProduct: BoundedTextSchema(128).min(1),
    modelLabelAsReported: BoundedTextSchema(128).nullable().default(null),
    promptTemplateId: OpaqueIdSchema,
    locale: BoundedTextSchema(32).min(1),
    runMethod: z.enum(["manual", "scripted_sample"]),
    resultHash: Sha256HexSchema,
    citationUrlPresent: z.boolean(),
    evidenceUrl: NormalizedHttpUrlSchema.nullable().default(null),
    samplingNotes: BoundedTextSchema(1024).nullable().default(null),
    limitations: z
      .array(BoundedTextSchema(TELEMETRY_LIMITS.maxLimitationLength).min(1))
      .min(1)
      .max(TELEMETRY_LIMITS.maxLimitations)
      .default([ANSWER_SAMPLE_LIMITATION]),
  })
  .strict();

export type TrafficEvidenceCategory = z.infer<typeof TrafficEvidenceCategorySchema>;
export type RequestClassification = z.infer<typeof RequestClassificationSchema>;
export type ConfidenceLevel = z.infer<typeof ConfidenceLevelSchema>;
export type EvidenceType = z.infer<typeof EvidenceTypeSchema>;
export type LogSourceKind = z.infer<typeof LogSourceKindSchema>;
export type ImportBatchStatus = z.infer<typeof ImportBatchStatusSchema>;
export type ImportBatch = z.infer<typeof ImportBatchSchema>;
export type RequestObservation = z.infer<typeof RequestObservationSchema>;
export type AnswerObservation = z.infer<typeof AnswerObservationSchema>;
