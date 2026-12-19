import {
  SitemapObservationSchema,
  type SitemapObservation,
  type SitemapParseStatus,
} from "@aitrafficgravity/schemas";
import { checkHostnameAllowed } from "./ip-guard.js";
import { isSameOrigin, normalizeAuditUrl } from "./url.js";

const MAX_LOC_ENTRIES = 10_000;
const MAX_ERRORS = 50;

export interface ParsedSitemapXml {
  readonly observation: SitemapObservation;
  readonly kind: "urlset" | "sitemapindex" | "unknown";
  readonly urls: readonly string[];
  readonly sameOriginUrls: readonly string[];
  readonly outOfOriginUrls: readonly string[];
}

function decodePredefinedXmlEntities(value: string): string {
  // Single-pass decode of only the 5 standard XML predefined entities.
  // Never expands custom DTD entities (immune to XXE / billion-laughs).
  return value.replace(/&(amp|lt|gt|quot|apos);/g, (_match, entity: string) => {
    switch (entity) {
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
      default:
        return "";
    }
  });
}

function stripXmlComments(raw: string): { text: string; truncatedComment: boolean } {
  let out = "";
  let pos = 0;
  let truncatedComment = false;

  while (pos < raw.length) {
    const start = raw.indexOf("<!--", pos);
    if (start === -1) {
      out += raw.slice(pos);
      break;
    }
    out += raw.slice(pos, start);
    const end = raw.indexOf("-->", start + 4);
    if (end === -1) {
      truncatedComment = true;
      break;
    }
    pos = end + 3;
  }

  return { text: out, truncatedComment };
}

function extractLocValues(xml: string): {
  values: string[];
  unclosedTag: boolean;
  capped: boolean;
} {
  const values: string[] = [];
  let pos = 0;
  let unclosedTag = false;
  let capped = false;

  while (pos < xml.length) {
    const openIdx = xml.indexOf("<", pos);
    if (openIdx === -1) {
      break;
    }
    const closeBracket = xml.indexOf(">", openIdx + 1);
    if (closeBracket === -1) {
      unclosedTag = true;
      break;
    }

    const tagContent = xml.slice(openIdx + 1, closeBracket).trim();
    const isClosingOrMeta =
      tagContent.startsWith("/") || tagContent.startsWith("?") || tagContent.startsWith("!");
    if (isClosingOrMeta) {
      pos = closeBracket + 1;
      continue;
    }

    const rawTagName = tagContent.split(/[\s/]/)[0] ?? "";
    const localName = rawTagName.includes(":")
      ? (rawTagName.slice(rawTagName.indexOf(":") + 1) ?? "")
      : rawTagName;

    if (localName === "loc" && !tagContent.endsWith("/")) {
      const endTagToken = `</${rawTagName}>`;
      const endIdx = xml.indexOf(endTagToken, closeBracket + 1);
      if (endIdx === -1) {
        unclosedTag = true;
        break;
      }
      if (values.length >= MAX_LOC_ENTRIES) {
        capped = true;
        break;
      }
      const rawValue = xml.slice(closeBracket + 1, endIdx).trim();
      values.push(decodePredefinedXmlEntities(rawValue));
      pos = endIdx + endTagToken.length;
      continue;
    }

    pos = closeBracket + 1;
  }

  return { values, unclosedTag, capped };
}

/**
 * Parses an XML sitemap (`<urlset>` or `<sitemapindex>`) using a deterministic,
 * ReDoS-safe, XXE-safe bounded scanner. DTD/entity declarations are ignored and
 * never fetched or expanded.
 */
export function parseSitemapXml(
  rawUrl: string,
  rawXml: string,
  statusCode: number | null = 200,
): ParsedSitemapXml {
  const normalizedSource = normalizeAuditUrl(rawUrl);
  const safeUrl = normalizedSource.ok ? normalizedSource.url : "https://example.com/sitemap.xml";
  const errors: string[] = [];

  const pushError = (message: string): void => {
    if (errors.length < MAX_ERRORS) {
      errors.push(message.slice(0, 512));
    }
  };

  const withoutBom = rawXml.startsWith("\uFEFF") ? rawXml.slice(1) : rawXml;
  const { text, truncatedComment } = stripXmlComments(withoutBom);
  if (truncatedComment) {
    pushError("Unterminated XML comment.");
  }

  if (text.includes("<!DOCTYPE") || text.includes("<!ENTITY")) {
    pushError("DTD/ENTITY declarations are ignored and never expanded.");
  }

  const hasUrlset = /<(?:[a-zA-Z0-9_-]+:)?urlset(?:\s|>)/.test(text);
  const hasSitemapIndex = /<(?:[a-zA-Z0-9_-]+:)?sitemapindex(?:\s|>)/.test(text);

  let kind: "urlset" | "sitemapindex" | "unknown" = "unknown";
  if (hasUrlset) {
    kind = "urlset";
  } else if (hasSitemapIndex) {
    kind = "sitemapindex";
  } else {
    pushError("Missing <urlset> or <sitemapindex> root element.");
  }

  const { values, unclosedTag, capped } = extractLocValues(text);
  if (unclosedTag) {
    pushError("Malformed or truncated XML tag encountered.");
  }
  if (capped) {
    pushError(`Sitemap processing capped at ${MAX_LOC_ENTRIES} <loc> entries.`);
  }

  const urls: string[] = [];
  const sameOriginUrls: string[] = [];
  const outOfOriginUrls: string[] = [];
  const seen = new Set<string>();

  for (const candidate of values) {
    const normalized = normalizeAuditUrl(candidate);
    if (!normalized.ok) {
      pushError(`Skipped invalid <loc> URL (${normalized.reason}).`);
      continue;
    }
    const hostCheck = checkHostnameAllowed(normalized.hostname);
    if (!hostCheck.ok) {
      pushError(`Skipped blocked <loc> host (${hostCheck.reason}).`);
      continue;
    }
    if (seen.has(normalized.url)) {
      continue;
    }
    seen.add(normalized.url);
    urls.push(normalized.url);
    if (isSameOrigin(safeUrl, normalized.url)) {
      sameOriginUrls.push(normalized.url);
    } else {
      outOfOriginUrls.push(normalized.url);
    }
  }

  const parseStatus: SitemapParseStatus =
    kind === "unknown" || truncatedComment || unclosedTag ? "malformed" : "parsed";

  const observation = SitemapObservationSchema.parse({
    url: safeUrl,
    fetched: true,
    statusCode,
    parseStatus,
    urlCount: urls.length,
    errors,
  });

  return {
    observation,
    kind,
    urls,
    sameOriginUrls,
    outOfOriginUrls,
  };
}
