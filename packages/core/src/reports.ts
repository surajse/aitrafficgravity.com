import {
  AUDIT_SCHEMA_VERSION,
  AuditConfigSchema,
  AuditReportSchema,
  DEFAULT_AUDIT_LIMITATIONS,
  ROBOTS_NON_SECURITY_NOTE,
  type AuditConfig,
  type AuditFinding,
  type AuditMode,
  type AuditReport,
  type AuditRunStatus,
  type AuditSeverity,
  type AuditSummary,
  type PageObservation,
  type RobotsObservation,
  type SitemapObservation,
} from "@aitrafficgravity/schemas";

export interface BuildAuditReportInput {
  readonly toolVersion: string;
  readonly rulesetVersion: string;
  readonly mode: AuditMode;
  readonly target: string;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly status: AuditRunStatus;
  readonly config?: Partial<AuditConfig>;
  readonly limitations?: readonly string[];
  readonly summary: AuditSummary;
  readonly pages: readonly PageObservation[];
  readonly findings: readonly AuditFinding[];
  readonly robots: RobotsObservation | null;
  readonly sitemaps: readonly SitemapObservation[];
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

/**
 * Escapes untrusted text for safe inclusion inside Markdown table cells so
 * adversarial titles, URLs, or messages cannot break tables, inject raw HTML,
 * or forge clickable Markdown links.
 */
export function escapeMarkdownCell(raw: string): string {
  return raw
    .replace(/\r\n|\r|\n/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/`/g, "\\`");
}

function formatInlineCode(raw: string): string {
  const sanitized = raw.replace(/\r\n|\r|\n/g, " ");
  let maxRun = 0;
  let currentRun = 0;
  for (let i = 0; i < sanitized.length; i += 1) {
    if (sanitized[i] === "`") {
      currentRun += 1;
      if (currentRun > maxRun) {
        maxRun = currentRun;
      }
    } else {
      currentRun = 0;
    }
  }
  const fence = "`".repeat(maxRun + 1);
  const needsPadding = sanitized.startsWith("`") || sanitized.endsWith("`");
  return needsPadding ? `${fence} ${sanitized} ${fence}` : `${fence}${sanitized}${fence}`;
}

/**
 * Assembles, canonically sorts, and validates a complete `AuditReport` via
 * `AuditReportSchema`.
 */
export function buildAuditReport(input: BuildAuditReportInput): AuditReport {
  const config = AuditConfigSchema.parse(input.config ?? {});
  const pages = [...input.pages].sort((a, b) => a.url.localeCompare(b.url));
  const findings = [...input.findings].sort(compareFindings);
  const sitemaps = [...input.sitemaps].sort((a, b) => a.url.localeCompare(b.url));
  const limitations =
    input.limitations !== undefined ? [...input.limitations] : [...DEFAULT_AUDIT_LIMITATIONS];

  return AuditReportSchema.parse({
    schemaVersion: AUDIT_SCHEMA_VERSION,
    toolVersion: input.toolVersion,
    rulesetVersion: input.rulesetVersion,
    mode: input.mode,
    target: input.target,
    startedAt: input.startedAt,
    finishedAt: input.finishedAt,
    status: input.status,
    config,
    limitations,
    summary: input.summary,
    pages,
    findings,
    robots: input.robots,
    sitemaps,
  });
}

/**
 * Validates and formats an `AuditReport` as deterministic pretty-printed UTF-8 JSON.
 * For repeated-run comparisons, exclude `startedAt` and `finishedAt`.
 */
export function formatAuditReportJson(report: AuditReport): string {
  const validated = AuditReportSchema.parse(report);
  return `${JSON.stringify(validated, null, 2)}\n`;
}

/**
 * Validates and formats an `AuditReport` as safe, deterministic Markdown.
 * Untrusted strings from crawled pages are escaped to prevent table breakage,
 * raw HTML injection, and forged links.
 */
export function formatAuditReportMarkdown(report: AuditReport): string {
  const validated = AuditReportSchema.parse(report);
  const lines: string[] = [];

  lines.push("# AITrafficGravity Audit Report");
  lines.push("");
  lines.push(`- **Target:** ${escapeMarkdownCell(validated.target)}`);
  lines.push(`- **Mode:** ${escapeMarkdownCell(validated.mode)}`);
  lines.push(`- **Status:** ${escapeMarkdownCell(validated.status)}`);
  lines.push(`- **Schema version:** ${formatInlineCode(validated.schemaVersion)}`);
  lines.push(`- **Tool version:** ${formatInlineCode(validated.toolVersion)}`);
  lines.push(`- **Ruleset version:** ${formatInlineCode(validated.rulesetVersion)}`);
  lines.push(`- **Started at:** ${formatInlineCode(validated.startedAt)}`);
  lines.push(`- **Finished at:** ${formatInlineCode(validated.finishedAt)}`);
  lines.push("");

  lines.push("## Limitations");
  lines.push("");
  for (const item of validated.limitations) {
    lines.push(`- ${escapeMarkdownCell(item)}`);
  }
  lines.push("");

  lines.push("## Summary");
  lines.push("");
  lines.push("| Metric | Count |");
  lines.push("| --- | ---: |");
  lines.push(`| Pages visited | ${validated.summary.pagesVisited} |`);
  lines.push(`| Pages succeeded | ${validated.summary.pagesSucceeded} |`);
  lines.push(`| Pages failed | ${validated.summary.pagesFailed} |`);
  lines.push(`| Critical findings | ${validated.summary.findingCounts.critical} |`);
  lines.push(`| High findings | ${validated.summary.findingCounts.high} |`);
  lines.push(`| Medium findings | ${validated.summary.findingCounts.medium} |`);
  lines.push(`| Low findings | ${validated.summary.findingCounts.low} |`);
  lines.push(`| Info findings | ${validated.summary.findingCounts.info} |`);
  lines.push("");

  lines.push("## Findings");
  lines.push("");
  const orderedFindings = [...validated.findings].sort(compareFindings);
  if (orderedFindings.length === 0) {
    lines.push("No findings emitted on this scan.");
  } else {
    lines.push("| Severity | Rule ID | Page URL | Message | Remediation | Evidence |");
    lines.push("| --- | --- | --- | --- | --- | --- |");
    for (const finding of orderedFindings) {
      const evidenceJson = escapeMarkdownCell(JSON.stringify(finding.evidence));
      lines.push(
        `| ${escapeMarkdownCell(finding.severity)} | ${formatInlineCode(finding.ruleId)} | ${escapeMarkdownCell(finding.pageUrl)} | ${escapeMarkdownCell(finding.message)} | ${escapeMarkdownCell(finding.remediation)} | ${formatInlineCode(evidenceJson)} |`,
      );
    }
  }
  lines.push("");

  lines.push("## Pages Observed");
  lines.push("");
  if (validated.pages.length === 0) {
    lines.push("No pages recorded.");
  } else {
    lines.push(
      "| URL | HTTP Status | Bytes | Title | Canonical | Structured Data | Links (int/ext) |",
    );
    lines.push("| --- | --- | ---: | --- | --- | --- | ---: |");
    for (const page of validated.pages) {
      const statusText = page.statusCode === null ? "null" : String(page.statusCode);
      const titleText = page.title === null ? "—" : escapeMarkdownCell(page.title);
      const canonicalText =
        page.canonicalUrl === null ? "—" : escapeMarkdownCell(page.canonicalUrl);
      lines.push(
        `| ${escapeMarkdownCell(page.url)} | ${statusText} | ${page.bytesReceived} | ${titleText} | ${canonicalText} | ${escapeMarkdownCell(page.structuredDataStatus)} | ${page.internalLinkCount}/${page.externalLinkCount} |`,
      );
    }
  }
  lines.push("");

  lines.push("## Robots & Sitemaps");
  lines.push("");
  if (validated.robots === null) {
    lines.push(`- **robots.txt:** Not observed. ${escapeMarkdownCell(ROBOTS_NON_SECURITY_NOTE)}`);
  } else {
    lines.push(
      `- **robots.txt:** ${escapeMarkdownCell(validated.robots.url)} — status: ${escapeMarkdownCell(validated.robots.parseStatus)} (HTTP ${validated.robots.statusCode === null ? "null" : validated.robots.statusCode}, disallowed paths: ${validated.robots.disallowedPaths.length}, sitemap refs: ${validated.robots.sitemapUrls.length})`,
    );
    lines.push(`- **Note:** ${escapeMarkdownCell(validated.robots.note)}`);
  }

  if (validated.sitemaps.length === 0) {
    lines.push("- **Sitemaps:** None observed.");
  } else {
    for (const sitemap of validated.sitemaps) {
      lines.push(
        `- **Sitemap:** ${escapeMarkdownCell(sitemap.url)} — status: ${escapeMarkdownCell(sitemap.parseStatus)} (HTTP ${sitemap.statusCode === null ? "null" : sitemap.statusCode}, URLs: ${sitemap.urlCount}, errors: ${sitemap.errors.length})`,
      );
    }
  }
  lines.push("");

  return lines.join("\n");
}
