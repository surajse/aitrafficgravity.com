import {
  ROBOTS_NON_SECURITY_NOTE,
  RobotsObservationSchema,
  type RobotsObservation,
  type RobotsParseStatus,
} from "@aitrafficgravity/schemas";
import { fetchUrl, type FetchResult } from "./fetcher.js";
import { checkHostnameAllowed } from "./ip-guard.js";
import { normalizeAuditUrl } from "./url.js";

const MAX_DISALLOWED_PATHS = 200;
const MAX_SITEMAP_URLS = 50;
const MAX_PATH_LENGTH = 512;
const MAX_LINES = 5_000;

export interface RobotsRule {
  readonly directive: "allow" | "disallow";
  readonly path: string;
}

export interface RobotsGroup {
  readonly userAgents: readonly string[];
  readonly rules: readonly RobotsRule[];
}

export interface ParsedRobotsTxt {
  readonly observation: RobotsObservation;
  readonly groups: readonly RobotsGroup[];
  readonly warnings: readonly string[];
}

/**
 * Matches a robots.txt path pattern (supporting `*` wildcard and trailing `$` anchor)
 * against `pathname` using a deterministic O(n*m)-worst-case, zero-regex algorithm
 * (immune to catastrophic backtracking / ReDoS).
 */
export function matchRobotsPattern(pattern: string, pathname: string): boolean {
  const anchoredEnd = pattern.endsWith("$");
  const rawPat = anchoredEnd ? pattern.slice(0, -1) : pattern;

  // Collapse consecutive wildcards to avoid redundant scans.
  let pat = "";
  for (let i = 0; i < rawPat.length; i += 1) {
    const ch = rawPat[i] ?? "";
    if (ch === "*" && pat.endsWith("*")) {
      continue;
    }
    pat += ch;
  }

  let pIdx = 0;
  let tIdx = 0;
  let starIdx = -1;
  let matchIdx = 0;

  while (tIdx < pathname.length) {
    if (!anchoredEnd && pIdx === pat.length) {
      return true;
    }
    if (pIdx < pat.length && pat[pIdx] === "*") {
      starIdx = pIdx;
      matchIdx = tIdx;
      pIdx += 1;
      continue;
    }
    if (pIdx < pat.length && pat[pIdx] === pathname[tIdx]) {
      pIdx += 1;
      tIdx += 1;
      continue;
    }
    if (starIdx !== -1) {
      pIdx = starIdx + 1;
      matchIdx += 1;
      tIdx = matchIdx;
      continue;
    }
    // Prefix match succeeded only when pattern is exhausted and not end-anchored.
    return !anchoredEnd && pIdx === pat.length;
  }

  while (pIdx < pat.length && pat[pIdx] === "*") {
    pIdx += 1;
  }

  return pIdx === pat.length;
}

/**
 * Parses a `robots.txt` document deterministically without throwing on malformed lines.
 * Always attaches `ROBOTS_NON_SECURITY_NOTE` — `robots.txt` is never access control.
 */
export function parseRobotsTxt(
  rawUrl: string,
  rawText: string,
  statusCode: number | null = 200,
): ParsedRobotsTxt {
  const normalizedUrl = normalizeAuditUrl(rawUrl);
  const safeUrl = normalizedUrl.ok ? normalizedUrl.url : "https://example.com/robots.txt";

  const withoutBom = rawText.startsWith("\uFEFF") ? rawText.slice(1) : rawText;
  const lines = withoutBom.split(/\r\n|\n|\r/);
  const warnings: string[] = [];
  const groups: Array<{ userAgents: string[]; rules: RobotsRule[] }> = [];
  const disallowedSet = new Set<string>();
  const sitemapSet = new Set<string>();

  let currentGroup: { userAgents: string[]; rules: RobotsRule[] } | null = null;
  let sawRuleInCurrentGroup = false;
  let sawAnyDirective = false;
  let sawMalformed = false;

  const limit = Math.min(lines.length, MAX_LINES);
  if (lines.length > MAX_LINES) {
    warnings.push(`robots.txt truncated at ${MAX_LINES} lines.`);
    sawMalformed = true;
  }

  for (let i = 0; i < limit; i += 1) {
    const line = lines[i] ?? "";
    const commentIdx = line.indexOf("#");
    const stripped = (commentIdx === -1 ? line : line.slice(0, commentIdx)).trim();
    if (stripped.length === 0) {
      continue;
    }

    const colonIdx = stripped.indexOf(":");
    if (colonIdx === -1) {
      sawMalformed = true;
      if (warnings.length < 50) {
        warnings.push(`Line ${i + 1}: missing colon separator.`);
      }
      continue;
    }

    const directive = stripped.slice(0, colonIdx).trim().toLowerCase();
    const value = stripped.slice(colonIdx + 1).trim();

    if (directive === "user-agent") {
      if (value.length === 0) {
        sawMalformed = true;
        if (warnings.length < 50) {
          warnings.push(`Line ${i + 1}: empty User-agent value.`);
        }
        continue;
      }
      sawAnyDirective = true;
      if (currentGroup === null || sawRuleInCurrentGroup) {
        currentGroup = { userAgents: [], rules: [] };
        groups.push(currentGroup);
        sawRuleInCurrentGroup = false;
      }
      currentGroup.userAgents.push(value.toLowerCase());
      continue;
    }

    if (directive === "allow" || directive === "disallow") {
      sawAnyDirective = true;
      if (currentGroup === null) {
        sawMalformed = true;
        if (warnings.length < 50) {
          warnings.push(`Line ${i + 1}: ${directive} before any User-agent directive.`);
        }
        continue;
      }
      sawRuleInCurrentGroup = true;
      if (value.length === 0) {
        // Empty Disallow/Allow means no path rule is added (RFC 9309).
        continue;
      }
      if (value.length > MAX_PATH_LENGTH || (!value.startsWith("/") && !value.startsWith("*"))) {
        sawMalformed = true;
        if (warnings.length < 50) {
          warnings.push(`Line ${i + 1}: invalid ${directive} path pattern.`);
        }
        continue;
      }
      currentGroup.rules.push({ directive, path: value });
      if (directive === "disallow" && disallowedSet.size < MAX_DISALLOWED_PATHS) {
        disallowedSet.add(value);
      }
      continue;
    }

    if (directive === "sitemap") {
      sawAnyDirective = true;
      const normSitemap = normalizeAuditUrl(value);
      if (!normSitemap.ok) {
        sawMalformed = true;
        if (warnings.length < 50) {
          warnings.push(`Line ${i + 1}: invalid Sitemap URL (${normSitemap.reason}).`);
        }
        continue;
      }
      const hostCheck = checkHostnameAllowed(normSitemap.hostname);
      if (!hostCheck.ok) {
        sawMalformed = true;
        if (warnings.length < 50) {
          warnings.push(`Line ${i + 1}: blocked Sitemap host (${hostCheck.reason}).`);
        }
        continue;
      }
      if (sitemapSet.size < MAX_SITEMAP_URLS) {
        sitemapSet.add(normSitemap.url);
      }
      continue;
    }

    // Unknown directives are non-fatal per RFC 9309 (ignore silently or record warning).
    sawAnyDirective = true;
    if (warnings.length < 50) {
      warnings.push(`Line ${i + 1}: ignored unknown directive "${directive.slice(0, 64)}".`);
    }
  }

  let parseStatus: RobotsParseStatus;
  if (!sawAnyDirective && !sawMalformed) {
    parseStatus = "empty";
  } else if (sawMalformed) {
    parseStatus = "malformed";
  } else {
    parseStatus = "parsed";
  }

  const observation = RobotsObservationSchema.parse({
    url: safeUrl,
    fetched: true,
    statusCode,
    parseStatus,
    disallowedPaths: [...disallowedSet],
    sitemapUrls: [...sitemapSet],
    note: ROBOTS_NON_SECURITY_NOTE,
  });

  return {
    observation,
    groups,
    warnings,
  };
}

function selectMatchingGroups(
  groups: readonly RobotsGroup[],
  userAgent: string,
): readonly RobotsGroup[] {
  const token = (userAgent.split("/")[0] ?? userAgent).trim().toLowerCase();
  let bestLength = 0;
  let specificMatches: RobotsGroup[] = [];

  for (const group of groups) {
    for (const ua of group.userAgents) {
      if (ua === "*") {
        continue;
      }
      if (token.startsWith(ua) || ua === token) {
        if (ua.length > bestLength) {
          bestLength = ua.length;
          specificMatches = [group];
        } else if (ua.length === bestLength) {
          specificMatches.push(group);
        }
      }
    }
  }

  if (specificMatches.length > 0) {
    return specificMatches;
  }

  return groups.filter((group) => group.userAgents.includes("*"));
}

/**
 * Evaluates whether `pathname` is allowed by parsed robots.txt directives for `userAgent`.
 * Uses longest-match precedence; ties favor `allow` (RFC 9309 §2.2.2).
 * Note: This reflects crawler preference only, never access control.
 */
export function isPathAllowedByRobots(
  parsed: ParsedRobotsTxt,
  pathname: string,
  userAgent = "*",
): boolean {
  const matchingGroups = selectMatchingGroups(parsed.groups, userAgent);
  if (matchingGroups.length === 0) {
    return true;
  }

  let bestLength = -1;
  let bestDirective: "allow" | "disallow" | null = null;

  for (const group of matchingGroups) {
    for (const rule of group.rules) {
      if (!matchRobotsPattern(rule.path, pathname)) {
        continue;
      }
      const ruleLength = rule.path.length;
      if (ruleLength > bestLength) {
        bestLength = ruleLength;
        bestDirective = rule.directive;
      } else if (ruleLength === bestLength && rule.directive === "allow") {
        bestDirective = "allow";
      }
    }
  }

  return bestDirective !== "disallow";
}

/**
 * Fetches and parses `<origin>/robots.txt` using the SSRF-hardened fetcher (`T012`).
 * Non-2xx responses and fetch errors are returned cleanly as `RobotsObservation`.
 */
export async function fetchRobotsObservation(
  originUrl: string,
  fetcher: (url: string) => Promise<FetchResult> = (url) => fetchUrl(url),
): Promise<ParsedRobotsTxt> {
  const normalized = normalizeAuditUrl(originUrl);
  if (!normalized.ok) {
    return {
      observation: RobotsObservationSchema.parse({
        url: "https://example.com/robots.txt",
        fetched: false,
        statusCode: null,
        parseStatus: "error",
        disallowedPaths: [],
        sitemapUrls: [],
        note: ROBOTS_NON_SECURITY_NOTE,
      }),
      groups: [],
      warnings: [`Invalid origin URL: ${normalized.detail}`],
    };
  }

  const robotsUrl = `${normalized.origin}/robots.txt`;
  const result = await fetcher(robotsUrl);

  if (!result.ok) {
    return {
      observation: RobotsObservationSchema.parse({
        url: robotsUrl,
        fetched: false,
        statusCode: result.statusCode ?? null,
        parseStatus: "error",
        disallowedPaths: [],
        sitemapUrls: [],
        note: ROBOTS_NON_SECURITY_NOTE,
      }),
      groups: [],
      warnings: [`Failed to fetch robots.txt: ${result.detail}`],
    };
  }

  if (result.statusCode < 200 || result.statusCode >= 300) {
    return {
      observation: RobotsObservationSchema.parse({
        url: robotsUrl,
        fetched: true,
        statusCode: result.statusCode,
        parseStatus: "not_fetched",
        disallowedPaths: [],
        sitemapUrls: [],
        note: ROBOTS_NON_SECURITY_NOTE,
      }),
      groups: [],
      warnings: [`robots.txt returned HTTP ${result.statusCode}.`],
    };
  }

  return parseRobotsTxt(result.finalUrl, result.body.toString("utf8"), result.statusCode);
}
