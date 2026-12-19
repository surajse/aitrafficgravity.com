import { Parser } from "htmlparser2";
import {
  AUDIT_CONFIG_LIMITS,
  PageObservationSchema,
  type HeadingCounts,
  type PageObservation,
  type StructuredDataStatus,
} from "@aitrafficgravity/schemas";
import { checkHostnameAllowed } from "./ip-guard.js";
import { isSameOrigin, normalizeAuditUrl, resolveRedirectLocation } from "./url.js";

const DEFAULT_MAX_LINKS = 500;
const DEFAULT_MAX_HEADINGS = 200;
const DEFAULT_MAX_HEADING_LENGTH = 256;
const DEFAULT_MAX_JSON_LD_BLOCKS = 20;
const DEFAULT_MAX_JSON_LD_BYTES = 65_536;
const DEFAULT_MAX_IGNORED_SAMPLES = 25;
const DEFAULT_MAX_ERRORS = 50;

export interface ExtractedHeading {
  readonly level: 1 | 2 | 3 | 4 | 5 | 6;
  readonly text: string;
}

export interface JsonLdSummary {
  readonly totalBlocks: number;
  readonly validBlocks: number;
  readonly invalidBlocks: number;
  readonly types: readonly string[];
}

export interface IgnoredLinksSummary {
  readonly missingHref: number;
  readonly blockedOrUnsupported: number;
  readonly samples: readonly string[];
}

export interface HtmlExtractOptions {
  readonly statusCode?: number | null;
  readonly contentType?: string | null;
  readonly bytesReceived?: number;
  readonly stripQuery?: boolean;
  readonly maxLinks?: number;
  readonly maxHeadings?: number;
  readonly maxHeadingLength?: number;
  readonly maxJsonLdBlocks?: number;
  readonly maxJsonLdBytes?: number;
}

export interface ExtractedHtmlPage {
  readonly observation: PageObservation;
  readonly lang: string | null;
  readonly headings: readonly ExtractedHeading[];
  readonly internalLinks: readonly string[];
  readonly externalLinks: readonly string[];
  readonly ignoredLinks: IgnoredLinksSummary;
  readonly jsonLd: JsonLdSummary;
}

function sanitizeText(raw: string, maxLength: number): string {
  let cleaned = "";
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      cleaned += " ";
    } else {
      cleaned += raw[i] ?? "";
    }
  }
  const collapsed = cleaned.replace(/\s+/g, " ").trim();
  return collapsed.length > maxLength ? collapsed.slice(0, maxLength) : collapsed;
}

function parseHeadingLevel(tagName: string): 1 | 2 | 3 | 4 | 5 | 6 | null {
  switch (tagName) {
    case "h1":
      return 1;
    case "h2":
      return 2;
    case "h3":
      return 3;
    case "h4":
      return 4;
    case "h5":
      return 5;
    case "h6":
      return 6;
    default:
      return null;
  }
}

function collectJsonLdTypes(node: unknown, target: Set<string>): void {
  if (Array.isArray(node)) {
    for (const item of node) {
      collectJsonLdTypes(item, target);
    }
    return;
  }
  if (node === null || typeof node !== "object") {
    return;
  }
  const record = node as Record<string, unknown>;
  const rawType = record["@type"];
  if (typeof rawType === "string") {
    const clean = sanitizeText(rawType, 128);
    if (clean.length > 0 && target.size < 50) {
      target.add(clean);
    }
  } else if (Array.isArray(rawType)) {
    for (const entry of rawType) {
      if (typeof entry === "string") {
        const clean = sanitizeText(entry, 128);
        if (clean.length > 0 && target.size < 50) {
          target.add(clean);
        }
      }
    }
  }
  if ("@graph" in record) {
    collectJsonLdTypes(record["@graph"], target);
  }
}

function isJsonLdScriptType(typeAttr: string | undefined): boolean {
  if (typeAttr === undefined) {
    return false;
  }
  const mime = (typeAttr.split(";")[0] ?? "").trim().toLowerCase();
  return mime === "application/ld+json";
}

/**
 * Extracts bounded, deterministic metadata, heading structure, normalized links,
 * and JSON-LD parseability from untrusted HTML using streaming `htmlparser2`.
 *
 * Security notes:
 * - Never executes scripts, never fetches external resources, never mirrors full page bodies.
 * - Treats all HTML text, attributes, comments, and hidden elements strictly as passive data.
 * - Filters out non-HTTP(S) and SSRF-blocked link targets (`javascript:`, `mailto:`, private IPs).
 */
export function extractHtmlMetadata(
  pageUrl: string,
  html: string,
  options: HtmlExtractOptions = {},
): ExtractedHtmlPage {
  const normalizedPage = normalizeAuditUrl(pageUrl, { stripQuery: options.stripQuery ?? true });
  const safePageUrl = normalizedPage.ok ? normalizedPage.url : "https://example.com/";

  const maxLinks = options.maxLinks ?? DEFAULT_MAX_LINKS;
  const maxHeadings = options.maxHeadings ?? DEFAULT_MAX_HEADINGS;
  const maxHeadingLength = options.maxHeadingLength ?? DEFAULT_MAX_HEADING_LENGTH;
  const maxJsonLdBlocks = options.maxJsonLdBlocks ?? DEFAULT_MAX_JSON_LD_BLOCKS;
  const maxJsonLdBytes = options.maxJsonLdBytes ?? DEFAULT_MAX_JSON_LD_BYTES;
  const stripQuery = options.stripQuery ?? true;

  const errors: string[] = [];
  const pushError = (message: string): void => {
    if (errors.length < DEFAULT_MAX_ERRORS) {
      errors.push(sanitizeText(message, 512));
    }
  };

  let lang: string | null = null;
  let title: string | null = null;
  let metaDescription: string | null = null;
  let canonicalUrl: string | null = null;

  const headingCounts: Record<"h1" | "h2" | "h3" | "h4" | "h5" | "h6", number> = {
    h1: 0,
    h2: 0,
    h3: 0,
    h4: 0,
    h5: 0,
    h6: 0,
  };
  const headings: ExtractedHeading[] = [];

  const internalLinkSet = new Set<string>();
  const externalLinkSet = new Set<string>();
  let missingHref = 0;
  let blockedOrUnsupported = 0;
  const ignoredSamples: string[] = [];
  const recordIgnoredSample = (raw: string): void => {
    if (ignoredSamples.length < DEFAULT_MAX_IGNORED_SAMPLES) {
      ignoredSamples.push(sanitizeText(raw, 256));
    }
  };

  let inTitle = false;
  let titleBuffer = "";

  let activeHeadingLevel: 1 | 2 | 3 | 4 | 5 | 6 | null = null;
  let headingBuffer = "";

  let inJsonLd = false;
  let jsonLdBuffer = "";
  let jsonLdOversized = false;
  let totalJsonLdBlocks = 0;
  let validJsonLdBlocks = 0;
  let invalidJsonLdBlocks = 0;
  const jsonLdTypes = new Set<string>();

  const flushTitle = (): void => {
    if (!inTitle) {
      return;
    }
    inTitle = false;
    if (title === null) {
      const clean = sanitizeText(titleBuffer, 512);
      if (clean.length > 0) {
        title = clean;
      }
    }
    titleBuffer = "";
  };

  const flushHeading = (): void => {
    if (activeHeadingLevel === null) {
      return;
    }
    if (headings.length < maxHeadings) {
      headings.push({
        level: activeHeadingLevel,
        text: sanitizeText(headingBuffer, maxHeadingLength),
      });
    }
    activeHeadingLevel = null;
    headingBuffer = "";
  };

  const flushJsonLd = (): void => {
    if (!inJsonLd) {
      return;
    }
    inJsonLd = false;
    if (jsonLdOversized) {
      invalidJsonLdBlocks += 1;
      pushError(`JSON-LD block exceeded maxJsonLdBytes (${maxJsonLdBytes}).`);
      jsonLdBuffer = "";
      jsonLdOversized = false;
      return;
    }
    const trimmed = jsonLdBuffer.trim();
    jsonLdBuffer = "";
    if (trimmed.length === 0) {
      invalidJsonLdBlocks += 1;
      pushError("Empty JSON-LD script block.");
      return;
    }
    try {
      const parsed: unknown = JSON.parse(trimmed);
      validJsonLdBlocks += 1;
      collectJsonLdTypes(parsed, jsonLdTypes);
    } catch {
      invalidJsonLdBlocks += 1;
      pushError("Malformed JSON-LD script block could not be parsed.");
    }
  };

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        if (name === "html" && lang === null) {
          const rawLang = attribs["lang"];
          if (typeof rawLang === "string") {
            const cleanLang = sanitizeText(rawLang, 32);
            if (cleanLang.length > 0) {
              lang = cleanLang;
            }
          }
          return;
        }

        if (name === "title") {
          inTitle = true;
          titleBuffer = "";
          return;
        }

        if (name === "meta" && metaDescription === null) {
          const metaName = (attribs["name"] ?? "").trim().toLowerCase();
          if (metaName === "description") {
            const content = attribs["content"];
            if (typeof content === "string") {
              const clean = sanitizeText(content, 1024);
              if (clean.length > 0) {
                metaDescription = clean;
              }
            }
          }
          return;
        }

        if (name === "link" && canonicalUrl === null) {
          const relTokens = (attribs["rel"] ?? "")
            .toLowerCase()
            .split(/\s+/)
            .filter((t) => t.length > 0);
          if (relTokens.includes("canonical")) {
            const href = attribs["href"];
            if (typeof href === "string" && href.trim().length > 0) {
              const resolved = resolveRedirectLocation(safePageUrl, href.trim(), { stripQuery });
              if (resolved.ok && checkHostnameAllowed(resolved.hostname).ok) {
                canonicalUrl = resolved.url;
              } else {
                pushError("Ignored invalid or blocked canonical link URL.");
              }
            }
          }
          return;
        }

        const headingLevel = parseHeadingLevel(name);
        if (headingLevel !== null) {
          flushHeading();
          const key = `h${headingLevel}` as const;
          headingCounts[key] += 1;
          activeHeadingLevel = headingLevel;
          headingBuffer = "";
          return;
        }

        if (name === "script" && isJsonLdScriptType(attribs["type"])) {
          if (typeof attribs["src"] === "string" && attribs["src"].trim().length > 0) {
            return;
          }
          if (totalJsonLdBlocks >= maxJsonLdBlocks) {
            pushError(`JSON-LD block count capped at ${maxJsonLdBlocks}.`);
            return;
          }
          totalJsonLdBlocks += 1;
          inJsonLd = true;
          jsonLdBuffer = "";
          jsonLdOversized = false;
          return;
        }

        if (name === "a") {
          const rawHref = attribs["href"];
          if (typeof rawHref !== "string" || rawHref.trim().length === 0) {
            missingHref += 1;
            return;
          }
          const trimmedHref = rawHref.trim();
          const resolved = resolveRedirectLocation(safePageUrl, trimmedHref, { stripQuery });
          if (!resolved.ok) {
            blockedOrUnsupported += 1;
            recordIgnoredSample(trimmedHref);
            return;
          }
          if (!checkHostnameAllowed(resolved.hostname).ok) {
            blockedOrUnsupported += 1;
            recordIgnoredSample(trimmedHref);
            return;
          }
          if (isSameOrigin(safePageUrl, resolved.url)) {
            if (internalLinkSet.size < maxLinks) {
              internalLinkSet.add(resolved.url);
            }
          } else if (externalLinkSet.size < maxLinks) {
            externalLinkSet.add(resolved.url);
          }
        }
      },

      ontext(text) {
        if (inTitle && titleBuffer.length < 2_048) {
          titleBuffer += text;
        }
        if (activeHeadingLevel !== null && headingBuffer.length < maxHeadingLength * 4) {
          headingBuffer += text;
        }
        if (inJsonLd && !jsonLdOversized) {
          if (jsonLdBuffer.length + text.length > maxJsonLdBytes) {
            jsonLdOversized = true;
          } else {
            jsonLdBuffer += text;
          }
        }
      },

      onclosetag(name) {
        if (name === "title") {
          flushTitle();
          return;
        }
        if (name === "script") {
          flushJsonLd();
          return;
        }
        const level = parseHeadingLevel(name);
        if (level !== null && level === activeHeadingLevel) {
          flushHeading();
        }
      },
    },
    {
      decodeEntities: true,
      lowerCaseTags: true,
      lowerCaseAttributeNames: true,
    },
  );

  parser.write(html);
  parser.end();

  // Finalize unclosed elements in malformed HTML deterministically.
  flushTitle();
  flushHeading();
  flushJsonLd();

  let structuredDataStatus: StructuredDataStatus = "none";
  if (totalJsonLdBlocks > 0) {
    if (validJsonLdBlocks > 0 && invalidJsonLdBlocks === 0) {
      structuredDataStatus = "valid";
    } else if (validJsonLdBlocks === 0 && invalidJsonLdBlocks > 0) {
      structuredDataStatus = "invalid";
    } else if (validJsonLdBlocks > 0 && invalidJsonLdBlocks > 0) {
      structuredDataStatus = "mixed";
    }
  }

  const internalLinks = [...internalLinkSet].sort();
  const externalLinks = [...externalLinkSet].sort();
  const measuredBytes = options.bytesReceived ?? Buffer.byteLength(html, "utf8");
  const clampedBytes = Math.min(measuredBytes, AUDIT_CONFIG_LIMITS.maxBytesPerResponse.max);

  const normalizedHeadingCounts: HeadingCounts = {
    h1: headingCounts.h1,
    h2: headingCounts.h2,
    h3: headingCounts.h3,
    h4: headingCounts.h4,
    h5: headingCounts.h5,
    h6: headingCounts.h6,
  };

  const observation = PageObservationSchema.parse({
    url: safePageUrl,
    statusCode: options.statusCode ?? null,
    contentType: options.contentType ?? "text/html",
    bytesReceived: clampedBytes,
    canonicalUrl,
    title,
    metaDescription,
    headingCounts: normalizedHeadingCounts,
    internalLinkCount: internalLinks.length,
    externalLinkCount: externalLinks.length,
    structuredDataStatus,
    errors,
  });

  return {
    observation,
    lang,
    headings,
    internalLinks,
    externalLinks,
    ignoredLinks: {
      missingHref,
      blockedOrUnsupported,
      samples: ignoredSamples,
    },
    jsonLd: {
      totalBlocks: totalJsonLdBlocks,
      validBlocks: validJsonLdBlocks,
      invalidBlocks: invalidJsonLdBlocks,
      types: [...jsonLdTypes].sort(),
    },
  };
}
