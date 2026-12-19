export const MAX_AUDIT_URL_LENGTH = 2048;

export type UrlRejectionReason =
  | "empty_url"
  | "url_too_long"
  | "control_or_whitespace"
  | "unsupported_scheme"
  | "backslash_in_authority"
  | "credentials_not_allowed"
  | "invalid_url"
  | "missing_hostname";

export interface NormalizeAuditUrlOptions {
  /** Strip query string (`?...`) from normalized URL. Defaults to `true` for privacy minimization. */
  readonly stripQuery?: boolean;
}

export interface NormalizedAuditUrl {
  readonly ok: true;
  readonly url: string;
  readonly origin: string;
  readonly protocol: "http:" | "https:";
  readonly hostname: string;
  readonly port: number;
  readonly pathname: string;
}

export interface UrlRejection {
  readonly ok: false;
  readonly reason: UrlRejectionReason;
  readonly detail: string;
}

export type NormalizeAuditUrlResult = NormalizedAuditUrl | UrlRejection;

function hasControlOrWhitespace(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function extractRawAuthority(rawUrl: string): string | null {
  const schemeSep = rawUrl.indexOf("://");
  if (schemeSep === -1) {
    return null;
  }
  const rest = rawUrl.slice(schemeSep + 3);
  let end = rest.length;
  for (let i = 0; i < rest.length; i += 1) {
    const ch = rest[i];
    if (ch === "/" || ch === "?" || ch === "#") {
      end = i;
      break;
    }
  }
  return rest.slice(0, end);
}

/**
 * Normalizes and validates an HTTP(S) URL for safe crawling.
 *
 * Rules:
 * - Rejects empty strings, lengths > 2048, control characters, and any ASCII whitespace
 *   (prevents WHATWG URL silent tab/newline stripping differentials).
 * - Requires explicit `http://` or `https://` scheme.
 * - Rejects backslashes and credentials (`user:pass@` or bare `@`) in the authority.
 * - Lowercases scheme and hostname; strips trailing dots from hostnames.
 * - Normalizes default ports (80 for HTTP, 443 for HTTPS).
 * - Always strips fragments (`#...`) and strips query strings by default (`stripQuery: true`).
 * - Preserves trailing-slash path semantics (`/` stays `/`, `/docs` stays `/docs`, `/docs/` stays `/docs/`).
 */
export function normalizeAuditUrl(
  rawUrl: string,
  options: NormalizeAuditUrlOptions = {},
): NormalizeAuditUrlResult {
  if (rawUrl.length === 0) {
    return { ok: false, reason: "empty_url", detail: "URL must not be empty." };
  }
  if (rawUrl.length > MAX_AUDIT_URL_LENGTH) {
    return {
      ok: false,
      reason: "url_too_long",
      detail: `URL exceeds maximum length of ${MAX_AUDIT_URL_LENGTH} characters.`,
    };
  }
  if (hasControlOrWhitespace(rawUrl)) {
    return {
      ok: false,
      reason: "control_or_whitespace",
      detail: "URL must not contain control characters or whitespace.",
    };
  }
  if (!/^https?:\/\//i.test(rawUrl)) {
    return {
      ok: false,
      reason: "unsupported_scheme",
      detail: "Only explicit http:// and https:// URLs are allowed.",
    };
  }

  const rawAuthority = extractRawAuthority(rawUrl);
  if (rawAuthority === null || rawAuthority.length === 0) {
    return { ok: false, reason: "missing_hostname", detail: "URL must include a hostname." };
  }
  if (rawAuthority.includes("\\")) {
    return {
      ok: false,
      reason: "backslash_in_authority",
      detail: "URL authority must not contain backslashes.",
    };
  }
  if (rawAuthority.includes("@")) {
    return {
      ok: false,
      reason: "credentials_not_allowed",
      detail: "URL credentials (userinfo) are not allowed.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: "invalid_url", detail: "URL could not be parsed." };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      reason: "unsupported_scheme",
      detail: "Only http: and https: protocols are allowed.",
    };
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return {
      ok: false,
      reason: "credentials_not_allowed",
      detail: "URL credentials (userinfo) are not allowed.",
    };
  }

  const rawHostname = parsed.hostname.toLowerCase();
  const hostname = rawHostname.endsWith(".") ? rawHostname.replace(/\.+$/, "") : rawHostname;
  if (hostname.length === 0) {
    return { ok: false, reason: "missing_hostname", detail: "URL must include a hostname." };
  }

  parsed.hostname = hostname;
  parsed.hash = "";
  const stripQuery = options.stripQuery ?? true;
  if (stripQuery) {
    parsed.search = "";
  }

  const protocol = parsed.protocol;
  const effectivePort =
    parsed.port !== "" ? Number.parseInt(parsed.port, 10) : protocol === "https:" ? 443 : 80;
  if (!Number.isInteger(effectivePort) || effectivePort < 1 || effectivePort > 65535) {
    return { ok: false, reason: "invalid_url", detail: "URL port is invalid." };
  }

  return {
    ok: true,
    url: parsed.toString(),
    origin: parsed.origin,
    protocol,
    hostname,
    port: effectivePort,
    pathname: parsed.pathname,
  };
}

/**
 * Returns `true` only when both URLs normalize cleanly and match on scheme,
 * hostname, and effective port.
 */
export function isSameOrigin(baseUrl: string, candidateUrl: string): boolean {
  const base = normalizeAuditUrl(baseUrl);
  const candidate = normalizeAuditUrl(candidateUrl);
  if (!base.ok || !candidate.ok) {
    return false;
  }
  return (
    base.protocol === candidate.protocol &&
    base.hostname === candidate.hostname &&
    base.port === candidate.port
  );
}

/**
 * Resolves a redirect `Location` header relative to `currentUrl` and validates
 * the resulting URL with `normalizeAuditUrl`.
 */
export function resolveRedirectLocation(
  currentUrl: string,
  locationHeader: string,
  options: NormalizeAuditUrlOptions = {},
): NormalizeAuditUrlResult {
  const base = normalizeAuditUrl(currentUrl, { stripQuery: false });
  if (!base.ok) {
    return base;
  }
  if (locationHeader.length === 0) {
    return { ok: false, reason: "empty_url", detail: "Redirect Location header is empty." };
  }
  if (locationHeader.length > MAX_AUDIT_URL_LENGTH) {
    return {
      ok: false,
      reason: "url_too_long",
      detail: `Redirect Location exceeds maximum length of ${MAX_AUDIT_URL_LENGTH} characters.`,
    };
  }
  if (hasControlOrWhitespace(locationHeader)) {
    return {
      ok: false,
      reason: "control_or_whitespace",
      detail: "Redirect Location must not contain control characters or whitespace.",
    };
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(locationHeader) && !/^https?:\/\//i.test(locationHeader)) {
    return {
      ok: false,
      reason: "unsupported_scheme",
      detail: "Redirect target must use http:// or https://.",
    };
  }
  if (locationHeader.startsWith("\\\\") || locationHeader.includes("\\")) {
    // Reject backslashes before parsing to prevent WHATWG URL backslash-to-slash authority confusion.
    const queryOrHash = locationHeader.search(/[?#]/);
    const beforePath = queryOrHash === -1 ? locationHeader : locationHeader.slice(0, queryOrHash);
    if (beforePath.includes("\\")) {
      return {
        ok: false,
        reason: "backslash_in_authority",
        detail: "Redirect Location must not contain backslashes in scheme or authority.",
      };
    }
  }

  let resolved: URL;
  try {
    resolved = new URL(locationHeader, base.url);
  } catch {
    return { ok: false, reason: "invalid_url", detail: "Redirect Location could not be parsed." };
  }

  return normalizeAuditUrl(resolved.toString(), options);
}
