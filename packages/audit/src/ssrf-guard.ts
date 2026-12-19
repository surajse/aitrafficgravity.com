import {
  checkHostnameAllowed,
  checkPublicIpAddress,
  type HostnameBlockReason,
} from "./ip-guard.js";
import {
  isSameOrigin,
  normalizeAuditUrl,
  resolveRedirectLocation,
  type NormalizeAuditUrlOptions,
  type UrlRejectionReason,
} from "./url.js";

export interface DnsAddress {
  readonly address: string;
  readonly family: 4 | 6;
}

export type DnsResolver = (hostname: string) => Promise<readonly DnsAddress[]>;

export type SsrfRejectionReason =
  | UrlRejectionReason
  | HostnameBlockReason
  | "dns_resolution_failed"
  | "dns_empty_result"
  | "dns_family_mismatch"
  | "dns_contains_blocked_ip"
  | "cross_origin_redirect_blocked"
  | "scheme_downgrade_blocked";

export interface ValidatedTarget {
  readonly ok: true;
  readonly url: string;
  readonly origin: string;
  readonly protocol: "http:" | "https:";
  readonly hostname: string;
  readonly port: number;
  readonly validatedAddresses: readonly DnsAddress[];
}

export interface SsrfRejection {
  readonly ok: false;
  readonly reason: SsrfRejectionReason;
  readonly detail: string;
}

export type SsrfValidationResult = ValidatedTarget | SsrfRejection;

export interface ValidateRedirectOptions extends NormalizeAuditUrlOptions {
  /** Block redirects to a different origin. Defaults to `true`. */
  readonly sameOriginOnly?: boolean;
  /** Allow HTTPS -> HTTP redirects. Defaults to `false`. */
  readonly allowHttpsToHttpDowngrade?: boolean;
}

/**
 * Validates a target URL against SSRF policy using an injectable DNS resolver.
 *
 * SECURITY WARNING (TOCTOU / DNS rebinding):
 * Calling `validateTargetUrl` alone does NOT eliminate DNS-rebinding attacks if a
 * subsequent HTTP client re-resolves DNS independently. The HTTP fetcher (`T012`)
 * MUST bind its socket connection strictly to one of `validatedAddresses` while
 * preserving the original `Host` header and TLS SNI `servername`.
 */
export async function validateTargetUrl(
  rawUrl: string,
  resolver: DnsResolver,
  options: NormalizeAuditUrlOptions = {},
): Promise<SsrfValidationResult> {
  const normalized = normalizeAuditUrl(rawUrl, options);
  if (!normalized.ok) {
    return normalized;
  }

  const hostCheck = checkHostnameAllowed(normalized.hostname);
  if (!hostCheck.ok) {
    return hostCheck;
  }

  if (hostCheck.isIpLiteral && hostCheck.family !== undefined) {
    return {
      ok: true,
      url: normalized.url,
      origin: normalized.origin,
      protocol: normalized.protocol,
      hostname: normalized.hostname,
      port: normalized.port,
      validatedAddresses: [{ address: hostCheck.normalized, family: hostCheck.family }],
    };
  }

  let resolved: readonly DnsAddress[];
  try {
    resolved = await resolver(hostCheck.normalized);
  } catch (err) {
    const message = err instanceof Error ? err.message : "DNS resolution error.";
    return {
      ok: false,
      reason: "dns_resolution_failed",
      detail: `DNS lookup failed for "${hostCheck.normalized}": ${message}`,
    };
  }

  if (resolved.length === 0) {
    return {
      ok: false,
      reason: "dns_empty_result",
      detail: `DNS lookup returned no addresses for "${hostCheck.normalized}".`,
    };
  }

  const validatedAddresses: DnsAddress[] = [];
  for (const record of resolved) {
    const ipCheck = checkPublicIpAddress(record.address);
    if (!ipCheck.ok) {
      return {
        ok: false,
        reason: "dns_contains_blocked_ip",
        detail: `DNS answer for "${hostCheck.normalized}" includes blocked address: ${ipCheck.detail}`,
      };
    }
    if (ipCheck.family !== record.family) {
      return {
        ok: false,
        reason: "dns_family_mismatch",
        detail: `DNS answer family (${record.family}) does not match parsed address family (${ipCheck.family}).`,
      };
    }
    validatedAddresses.push({ address: ipCheck.normalized, family: ipCheck.family });
  }

  return {
    ok: true,
    url: normalized.url,
    origin: normalized.origin,
    protocol: normalized.protocol,
    hostname: normalized.hostname,
    port: normalized.port,
    validatedAddresses,
  };
}

/**
 * Resolves a redirect `Location` header relative to `currentUrl`, enforces
 * same-origin and scheme-downgrade policies, and re-runs full SSRF validation
 * on the redirect target.
 */
export async function validateRedirectUrl(
  currentUrl: string,
  locationHeader: string,
  resolver: DnsResolver,
  options: ValidateRedirectOptions = {},
): Promise<SsrfValidationResult> {
  const current = normalizeAuditUrl(currentUrl, { stripQuery: false });
  if (!current.ok) {
    return current;
  }

  const resolved = resolveRedirectLocation(current.url, locationHeader, {
    stripQuery: options.stripQuery ?? true,
  });
  if (!resolved.ok) {
    return resolved;
  }

  const allowDowngrade = options.allowHttpsToHttpDowngrade ?? false;
  if (!allowDowngrade && current.protocol === "https:" && resolved.protocol === "http:") {
    return {
      ok: false,
      reason: "scheme_downgrade_blocked",
      detail: "Redirect from https: to http: is blocked by default.",
    };
  }

  const sameOriginOnly = options.sameOriginOnly ?? true;
  if (sameOriginOnly && !isSameOrigin(current.url, resolved.url)) {
    return {
      ok: false,
      reason: "cross_origin_redirect_blocked",
      detail: `Cross-origin redirect from ${current.origin} to ${resolved.origin} is blocked.`,
    };
  }

  return validateTargetUrl(resolved.url, resolver, {
    stripQuery: options.stripQuery ?? true,
  });
}
