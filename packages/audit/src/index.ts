import { getCoreRuntimeInfo } from "@aitrafficgravity/core";

/**
 * Audit engine package.
 * URL normalization and SSRF guard implemented in T011.
 * Bounded HTTP fetcher, robots/sitemap, and HTML extraction start in T012-T014.
 */
export const AUDIT_PACKAGE_VERSION = "0.0.0";

export function getAuditPackageStatus(): string {
  const info = getCoreRuntimeInfo();
  return `audit@${AUDIT_PACKAGE_VERSION} (core@${info.coreVersion}, schemas@${info.schemasVersion})`;
}

export {
  MAX_AUDIT_URL_LENGTH,
  isSameOrigin,
  normalizeAuditUrl,
  resolveRedirectLocation,
} from "./url.js";
export type {
  NormalizeAuditUrlOptions,
  NormalizeAuditUrlResult,
  NormalizedAuditUrl,
  UrlRejection,
  UrlRejectionReason,
} from "./url.js";

export { checkHostnameAllowed, checkPublicIpAddress, isPublicIpAddress } from "./ip-guard.js";
export type {
  HostnameBlockReason,
  HostnameCheckResult,
  IpBlockReason,
  IpCheckResult,
} from "./ip-guard.js";

export { validateRedirectUrl, validateTargetUrl } from "./ssrf-guard.js";
export type {
  DnsAddress,
  DnsResolver,
  SsrfRejection,
  SsrfRejectionReason,
  SsrfValidationResult,
  ValidateRedirectOptions,
  ValidatedTarget,
} from "./ssrf-guard.js";

export { CrawlBudget } from "./crawl-budget.js";
export type {
  CrawlBudgetLimits,
  CrawlBudgetRejectionReason,
  CrawlBudgetResult,
} from "./crawl-budget.js";

export { createNodeDnsResolver, executePinnedHttpRequest, fetchUrl } from "./fetcher.js";
export type {
  FetchErrorReason,
  FetchFailure,
  FetchResult,
  FetchSuccess,
  FetcherConfig,
  PinnedRequestOptions,
} from "./fetcher.js";

export {
  fetchRobotsObservation,
  isPathAllowedByRobots,
  matchRobotsPattern,
  parseRobotsTxt,
} from "./robots.js";
export type { ParsedRobotsTxt, RobotsGroup, RobotsRule } from "./robots.js";

export { parseSitemapXml } from "./sitemap.js";
export type { ParsedSitemapXml } from "./sitemap.js";

export { extractHtmlMetadata } from "./html-extract.js";
export type {
  ExtractedHeading,
  ExtractedHtmlPage,
  HtmlExtractOptions,
  IgnoredLinksSummary,
  JsonLdSummary,
} from "./html-extract.js";
