import { z } from "zod";

export const AUDIT_SCHEMA_VERSION = "1.0.0" as const;

export const AUDIT_CONFIG_LIMITS = {
  maxPages: { min: 1, max: 200, default: 25 },
  maxDepth: { min: 0, max: 5, default: 2 },
  timeoutMs: { min: 500, max: 30_000, default: 10_000 },
  maxBytesPerResponse: { min: 1_024, max: 10_485_760, default: 2_097_152 },
  maxRedirects: { min: 0, max: 10, default: 5 },
  maxUserAgentLength: 256,
} as const;

export const DEFAULT_AUDIT_USER_AGENT =
  "AITrafficGravity-Audit/0.0.0 (+https://aitrafficgravity.com)";

export const DEFAULT_AUDIT_LIMITATIONS: readonly string[] = [
  "Findings reflect only what was observed during this bounded scan.",
  "A scan result does not prove AI model ingestion, training, answer inclusion, or citation.",
  "robots.txt expresses crawler preferences only and is not authentication or access control.",
];

export const ROBOTS_NON_SECURITY_NOTE =
  "robots.txt expresses crawler preferences only; it is not authentication, privacy enforcement, or access control.";

const FORBIDDEN_EVIDENCE_KEYS = new Set([
  "cookie",
  "set-cookie",
  "authorization",
  "proxy-authorization",
  "x-api-key",
  "api-key",
  "apikey",
]);

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

const HttpUrlSyntaxSchema = z.url({ protocol: /^https?$/ });

function isNormalizedPublicHttpUrl(value: string): boolean {
  if (hasControlChars(value) || value.includes("?") || value.includes("#")) {
    return false;
  }
  const schemeEnd = value.indexOf("://");
  if (schemeEnd === -1) {
    return false;
  }
  const afterScheme = value.slice(schemeEnd + 3);
  const pathStart = afterScheme.indexOf("/");
  const authority = pathStart === -1 ? afterScheme : afterScheme.slice(0, pathStart);
  if (authority.length === 0 || authority.includes("@") || authority.includes("\\")) {
    return false;
  }
  return HttpUrlSyntaxSchema.safeParse(value).success;
}

const BoundedTextSchema = (maxLength: number) =>
  z
    .string()
    .max(maxLength)
    .refine((value) => !hasControlChars(value), {
      message: "Must not contain control characters.",
    });

export const NormalizedHttpUrlSchema = z
  .string()
  .min(1)
  .max(2048)
  .refine(isNormalizedPublicHttpUrl, {
    message:
      "Must be an HTTP(S) URL without credentials, query strings, fragments, or control characters.",
  });

export const RuleIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9._-]{1,63}$/, "Rule ID must be a stable lowercase identifier.");

export const AuditSeveritySchema = z.enum(["info", "low", "medium", "high", "critical"]);

export const AuditRunStatusSchema = z.enum(["completed", "partial", "failed"]);

export const AuditModeSchema = z.enum(["local_fixture", "public_url"]);

export const AuditFindingStatusSchema = z.enum(["open", "acknowledged", "resolved", "ignored"]);

export const StructuredDataStatusSchema = z.enum(["none", "valid", "invalid", "mixed"]);

export const RobotsParseStatusSchema = z.enum([
  "not_fetched",
  "parsed",
  "malformed",
  "empty",
  "error",
]);

export const SitemapParseStatusSchema = z.enum(["not_fetched", "parsed", "malformed", "error"]);

export const AuditConfigSchema = z
  .object({
    maxPages: z
      .number()
      .int()
      .min(AUDIT_CONFIG_LIMITS.maxPages.min)
      .max(AUDIT_CONFIG_LIMITS.maxPages.max)
      .default(AUDIT_CONFIG_LIMITS.maxPages.default),
    maxDepth: z
      .number()
      .int()
      .min(AUDIT_CONFIG_LIMITS.maxDepth.min)
      .max(AUDIT_CONFIG_LIMITS.maxDepth.max)
      .default(AUDIT_CONFIG_LIMITS.maxDepth.default),
    timeoutMs: z
      .number()
      .int()
      .min(AUDIT_CONFIG_LIMITS.timeoutMs.min)
      .max(AUDIT_CONFIG_LIMITS.timeoutMs.max)
      .default(AUDIT_CONFIG_LIMITS.timeoutMs.default),
    maxBytesPerResponse: z
      .number()
      .int()
      .min(AUDIT_CONFIG_LIMITS.maxBytesPerResponse.min)
      .max(AUDIT_CONFIG_LIMITS.maxBytesPerResponse.max)
      .default(AUDIT_CONFIG_LIMITS.maxBytesPerResponse.default),
    maxRedirects: z
      .number()
      .int()
      .min(AUDIT_CONFIG_LIMITS.maxRedirects.min)
      .max(AUDIT_CONFIG_LIMITS.maxRedirects.max)
      .default(AUDIT_CONFIG_LIMITS.maxRedirects.default),
    sameOriginOnly: z.boolean().default(true),
    respectRobots: z.boolean().default(true),
    userAgent: BoundedTextSchema(AUDIT_CONFIG_LIMITS.maxUserAgentLength)
      .min(1)
      .default(DEFAULT_AUDIT_USER_AGENT),
  })
  .strict();

export const AuditEvidenceValueSchema = z.union([
  BoundedTextSchema(512),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);

export const AuditEvidenceSchema = z
  .record(z.string().min(1).max(64), AuditEvidenceValueSchema)
  .refine((record) => Object.keys(record).length <= 20, {
    message: "Evidence object must contain at most 20 keys.",
  })
  .refine(
    (record) => Object.keys(record).every((key) => !FORBIDDEN_EVIDENCE_KEYS.has(key.toLowerCase())),
    {
      message: "Evidence must not store sensitive header or cookie fields.",
    },
  );

export const AuditFindingSchema = z
  .object({
    ruleId: RuleIdSchema,
    severity: AuditSeveritySchema,
    pageUrl: NormalizedHttpUrlSchema,
    message: BoundedTextSchema(512).min(1),
    remediation: BoundedTextSchema(1024).min(1),
    evidence: AuditEvidenceSchema,
    status: AuditFindingStatusSchema.default("open"),
  })
  .strict();

export const HeadingCountsSchema = z
  .object({
    h1: z.number().int().min(0),
    h2: z.number().int().min(0),
    h3: z.number().int().min(0),
    h4: z.number().int().min(0),
    h5: z.number().int().min(0),
    h6: z.number().int().min(0),
  })
  .strict();

export const PageObservationSchema = z
  .object({
    url: NormalizedHttpUrlSchema,
    statusCode: z.number().int().min(100).max(599).nullable(),
    contentType: BoundedTextSchema(256).nullable(),
    bytesReceived: z.number().int().min(0).max(AUDIT_CONFIG_LIMITS.maxBytesPerResponse.max),
    canonicalUrl: NormalizedHttpUrlSchema.nullable(),
    title: BoundedTextSchema(512).nullable(),
    metaDescription: BoundedTextSchema(1024).nullable(),
    headingCounts: HeadingCountsSchema,
    internalLinkCount: z.number().int().min(0),
    externalLinkCount: z.number().int().min(0),
    structuredDataStatus: StructuredDataStatusSchema,
    errors: z.array(BoundedTextSchema(512)).max(50).default([]),
  })
  .strict();

export const RobotsObservationSchema = z
  .object({
    url: NormalizedHttpUrlSchema,
    fetched: z.boolean(),
    statusCode: z.number().int().min(100).max(599).nullable(),
    parseStatus: RobotsParseStatusSchema,
    disallowedPaths: z.array(BoundedTextSchema(512)).max(200).default([]),
    sitemapUrls: z.array(NormalizedHttpUrlSchema).max(50).default([]),
    note: BoundedTextSchema(512).min(1).default(ROBOTS_NON_SECURITY_NOTE),
  })
  .strict();

export const SitemapObservationSchema = z
  .object({
    url: NormalizedHttpUrlSchema,
    fetched: z.boolean(),
    statusCode: z.number().int().min(100).max(599).nullable(),
    parseStatus: SitemapParseStatusSchema,
    urlCount: z.number().int().min(0),
    errors: z.array(BoundedTextSchema(512)).max(50).default([]),
  })
  .strict();

export const AuditFindingCountsSchema = z
  .object({
    info: z.number().int().min(0),
    low: z.number().int().min(0),
    medium: z.number().int().min(0),
    high: z.number().int().min(0),
    critical: z.number().int().min(0),
  })
  .strict();

export const AuditSummarySchema = z
  .object({
    pagesVisited: z.number().int().min(0),
    pagesSucceeded: z.number().int().min(0),
    pagesFailed: z.number().int().min(0),
    findingCounts: AuditFindingCountsSchema,
  })
  .strict();

export const AuditReportSchema = z
  .object({
    schemaVersion: z.literal(AUDIT_SCHEMA_VERSION),
    toolVersion: BoundedTextSchema(64).min(1),
    rulesetVersion: BoundedTextSchema(64).min(1),
    mode: AuditModeSchema,
    target: BoundedTextSchema(2048).min(1),
    startedAt: z.iso.datetime({ offset: true }),
    finishedAt: z.iso.datetime({ offset: true }),
    status: AuditRunStatusSchema,
    config: AuditConfigSchema,
    limitations: z
      .array(BoundedTextSchema(512).min(1))
      .min(1)
      .max(20)
      .default([...DEFAULT_AUDIT_LIMITATIONS]),
    summary: AuditSummarySchema,
    pages: z.array(PageObservationSchema).max(AUDIT_CONFIG_LIMITS.maxPages.max),
    findings: z.array(AuditFindingSchema).max(1000),
    robots: RobotsObservationSchema.nullable(),
    sitemaps: z.array(SitemapObservationSchema).max(20),
  })
  .strict()
  .superRefine((report, ctx) => {
    if (report.mode === "public_url" && !isNormalizedPublicHttpUrl(report.target)) {
      ctx.addIssue({
        code: "custom",
        path: ["target"],
        message:
          "Public URL audits require an HTTP(S) target without credentials, query strings, fragments, or control characters.",
      });
    }
    if (Date.parse(report.finishedAt) < Date.parse(report.startedAt)) {
      ctx.addIssue({
        code: "custom",
        path: ["finishedAt"],
        message: "finishedAt must not be earlier than startedAt.",
      });
    }
  });

export type AuditSeverity = z.infer<typeof AuditSeveritySchema>;
export type AuditRunStatus = z.infer<typeof AuditRunStatusSchema>;
export type AuditMode = z.infer<typeof AuditModeSchema>;
export type AuditFindingStatus = z.infer<typeof AuditFindingStatusSchema>;
export type StructuredDataStatus = z.infer<typeof StructuredDataStatusSchema>;
export type RobotsParseStatus = z.infer<typeof RobotsParseStatusSchema>;
export type SitemapParseStatus = z.infer<typeof SitemapParseStatusSchema>;
export type AuditConfig = z.infer<typeof AuditConfigSchema>;
export type AuditEvidenceValue = z.infer<typeof AuditEvidenceValueSchema>;
export type AuditEvidence = z.infer<typeof AuditEvidenceSchema>;
export type AuditFinding = z.infer<typeof AuditFindingSchema>;
export type HeadingCounts = z.infer<typeof HeadingCountsSchema>;
export type PageObservation = z.infer<typeof PageObservationSchema>;
export type RobotsObservation = z.infer<typeof RobotsObservationSchema>;
export type SitemapObservation = z.infer<typeof SitemapObservationSchema>;
export type AuditFindingCounts = z.infer<typeof AuditFindingCountsSchema>;
export type AuditSummary = z.infer<typeof AuditSummarySchema>;
export type AuditReport = z.infer<typeof AuditReportSchema>;
