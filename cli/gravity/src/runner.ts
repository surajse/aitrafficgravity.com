import { readFile, stat } from "node:fs/promises";
import {
  CrawlBudget,
  checkHostnameAllowed,
  extractHtmlMetadata,
  fetchRobotsObservation,
  fetchUrl,
  isPathAllowedByRobots,
  normalizeAuditUrl,
  parseSitemapXml,
  type FetchResult,
} from "@aitrafficgravity/audit";
import {
  AUDIT_RULESET_VERSION,
  buildAuditReport,
  evaluateSiteRules,
  type AuditPageInput,
} from "@aitrafficgravity/core";
import {
  AuditConfigSchema,
  type AuditConfig,
  type AuditReport,
  type AuditRunStatus,
  type PageObservation,
  type RobotsObservation,
  type SitemapObservation,
} from "@aitrafficgravity/schemas";

export const CLI_VERSION = "0.0.0" as const;
const MAX_SITEMAPS_PER_AUDIT = 3;
const DEFAULT_FIXTURE_BASE_URL = "https://example.com/";

export interface PublicAuditDeps {
  readonly fetcher?: (url: string, config: AuditConfig) => Promise<FetchResult>;
  readonly now?: () => Date;
}

export class AuditCliError extends Error {
  readonly exitCode: number;

  constructor(message: string, exitCode = 1) {
    super(message);
    this.name = "AuditCliError";
    this.exitCode = exitCode;
  }
}

function isHtmlContentType(contentType: string | null): boolean {
  if (contentType === null) {
    return true;
  }
  const mime = (contentType.split(";")[0] ?? "").trim().toLowerCase();
  return mime === "text/html" || mime === "application/xhtml+xml" || mime === "";
}

function makeFailedPageObservation(
  url: string,
  statusCode: number | null,
  errorMessage: string,
): PageObservation {
  return {
    url,
    statusCode,
    contentType: null,
    bytesReceived: 0,
    canonicalUrl: null,
    title: null,
    metaDescription: null,
    headingCounts: { h1: 0, h2: 0, h3: 0, h4: 0, h5: 0, h6: 0 },
    internalLinkCount: 0,
    externalLinkCount: 0,
    structuredDataStatus: "none",
    errors: [errorMessage.slice(0, 512)],
  };
}

function parseConfigOrThrow(rawConfig: Partial<AuditConfig>): AuditConfig {
  const parsed = AuditConfigSchema.safeParse(rawConfig);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const path = firstIssue?.path.join(".") || "config";
    throw new AuditCliError(
      `Invalid audit configuration (${path}): ${firstIssue?.message ?? "validation failed"}.`,
      2,
    );
  }
  return parsed.data;
}

/**
 * Runs a completely offline audit against a local HTML fixture file.
 * Enforces `config.maxBytesPerResponse` before reading the file into memory.
 */
export async function runLocalFixtureAudit(
  filePath: string,
  rawConfig: Partial<AuditConfig> = {},
  options: { readonly baseUrl?: string; readonly now?: () => Date } = {},
): Promise<AuditReport> {
  const config = parseConfigOrThrow(rawConfig);
  const now = options.now ?? (() => new Date());
  const startedAt = now().toISOString();

  const rawBaseUrl = options.baseUrl ?? DEFAULT_FIXTURE_BASE_URL;
  const normalizedBase = normalizeAuditUrl(rawBaseUrl);
  if (!normalizedBase.ok) {
    throw new AuditCliError(`Invalid --base-url: ${normalizedBase.detail}`, 2);
  }

  let fileSize: number;
  try {
    const info = await stat(filePath);
    if (!info.isFile()) {
      throw new AuditCliError(`Fixture path is not a regular file: ${filePath}`, 1);
    }
    fileSize = info.size;
  } catch (err) {
    if (err instanceof AuditCliError) {
      throw err;
    }
    throw new AuditCliError(`Cannot read fixture file: ${filePath}`, 1);
  }

  if (fileSize > config.maxBytesPerResponse) {
    throw new AuditCliError(
      `Fixture file (${fileSize} bytes) exceeds maxBytesPerResponse (${config.maxBytesPerResponse} bytes).`,
      1,
    );
  }

  const html = await readFile(filePath, "utf8");
  const extracted = extractHtmlMetadata(normalizedBase.url, html, {
    statusCode: null,
    contentType: "text/html",
    bytesReceived: Buffer.byteLength(html, "utf8"),
    stripQuery: true,
  });

  const pageInput: AuditPageInput = {
    observation: extracted.observation,
    mode: "local_fixture",
    lang: extracted.lang,
    headings: extracted.headings,
    ignoredLinks: {
      missingHref: extracted.ignoredLinks.missingHref,
      blockedOrUnsupported: extracted.ignoredLinks.blockedOrUnsupported,
    },
    jsonLd: {
      totalBlocks: extracted.jsonLd.totalBlocks,
      validBlocks: extracted.jsonLd.validBlocks,
      invalidBlocks: extracted.jsonLd.invalidBlocks,
    },
  };

  const evaluation = evaluateSiteRules({
    targetUrl: normalizedBase.url,
    pages: [pageInput],
    robots: null,
  });

  const finishedAt = now().toISOString();
  return buildAuditReport({
    toolVersion: CLI_VERSION,
    rulesetVersion: AUDIT_RULESET_VERSION,
    mode: "local_fixture",
    target: filePath.replace(/\\/g, "/"),
    startedAt,
    finishedAt,
    status: "completed",
    config,
    summary: evaluation.summary,
    pages: [extracted.observation],
    findings: evaluation.findings,
    robots: null,
    sitemaps: [],
  });
}

/**
 * Runs a bounded, same-origin-by-default, SSRF-hardened audit against a public HTTP(S) URL.
 */
export async function runPublicUrlAudit(
  rawTargetUrl: string,
  rawConfig: Partial<AuditConfig> = {},
  deps: PublicAuditDeps = {},
): Promise<AuditReport> {
  const config = parseConfigOrThrow(rawConfig);
  const now = deps.now ?? (() => new Date());
  const startedAt = now().toISOString();

  const normalizedTarget = normalizeAuditUrl(rawTargetUrl);
  if (!normalizedTarget.ok) {
    throw new AuditCliError(`Invalid target URL: ${normalizedTarget.detail}`, 1);
  }
  const hostCheck = checkHostnameAllowed(normalizedTarget.hostname);
  if (!hostCheck.ok) {
    throw new AuditCliError(`Target URL blocked by SSRF policy: ${hostCheck.detail}`, 1);
  }

  const doFetch =
    deps.fetcher ??
    ((url: string, cfg: AuditConfig) =>
      fetchUrl(url, {
        timeoutMs: cfg.timeoutMs,
        maxBytesPerResponse: cfg.maxBytesPerResponse,
        maxRedirects: cfg.maxRedirects,
        sameOriginOnly: cfg.sameOriginOnly,
        userAgent: cfg.userAgent,
        stripQuery: true,
      }));

  let parsedRobots: Awaited<ReturnType<typeof fetchRobotsObservation>> | null = null;
  let robotsObservation: RobotsObservation | null = null;
  const sitemapObservations: SitemapObservation[] = [];

  if (config.respectRobots) {
    parsedRobots = await fetchRobotsObservation(normalizedTarget.origin, (url) =>
      doFetch(url, config),
    );
    robotsObservation = parsedRobots.observation;

    const sitemapCandidates = robotsObservation.sitemapUrls.slice(0, MAX_SITEMAPS_PER_AUDIT);
    for (const sitemapUrl of sitemapCandidates) {
      const sitemapNorm = normalizeAuditUrl(sitemapUrl);
      if (!sitemapNorm.ok || !checkHostnameAllowed(sitemapNorm.hostname).ok) {
        continue;
      }
      const res = await doFetch(sitemapNorm.url, config);
      if (!res.ok) {
        sitemapObservations.push({
          url: sitemapNorm.url,
          fetched: false,
          statusCode: res.statusCode ?? null,
          parseStatus: "error",
          urlCount: 0,
          errors: [res.detail.slice(0, 512)],
        });
        continue;
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        sitemapObservations.push({
          url: sitemapNorm.url,
          fetched: true,
          statusCode: res.statusCode,
          parseStatus: "not_fetched",
          urlCount: 0,
          errors: [`Sitemap returned HTTP ${res.statusCode}.`],
        });
        continue;
      }
      const parsedSitemap = parseSitemapXml(
        res.finalUrl,
        res.body.toString("utf8"),
        res.statusCode,
      );
      sitemapObservations.push(parsedSitemap.observation);
    }
  }

  const budget = new CrawlBudget({ maxPages: config.maxPages, maxDepth: config.maxDepth });
  const queue: Array<{ url: string; depth: number }> = [];
  if (budget.tryConsume(normalizedTarget.url, 0).allowed) {
    queue.push({ url: normalizedTarget.url, depth: 0 });
  }

  const pageInputs: AuditPageInput[] = [];
  const observations: PageObservation[] = [];

  while (queue.length > 0) {
    const item = queue.shift();
    if (item === undefined) {
      break;
    }

    if (config.respectRobots && parsedRobots !== null) {
      const parsedUrl = normalizeAuditUrl(item.url);
      if (
        parsedUrl.ok &&
        !isPathAllowedByRobots(parsedRobots, parsedUrl.pathname, config.userAgent)
      ) {
        const skippedObs = makeFailedPageObservation(
          item.url,
          null,
          "Skipped path disallowed by robots.txt preference (not a security control).",
        );
        observations.push(skippedObs);
        pageInputs.push({ observation: skippedObs, mode: "public_url" });
        continue;
      }
    }

    const res = await doFetch(item.url, config);
    if (!res.ok) {
      const failedObs = makeFailedPageObservation(
        item.url,
        res.statusCode ?? null,
        `${res.reason}: ${res.detail}`,
      );
      observations.push(failedObs);
      pageInputs.push({ observation: failedObs, mode: "public_url" });
      continue;
    }

    if (!isHtmlContentType(res.contentType)) {
      const nonHtmlObs: PageObservation = {
        url: res.finalUrl,
        statusCode: res.statusCode,
        contentType: res.contentType,
        bytesReceived: res.bytesReceived,
        canonicalUrl: null,
        title: null,
        metaDescription: null,
        headingCounts: { h1: 0, h2: 0, h3: 0, h4: 0, h5: 0, h6: 0 },
        internalLinkCount: 0,
        externalLinkCount: 0,
        structuredDataStatus: "none",
        errors: [`Skipped HTML extraction for content-type "${res.contentType ?? "unknown"}".`],
      };
      observations.push(nonHtmlObs);
      pageInputs.push({ observation: nonHtmlObs, mode: "public_url" });
      continue;
    }

    const extracted = extractHtmlMetadata(res.finalUrl, res.body.toString("utf8"), {
      statusCode: res.statusCode,
      contentType: res.contentType,
      bytesReceived: res.bytesReceived,
      stripQuery: true,
    });
    observations.push(extracted.observation);
    pageInputs.push({
      observation: extracted.observation,
      mode: "public_url",
      lang: extracted.lang,
      headings: extracted.headings,
      ignoredLinks: {
        missingHref: extracted.ignoredLinks.missingHref,
        blockedOrUnsupported: extracted.ignoredLinks.blockedOrUnsupported,
      },
      jsonLd: {
        totalBlocks: extracted.jsonLd.totalBlocks,
        validBlocks: extracted.jsonLd.validBlocks,
        invalidBlocks: extracted.jsonLd.invalidBlocks,
      },
    });

    const nextDepth = item.depth + 1;
    if (nextDepth <= config.maxDepth) {
      const candidateLinks = config.sameOriginOnly
        ? extracted.internalLinks
        : [...extracted.internalLinks, ...extracted.externalLinks];
      for (const link of candidateLinks) {
        if (budget.tryConsume(link, nextDepth).allowed) {
          queue.push({ url: link, depth: nextDepth });
        }
      }
    }
  }

  const evaluation = evaluateSiteRules({
    targetUrl: normalizedTarget.url,
    pages: pageInputs,
    robots: robotsObservation,
    sitemaps: sitemapObservations,
  });

  let status: AuditRunStatus = "completed";
  if (evaluation.summary.pagesVisited > 0 && evaluation.summary.pagesSucceeded === 0) {
    status = "failed";
  } else if (evaluation.summary.pagesFailed > 0) {
    status = "partial";
  }

  const finishedAt = now().toISOString();
  return buildAuditReport({
    toolVersion: CLI_VERSION,
    rulesetVersion: AUDIT_RULESET_VERSION,
    mode: "public_url",
    target: normalizedTarget.url,
    startedAt,
    finishedAt,
    status,
    config,
    summary: evaluation.summary,
    pages: observations,
    findings: evaluation.findings,
    robots: robotsObservation,
    sitemaps: sitemapObservations,
  });
}
