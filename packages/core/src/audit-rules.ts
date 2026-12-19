import {
  AuditFindingSchema,
  AuditSummarySchema,
  type AuditFinding,
  type AuditFindingCounts,
  type AuditMode,
  type AuditSeverity,
  type AuditSummary,
  type PageObservation,
  type RobotsObservation,
  type SitemapObservation,
} from "@aitrafficgravity/schemas";

export const AUDIT_RULESET_VERSION = "audit-rules-1.0.0" as const;

export interface AuditRuleDefinition {
  readonly ruleId: string;
  readonly defaultSeverity: AuditSeverity;
  readonly title: string;
  readonly description: string;
}

export const AUDIT_RULE_CATALOG: readonly AuditRuleDefinition[] = [
  {
    ruleId: "http.status-error",
    defaultSeverity: "high",
    title: "HTTP error or failed fetch",
    description:
      "Observed a 4xx/5xx HTTP status or failed to retrieve the page during a public URL scan.",
  },
  {
    ruleId: "html.missing-title",
    defaultSeverity: "medium",
    title: "Missing document title",
    description: "No non-empty <title> element was observed on this scan.",
  },
  {
    ruleId: "html.missing-meta-description",
    defaultSeverity: "low",
    title: "Missing meta description",
    description: "No non-empty meta description tag was observed on this scan.",
  },
  {
    ruleId: "html.missing-canonical",
    defaultSeverity: "low",
    title: "Missing canonical link",
    description: "No valid <link rel='canonical'> URL was observed on this scan.",
  },
  {
    ruleId: "html.missing-lang",
    defaultSeverity: "low",
    title: "Missing HTML lang attribute",
    description: "No non-empty lang attribute was observed on the <html> element.",
  },
  {
    ruleId: "html.missing-h1",
    defaultSeverity: "medium",
    title: "Missing H1 heading",
    description: "No <h1> element was observed in the document.",
  },
  {
    ruleId: "html.multiple-h1",
    defaultSeverity: "low",
    title: "Multiple H1 headings",
    description: "More than one <h1> element was observed in the document.",
  },
  {
    ruleId: "html.skipped-heading-level",
    defaultSeverity: "info",
    title: "Skipped heading level",
    description: "Consecutive headings jumped down by more than one level (for example h1 to h3).",
  },
  {
    ruleId: "html.empty-heading",
    defaultSeverity: "low",
    title: "Empty heading element",
    description: "One or more heading elements had empty text after trimming whitespace.",
  },
  {
    ruleId: "structured-data.none",
    defaultSeverity: "info",
    title: "No JSON-LD structured data observed",
    description: "No <script type='application/ld+json'> blocks were observed on this page.",
  },
  {
    ruleId: "structured-data.invalid",
    defaultSeverity: "medium",
    title: "Invalid or partially invalid JSON-LD",
    description: "At least one JSON-LD block failed JSON parsing or exceeded size bounds.",
  },
  {
    ruleId: "links.unsafe-or-unsupported",
    defaultSeverity: "info",
    title: "Ignored unsafe or unsupported links",
    description:
      "One or more links used unsupported schemes or blocked/private hosts and were excluded.",
  },
  {
    ruleId: "robots.missing-or-unparseable",
    defaultSeverity: "info",
    title: "robots.txt unavailable or malformed",
    description:
      "robots.txt could not be fetched or contained malformed directives (note: robots.txt is not a security control).",
  },
  {
    ruleId: "sitemap.missing-or-malformed",
    defaultSeverity: "info",
    title: "Sitemap unavailable or malformed",
    description: "No sitemap observation was available or one or more sitemaps failed parsing.",
  },
];

export interface HeadingSample {
  readonly level: 1 | 2 | 3 | 4 | 5 | 6;
  readonly text: string;
}

export interface IgnoredLinksInput {
  readonly missingHref: number;
  readonly blockedOrUnsupported: number;
}

export interface JsonLdInput {
  readonly totalBlocks: number;
  readonly validBlocks: number;
  readonly invalidBlocks: number;
}

export interface AuditPageInput {
  readonly observation: PageObservation;
  readonly mode?: AuditMode;
  readonly lang?: string | null;
  readonly headings?: readonly HeadingSample[];
  readonly ignoredLinks?: IgnoredLinksInput;
  readonly jsonLd?: JsonLdInput;
}

export interface EvaluateSiteRulesInput {
  readonly targetUrl: string;
  readonly pages: readonly AuditPageInput[];
  readonly robots?: RobotsObservation | null;
  readonly sitemaps?: readonly SitemapObservation[];
}

export interface SiteRuleEvaluation {
  readonly rulesetVersion: typeof AUDIT_RULESET_VERSION;
  readonly findings: readonly AuditFinding[];
  readonly summary: AuditSummary;
}

const SEVERITY_RANK: Readonly<Record<AuditSeverity, number>> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

function compareFindings(a: AuditFinding, b: AuditFinding): number {
  const rankDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
  if (rankDiff !== 0) {
    return rankDiff;
  }
  const urlDiff = a.pageUrl.localeCompare(b.pageUrl);
  if (urlDiff !== 0) {
    return urlDiff;
  }
  return a.ruleId.localeCompare(b.ruleId);
}

function makeFinding(input: {
  ruleId: string;
  severity: AuditSeverity;
  pageUrl: string;
  message: string;
  remediation: string;
  evidence: Record<string, string | number | boolean | null>;
}): AuditFinding {
  return AuditFindingSchema.parse({
    ...input,
    status: "open",
  });
}

function isHtmlContentType(contentType: string | null): boolean {
  if (contentType === null) {
    return true;
  }
  const mime = (contentType.split(";")[0] ?? "").trim().toLowerCase();
  return mime === "text/html" || mime === "application/xhtml+xml" || mime === "";
}

/**
 * Evaluates deterministic, observed-on-scan audit rules for a single page.
 * Does not claim model ingestion, training, answer inclusion, or citations.
 */
export function evaluatePageRules(input: AuditPageInput): readonly AuditFinding[] {
  const { observation } = input;
  const mode: AuditMode = input.mode ?? "public_url";
  const pageUrl = observation.url;
  const findings: AuditFinding[] = [];

  if (mode === "public_url") {
    if (observation.statusCode === null) {
      findings.push(
        makeFinding({
          ruleId: "http.status-error",
          severity: "high",
          pageUrl,
          message: "Page could not be retrieved during this scan.",
          remediation:
            "Verify origin availability, TLS configuration, DNS records, and response timeouts.",
          evidence: {
            statusCode: null,
            errorCount: observation.errors.length,
          },
        }),
      );
      return findings.sort(compareFindings);
    }
    if (observation.statusCode >= 400) {
      findings.push(
        makeFinding({
          ruleId: "http.status-error",
          severity: observation.statusCode >= 500 ? "high" : "medium",
          pageUrl,
          message: `Observed HTTP status ${observation.statusCode} on this scan.`,
          remediation:
            "Confirm whether this URL should return 200 OK, redirect cleanly, or be removed from internal links.",
          evidence: {
            statusCode: observation.statusCode,
          },
        }),
      );
      return findings.sort(compareFindings);
    }
  }

  // Do not evaluate HTML/metadata/structured-data rules against non-HTML resources (e.g. robots.txt, sitemap.xml).
  if (!isHtmlContentType(observation.contentType)) {
    return findings.sort(compareFindings);
  }

  if (observation.title === null || observation.title.trim().length === 0) {
    findings.push(
      makeFinding({
        ruleId: "html.missing-title",
        severity: "medium",
        pageUrl,
        message: "No non-empty <title> element was observed on this scan.",
        remediation: "Add a concise, descriptive <title> element inside <head>.",
        evidence: { hasTitle: false },
      }),
    );
  }

  if (observation.metaDescription === null || observation.metaDescription.trim().length === 0) {
    findings.push(
      makeFinding({
        ruleId: "html.missing-meta-description",
        severity: "low",
        pageUrl,
        message: "No non-empty meta description was observed on this scan.",
        remediation:
          'Add a factual <meta name="description" content="..."> element summarizing the page.',
        evidence: { hasMetaDescription: false },
      }),
    );
  }

  if (observation.canonicalUrl === null) {
    findings.push(
      makeFinding({
        ruleId: "html.missing-canonical",
        severity: "low",
        pageUrl,
        message: "No valid canonical link element was observed on this scan.",
        remediation:
          'Add a <link rel="canonical" href="..."> element pointing to the preferred URL.',
        evidence: { hasCanonical: false },
      }),
    );
  }

  if ("lang" in input && (input.lang === null || input.lang === undefined || input.lang === "")) {
    findings.push(
      makeFinding({
        ruleId: "html.missing-lang",
        severity: "low",
        pageUrl,
        message: "No non-empty lang attribute was observed on the <html> element.",
        remediation: 'Set a BCP 47 language tag on the root element, such as <html lang="en">.',
        evidence: { hasLang: false },
      }),
    );
  }

  if (observation.headingCounts.h1 === 0) {
    findings.push(
      makeFinding({
        ruleId: "html.missing-h1",
        severity: "medium",
        pageUrl,
        message: "No <h1> heading element was observed on this scan.",
        remediation: "Include one clear <h1> heading representing the primary page topic.",
        evidence: { h1Count: 0 },
      }),
    );
  } else if (observation.headingCounts.h1 > 1) {
    findings.push(
      makeFinding({
        ruleId: "html.multiple-h1",
        severity: "low",
        pageUrl,
        message: `Observed ${observation.headingCounts.h1} <h1> headings on this scan.`,
        remediation:
          "Consider using a single primary <h1> and nested <h2>-<h6> headings for subsections.",
        evidence: { h1Count: observation.headingCounts.h1 },
      }),
    );
  }

  if (input.headings !== undefined && input.headings.length > 0) {
    let emptyCount = 0;
    let skippedCount = 0;
    let firstSkip: string | null = null;
    let previousLevel: number | null = null;

    for (const heading of input.headings) {
      if (heading.text.trim().length === 0) {
        emptyCount += 1;
      }
      if (previousLevel !== null && heading.level - previousLevel > 1) {
        skippedCount += 1;
        if (firstSkip === null) {
          firstSkip = `h${previousLevel}->h${heading.level}`;
        }
      }
      previousLevel = heading.level;
    }

    if (emptyCount > 0) {
      findings.push(
        makeFinding({
          ruleId: "html.empty-heading",
          severity: "low",
          pageUrl,
          message: `Observed ${emptyCount} empty heading element(s) on this scan.`,
          remediation: "Remove empty heading tags or provide meaningful heading text.",
          evidence: { emptyHeadingCount: emptyCount },
        }),
      );
    }

    if (skippedCount > 0) {
      findings.push(
        makeFinding({
          ruleId: "html.skipped-heading-level",
          severity: "info",
          pageUrl,
          message: `Observed ${skippedCount} skipped heading level transition(s) on this scan.`,
          remediation:
            "Use sequential heading levels (for example h1 -> h2 -> h3) to keep document outline clear.",
          evidence: { skippedCount, firstSkip },
        }),
      );
    }
  }

  if (observation.structuredDataStatus === "none") {
    findings.push(
      makeFinding({
        ruleId: "structured-data.none",
        severity: "info",
        pageUrl,
        message: "No JSON-LD structured data blocks were observed on this scan.",
        remediation:
          "If appropriate for this page type, add valid schema.org JSON-LD. Structured data does not guarantee search or AI citation.",
        evidence: { structuredDataStatus: "none" },
      }),
    );
  } else if (
    observation.structuredDataStatus === "invalid" ||
    observation.structuredDataStatus === "mixed"
  ) {
    findings.push(
      makeFinding({
        ruleId: "structured-data.invalid",
        severity: "medium",
        pageUrl,
        message: `Observed ${observation.structuredDataStatus} JSON-LD structured data blocks on this scan.`,
        remediation:
          "Validate each <script type='application/ld+json'> block so it parses as clean JSON within size limits.",
        evidence: {
          structuredDataStatus: observation.structuredDataStatus,
          totalBlocks: input.jsonLd?.totalBlocks ?? null,
          validBlocks: input.jsonLd?.validBlocks ?? null,
          invalidBlocks: input.jsonLd?.invalidBlocks ?? null,
        },
      }),
    );
  }

  if (
    input.ignoredLinks !== undefined &&
    (input.ignoredLinks.blockedOrUnsupported > 0 || input.ignoredLinks.missingHref > 0)
  ) {
    findings.push(
      makeFinding({
        ruleId: "links.unsafe-or-unsupported",
        severity: "info",
        pageUrl,
        message:
          "Some anchor elements were skipped due to missing href, unsupported scheme, or blocked host.",
        remediation:
          "Use valid public HTTP(S) href values for crawlable links and remove placeholder or internal-only links from public pages.",
        evidence: {
          missingHref: input.ignoredLinks.missingHref,
          blockedOrUnsupported: input.ignoredLinks.blockedOrUnsupported,
        },
      }),
    );
  }

  return findings.sort(compareFindings);
}

/**
 * Evaluates page-level plus optional robots.txt/sitemap rules and builds a
 * schema-valid `AuditSummary` with deterministic finding order.
 */
export function evaluateSiteRules(input: EvaluateSiteRulesInput): SiteRuleEvaluation {
  const allFindings: AuditFinding[] = [];
  let pagesSucceeded = 0;
  let pagesFailed = 0;

  for (const page of input.pages) {
    const mode: AuditMode = page.mode ?? "public_url";
    const isFailed =
      mode === "public_url" &&
      (page.observation.statusCode === null || page.observation.statusCode >= 400);
    if (isFailed) {
      pagesFailed += 1;
    } else {
      pagesSucceeded += 1;
    }
    allFindings.push(...evaluatePageRules(page));
  }

  if (input.robots !== undefined && input.robots !== null) {
    const { parseStatus, statusCode, url } = input.robots;
    if (parseStatus === "malformed" || parseStatus === "error" || parseStatus === "not_fetched") {
      allFindings.push(
        makeFinding({
          ruleId: "robots.missing-or-unparseable",
          severity: parseStatus === "malformed" ? "low" : "info",
          pageUrl: url,
          message: `robots.txt status was "${parseStatus}" on this scan. robots.txt expresses crawler preferences only and is not a security control.`,
          remediation:
            "Publish a syntactically valid robots.txt if crawler preferences are intended. Use authentication/authorization — never robots.txt — to restrict private content.",
          evidence: {
            parseStatus,
            statusCode,
          },
        }),
      );
    }
  }

  if (input.sitemaps !== undefined) {
    if (input.sitemaps.length === 0) {
      allFindings.push(
        makeFinding({
          ruleId: "sitemap.missing-or-malformed",
          severity: "info",
          pageUrl: input.targetUrl,
          message: "No sitemap observation was recorded on this scan.",
          remediation:
            "If you want automated clients to discover canonical public URLs, consider publishing an XML sitemap and referencing it from robots.txt.",
          evidence: { sitemapCount: 0 },
        }),
      );
    } else {
      for (const sitemap of input.sitemaps) {
        if (sitemap.parseStatus === "malformed" || sitemap.parseStatus === "error") {
          allFindings.push(
            makeFinding({
              ruleId: "sitemap.missing-or-malformed",
              severity: "low",
              pageUrl: sitemap.url,
              message: `Sitemap status was "${sitemap.parseStatus}" on this scan.`,
              remediation:
                "Ensure the sitemap is well-formed XML (<urlset> or <sitemapindex>) with valid public HTTP(S) <loc> entries.",
              evidence: {
                parseStatus: sitemap.parseStatus,
                statusCode: sitemap.statusCode,
                urlCount: sitemap.urlCount,
                errorCount: sitemap.errors.length,
              },
            }),
          );
        }
      }
    }
  }

  const sortedFindings = [...allFindings].sort(compareFindings);

  const findingCounts: Record<keyof AuditFindingCounts, number> = {
    info: 0,
    low: 0,
    medium: 0,
    high: 0,
    critical: 0,
  };
  for (const finding of sortedFindings) {
    findingCounts[finding.severity] += 1;
  }

  const summary = AuditSummarySchema.parse({
    pagesVisited: input.pages.length,
    pagesSucceeded,
    pagesFailed,
    findingCounts,
  });

  return {
    rulesetVersion: AUDIT_RULESET_VERSION,
    findings: sortedFindings,
    summary,
  };
}
