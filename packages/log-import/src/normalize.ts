import { RefererHostSchema, TELEMETRY_LIMITS } from "@aitrafficgravity/schemas";

export function stripControlChars(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code > 0x1f && code !== 0x7f) {
      out += value[i] ?? "";
    }
  }
  return out;
}

/**
 * Strips scheme/authority (for absolute-form HTTP(S) targets), query string, and fragment
 * from a request target, returning a safe bounded path or null if invalid.
 */
export function normalizeRequestTarget(rawTarget: string): string | null {
  let target = stripControlChars(rawTarget);
  if (target.startsWith("http://") || target.startsWith("https://")) {
    const schemeEnd = target.indexOf("://");
    const pathStart = target.indexOf("/", schemeEnd + 3);
    target = pathStart === -1 ? "/" : target.slice(pathStart);
  }

  const qIdx = target.indexOf("?");
  if (qIdx !== -1) {
    target = target.slice(0, qIdx);
  }
  const hashIdx = target.indexOf("#");
  if (hashIdx !== -1) {
    target = target.slice(0, hashIdx);
  }

  if (target !== "*" && !target.startsWith("/")) {
    return null;
  }
  if (target.includes("\\") || target.length > TELEMETRY_LIMITS.maxNormalizedPathLength) {
    return null;
  }
  return target;
}

export function minimizeRefererHost(rawReferer: string): string | null {
  const trimmed = stripControlChars(rawReferer).trim();
  if (trimmed.length === 0 || trimmed === "-") {
    return null;
  }
  const schemeEnd = trimmed.indexOf("://");
  if (schemeEnd === -1) {
    return null;
  }
  const scheme = trimmed.slice(0, schemeEnd).toLowerCase();
  if (scheme !== "http" && scheme !== "https") {
    return null;
  }
  const afterScheme = trimmed.slice(schemeEnd + 3);
  let end = afterScheme.length;
  for (let i = 0; i < afterScheme.length; i += 1) {
    const ch = afterScheme[i];
    if (ch === "/" || ch === "?" || ch === "#" || ch === "\\") {
      end = i;
      break;
    }
  }
  let authority = afterScheme.slice(0, end);
  const atIdx = authority.lastIndexOf("@");
  if (atIdx !== -1) {
    authority = authority.slice(atIdx + 1);
  }
  const colonIdx = authority.indexOf(":");
  if (colonIdx !== -1) {
    authority = authority.slice(0, colonIdx);
  }
  const candidate = authority.toLowerCase();
  const parsed = RefererHostSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export function normalizeUserAgent(rawUa: string): string | null {
  const cleaned = stripControlChars(rawUa).trim();
  if (cleaned.length === 0 || cleaned === "-") {
    return null;
  }
  return cleaned.slice(0, TELEMETRY_LIMITS.maxUserAgentClaimLength);
}
