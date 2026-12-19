export type IpBlockReason =
  | "invalid_ip"
  | "zone_id_not_allowed"
  | "this_network"
  | "private_rfc1918"
  | "cgnat_rfc6598"
  | "loopback"
  | "link_local_or_metadata"
  | "ietf_protocol_assignments"
  | "documentation_rfc5737"
  | "documentation_rfc3849"
  | "benchmarking"
  | "multicast"
  | "reserved_or_broadcast"
  | "unspecified"
  | "ipv4_mapped_blocked"
  | "deprecated_ipv4_compatible"
  | "nat64"
  | "discard_only"
  | "unique_local"
  | "six_to_four_transition"
  | "teredo_transition";

export type HostnameBlockReason =
  | "empty_hostname"
  | "invalid_hostname"
  | "blocked_hostname"
  | "malformed_ip_literal"
  | IpBlockReason;

export type IpCheckResult =
  | { readonly ok: true; readonly family: 4 | 6; readonly normalized: string }
  | { readonly ok: false; readonly reason: IpBlockReason; readonly detail: string };

export type HostnameCheckResult =
  | {
      readonly ok: true;
      readonly isIpLiteral: boolean;
      readonly normalized: string;
      readonly family?: 4 | 6;
    }
  | { readonly ok: false; readonly reason: HostnameBlockReason; readonly detail: string };

interface Ipv4Range {
  readonly base: number;
  readonly mask: number;
  readonly reason: IpBlockReason;
  readonly label: string;
}

const IPV4_BLOCKED_RANGES: readonly Ipv4Range[] = [
  { base: 0x00000000, mask: 0xff000000, reason: "this_network", label: "0.0.0.0/8" },
  { base: 0x0a000000, mask: 0xff000000, reason: "private_rfc1918", label: "10.0.0.0/8" },
  { base: 0x64400000, mask: 0xffc00000, reason: "cgnat_rfc6598", label: "100.64.0.0/10" },
  { base: 0x7f000000, mask: 0xff000000, reason: "loopback", label: "127.0.0.0/8" },
  {
    base: 0xa9fe0000,
    mask: 0xffff0000,
    reason: "link_local_or_metadata",
    label: "169.254.0.0/16",
  },
  { base: 0xac100000, mask: 0xfff00000, reason: "private_rfc1918", label: "172.16.0.0/12" },
  {
    base: 0xc0000000,
    mask: 0xffffff00,
    reason: "ietf_protocol_assignments",
    label: "192.0.0.0/24",
  },
  {
    base: 0xc0000200,
    mask: 0xffffff00,
    reason: "documentation_rfc5737",
    label: "192.0.2.0/24",
  },
  { base: 0xc0a80000, mask: 0xffff0000, reason: "private_rfc1918", label: "192.168.0.0/16" },
  { base: 0xc6120000, mask: 0xfffe0000, reason: "benchmarking", label: "198.18.0.0/15" },
  {
    base: 0xc6336400,
    mask: 0xffffff00,
    reason: "documentation_rfc5737",
    label: "198.51.100.0/24",
  },
  {
    base: 0xcb007100,
    mask: 0xffffff00,
    reason: "documentation_rfc5737",
    label: "203.0.113.0/24",
  },
  { base: 0xe0000000, mask: 0xf0000000, reason: "multicast", label: "224.0.0.0/4" },
  { base: 0xf0000000, mask: 0xf0000000, reason: "reserved_or_broadcast", label: "240.0.0.0/4" },
];

const NUMERIC_TOKEN_RE = /^(?:0x[0-9a-f]*|[0-9]+)$/i;

function parseIpv4Part(part: string): number | null {
  if (part.length === 0) {
    return null;
  }
  if (/^0x/i.test(part)) {
    const hexBody = part.slice(2);
    if (hexBody.length === 0 || !/^[0-9a-f]+$/i.test(hexBody)) {
      return null;
    }
    const parsed = Number.parseInt(hexBody, 16);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
  }
  if (part.length > 1 && part.startsWith("0")) {
    if (!/^[0-7]+$/.test(part)) {
      return null;
    }
    const parsed = Number.parseInt(part, 8);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
  }
  if (!/^[0-9]+$/.test(part)) {
    return null;
  }
  const parsed = Number.parseInt(part, 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

/**
 * Parses canonical and obfuscated (`inet_aton` decimal/hex/octal/shorthand) IPv4 literals.
 * Returns:
 * - `{ kind: "ipv4", value }` when valid 32-bit IPv4 literal
 * - `{ kind: "malformed_numeric" }` when the host looks like an invalid/ambiguous numeric IP literal
 * - `{ kind: "not_ipv4" }` for ordinary DNS hostnames
 */
function parseIpv4Literal(
  raw: string,
): { kind: "ipv4"; value: number } | { kind: "malformed_numeric" } | { kind: "not_ipv4" } {
  const parts = raw.split(".");
  if (parts.length === 0 || parts.length > 4) {
    return { kind: "not_ipv4" };
  }

  const allNumericLike = parts.every((part) => part.length > 0 && NUMERIC_TOKEN_RE.test(part));
  const lastPart = parts[parts.length - 1] ?? "";
  const looksLikeNumericTld = lastPart.length > 0 && NUMERIC_TOKEN_RE.test(lastPart);

  if (!allNumericLike) {
    return looksLikeNumericTld ? { kind: "malformed_numeric" } : { kind: "not_ipv4" };
  }

  const nums: number[] = [];
  for (const part of parts) {
    const val = parseIpv4Part(part);
    if (val === null) {
      return { kind: "malformed_numeric" };
    }
    nums.push(val);
  }

  if (nums.length === 1) {
    const a = nums[0] ?? -1;
    if (a < 0 || a > 0xffffffff) {
      return { kind: "malformed_numeric" };
    }
    return { kind: "ipv4", value: a >>> 0 };
  }
  if (nums.length === 2) {
    const a = nums[0] ?? -1;
    const b = nums[1] ?? -1;
    if (a > 0xff || b > 0xffffff) {
      return { kind: "malformed_numeric" };
    }
    return { kind: "ipv4", value: (((a << 24) >>> 0) + b) >>> 0 };
  }
  if (nums.length === 3) {
    const a = nums[0] ?? -1;
    const b = nums[1] ?? -1;
    const c = nums[2] ?? -1;
    if (a > 0xff || b > 0xff || c > 0xffff) {
      return { kind: "malformed_numeric" };
    }
    return { kind: "ipv4", value: (((a << 24) >>> 0) + ((b << 16) >>> 0) + c) >>> 0 };
  }

  const a = nums[0] ?? -1;
  const b = nums[1] ?? -1;
  const c = nums[2] ?? -1;
  const d = nums[3] ?? -1;
  if (a > 0xff || b > 0xff || c > 0xff || d > 0xff) {
    return { kind: "malformed_numeric" };
  }
  return {
    kind: "ipv4",
    value: (((a << 24) >>> 0) + ((b << 16) >>> 0) + ((c << 8) >>> 0) + d) >>> 0,
  };
}

function parseStrictCanonicalIpv4(raw: string): number | null {
  const parts = raw.split(".");
  if (parts.length !== 4) {
    return null;
  }
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^(?:0|[1-9][0-9]{0,2})$/.test(part)) {
      return null;
    }
    const n = Number.parseInt(part, 10);
    if (n > 255) {
      return null;
    }
    nums.push(n);
  }
  const [a = 0, b = 0, c = 0, d = 0] = nums;
  return (((a << 24) >>> 0) + ((b << 16) >>> 0) + ((c << 8) >>> 0) + d) >>> 0;
}

function formatIpv4(value: number): string {
  const a = (value >>> 24) & 0xff;
  const b = (value >>> 16) & 0xff;
  const c = (value >>> 8) & 0xff;
  const d = value & 0xff;
  return `${a}.${b}.${c}.${d}`;
}

function checkIpv4Value(value: number): IpCheckResult {
  const normalized = formatIpv4(value);
  for (const range of IPV4_BLOCKED_RANGES) {
    if ((value & range.mask) >>> 0 === range.base >>> 0) {
      return {
        ok: false,
        reason: range.reason,
        detail: `IPv4 address ${normalized} is in blocked range ${range.label}.`,
      };
    }
  }
  return { ok: true, family: 4, normalized };
}

function parseIpv6GroupList(section: string): number[] | null {
  if (section === "") {
    return [];
  }
  const parts = section.split(":");
  const groups: number[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i] ?? "";
    if (part.includes(".")) {
      // Embedded IPv4 is valid only in the final position.
      if (i !== parts.length - 1) {
        return null;
      }
      const ipv4 = parseStrictCanonicalIpv4(part);
      if (ipv4 === null) {
        return null;
      }
      groups.push((ipv4 >>> 16) & 0xffff, ipv4 & 0xffff);
      continue;
    }
    if (!/^[0-9a-f]{1,4}$/i.test(part)) {
      return null;
    }
    groups.push(Number.parseInt(part, 16));
  }
  return groups;
}

function parseIpv6Hextets(raw: string): number[] | null {
  const doubleColonParts = raw.split("::");
  if (doubleColonParts.length > 2) {
    return null;
  }
  if (doubleColonParts.length === 1) {
    const groups = parseIpv6GroupList(doubleColonParts[0] ?? "");
    return groups !== null && groups.length === 8 ? groups : null;
  }
  const left = parseIpv6GroupList(doubleColonParts[0] ?? "");
  const right = parseIpv6GroupList(doubleColonParts[1] ?? "");
  if (left === null || right === null) {
    return null;
  }
  const missing = 8 - left.length - right.length;
  if (missing < 1) {
    return null;
  }
  return [...left, ...Array<number>(missing).fill(0), ...right];
}

function formatIpv6(hextets: readonly number[]): string {
  return hextets.map((h) => h.toString(16)).join(":");
}

function checkIpv6Hextets(hextets: readonly number[]): IpCheckResult {
  const [h0 = 0, h1 = 0, h2 = 0, h3 = 0, h4 = 0, h5 = 0, h6 = 0, h7 = 0] = hextets;
  const normalized = formatIpv6(hextets);

  // ::/128 (unspecified)
  if (
    h0 === 0 &&
    h1 === 0 &&
    h2 === 0 &&
    h3 === 0 &&
    h4 === 0 &&
    h5 === 0 &&
    h6 === 0 &&
    h7 === 0
  ) {
    return {
      ok: false,
      reason: "unspecified",
      detail: `IPv6 address ${normalized} is unspecified (::/128).`,
    };
  }
  // ::1/128 (loopback)
  if (
    h0 === 0 &&
    h1 === 0 &&
    h2 === 0 &&
    h3 === 0 &&
    h4 === 0 &&
    h5 === 0 &&
    h6 === 0 &&
    h7 === 1
  ) {
    return {
      ok: false,
      reason: "loopback",
      detail: `IPv6 address ${normalized} is loopback (::1/128).`,
    };
  }
  // ::ffff:0:0/96 (IPv4-mapped IPv6 — extract embedded IPv4 and validate)
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff) {
    const embedded = (((h6 << 16) >>> 0) + h7) >>> 0;
    const embeddedCheck = checkIpv4Value(embedded);
    if (!embeddedCheck.ok) {
      return {
        ok: false,
        reason: "ipv4_mapped_blocked",
        detail: `IPv4-mapped IPv6 address ${normalized} embeds blocked IPv4 ${formatIpv4(embedded)} (${embeddedCheck.reason}).`,
      };
    }
    return { ok: true, family: 6, normalized };
  }
  // ::/96 (deprecated IPv4-compatible IPv6)
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) {
    return {
      ok: false,
      reason: "deprecated_ipv4_compatible",
      detail: `IPv6 address ${normalized} is in blocked range ::/96.`,
    };
  }
  // 64:ff9b::/96 (NAT64 well-known prefix)
  if (h0 === 0x0064 && h1 === 0xff9b && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) {
    return {
      ok: false,
      reason: "nat64",
      detail: `IPv6 address ${normalized} is in blocked NAT64 range 64:ff9b::/96.`,
    };
  }
  // 64:ff9b:1::/48 (NAT64 local-use prefix)
  if (h0 === 0x0064 && h1 === 0xff9b && h2 === 0x0001) {
    return {
      ok: false,
      reason: "nat64",
      detail: `IPv6 address ${normalized} is in blocked NAT64 range 64:ff9b:1::/48.`,
    };
  }
  // 100::/64 (discard-only)
  if (h0 === 0x0100 && h1 === 0 && h2 === 0 && h3 === 0) {
    return {
      ok: false,
      reason: "discard_only",
      detail: `IPv6 address ${normalized} is in blocked discard range 100::/64.`,
    };
  }
  // 2001:0000::/32 (Teredo transition)
  if (h0 === 0x2001 && h1 === 0x0000) {
    return {
      ok: false,
      reason: "teredo_transition",
      detail: `IPv6 address ${normalized} is in blocked Teredo range 2001:0000::/32.`,
    };
  }
  // 2001:db8::/32 (documentation RFC 3849)
  if (h0 === 0x2001 && h1 === 0x0db8) {
    return {
      ok: false,
      reason: "documentation_rfc3849",
      detail: `IPv6 address ${normalized} is in blocked documentation range 2001:db8::/32.`,
    };
  }
  // 2002::/16 (6to4 transition)
  if (h0 === 0x2002) {
    return {
      ok: false,
      reason: "six_to_four_transition",
      detail: `IPv6 address ${normalized} is in blocked 6to4 transition range 2002::/16.`,
    };
  }
  // fc00::/7 (Unique Local Address, including AWS metadata fd00:ec2::254)
  if ((h0 & 0xfe00) === 0xfc00) {
    return {
      ok: false,
      reason: "unique_local",
      detail: `IPv6 address ${normalized} is in blocked ULA range fc00::/7.`,
    };
  }
  // fe80::/10 (Link-local)
  if ((h0 & 0xffc0) === 0xfe80) {
    return {
      ok: false,
      reason: "link_local_or_metadata",
      detail: `IPv6 address ${normalized} is in blocked link-local range fe80::/10.`,
    };
  }
  // ff00::/8 (Multicast)
  if ((h0 & 0xff00) === 0xff00) {
    return {
      ok: false,
      reason: "multicast",
      detail: `IPv6 address ${normalized} is in blocked multicast range ff00::/8.`,
    };
  }

  return { ok: true, family: 6, normalized };
}

function stripIpv6Brackets(raw: string): string | null {
  if (raw.startsWith("[") || raw.endsWith("]")) {
    if (raw.startsWith("[") && raw.endsWith("]")) {
      return raw.slice(1, -1);
    }
    return null;
  }
  return raw;
}

/**
 * Fails closed: returns `{ ok: true }` only for unambiguous globally-routable
 * public IPv4 or IPv6 literals.
 */
export function checkPublicIpAddress(rawAddress: string): IpCheckResult {
  const trimmed = rawAddress.trim();
  if (trimmed.length === 0) {
    return { ok: false, reason: "invalid_ip", detail: "IP address must not be empty." };
  }
  const unbracketed = stripIpv6Brackets(trimmed);
  if (unbracketed === null) {
    return { ok: false, reason: "invalid_ip", detail: "Mismatched IPv6 brackets." };
  }
  if (unbracketed.includes("%")) {
    return {
      ok: false,
      reason: "zone_id_not_allowed",
      detail: "IPv6 zone identifiers are not allowed.",
    };
  }
  const withoutTrailingDots = unbracketed.replace(/\.+$/, "");
  if (withoutTrailingDots.length === 0) {
    return { ok: false, reason: "invalid_ip", detail: "IP address must not be empty." };
  }

  if (withoutTrailingDots.includes(":")) {
    const hextets = parseIpv6Hextets(withoutTrailingDots);
    if (hextets === null) {
      return { ok: false, reason: "invalid_ip", detail: "Invalid IPv6 address syntax." };
    }
    return checkIpv6Hextets(hextets);
  }

  const ipv4Result = parseIpv4Literal(withoutTrailingDots);
  if (ipv4Result.kind === "ipv4") {
    return checkIpv4Value(ipv4Result.value);
  }
  return { ok: false, reason: "invalid_ip", detail: "Invalid IPv4 address syntax." };
}

export function isPublicIpAddress(rawAddress: string): boolean {
  return checkPublicIpAddress(rawAddress).ok;
}

function isBlockedLocalHostname(hostname: string): boolean {
  if (hostname === "localhost" || hostname.endsWith(".localhost")) {
    return true;
  }
  if (
    hostname === "metadata" ||
    hostname === "metadata.google.internal" ||
    hostname === "metadata.internal"
  ) {
    return true;
  }
  if (
    hostname.endsWith(".local") ||
    hostname.endsWith(".localdomain") ||
    hostname.endsWith(".internal")
  ) {
    return true;
  }
  return false;
}

/**
 * Checks whether a normalized hostname or IP literal is safe to resolve/connect.
 * Rejects local/internal/metadata hostnames, obfuscated numeric IPs, and non-public IP literals.
 */
export function checkHostnameAllowed(rawHostname: string): HostnameCheckResult {
  if (rawHostname.length === 0) {
    return { ok: false, reason: "empty_hostname", detail: "Hostname must not be empty." };
  }
  if (/[\u3002\uff0e\uff61]/.test(rawHostname)) {
    return {
      ok: false,
      reason: "invalid_hostname",
      detail: "Unicode fullwidth/ideographic dots are not allowed in hostnames.",
    };
  }
  const unbracketed = stripIpv6Brackets(rawHostname.toLowerCase());
  if (unbracketed === null) {
    return { ok: false, reason: "invalid_hostname", detail: "Mismatched IPv6 brackets." };
  }
  const normalized = unbracketed.replace(/\.+$/, "");
  if (normalized.length === 0) {
    return { ok: false, reason: "empty_hostname", detail: "Hostname must not be empty." };
  }
  if (normalized.includes("%")) {
    return {
      ok: false,
      reason: "zone_id_not_allowed",
      detail: "IPv6 zone identifiers are not allowed.",
    };
  }
  if (isBlockedLocalHostname(normalized)) {
    return {
      ok: false,
      reason: "blocked_hostname",
      detail: `Hostname "${normalized}" is blocked as a local or metadata host.`,
    };
  }
  if (normalized.includes(":")) {
    const ipResult = checkPublicIpAddress(normalized);
    if (!ipResult.ok) {
      return ipResult;
    }
    return { ok: true, isIpLiteral: true, normalized: ipResult.normalized, family: 6 };
  }

  const ipv4Result = parseIpv4Literal(normalized);
  if (ipv4Result.kind === "ipv4") {
    const ipResult = checkIpv4Value(ipv4Result.value);
    if (!ipResult.ok) {
      return ipResult;
    }
    return { ok: true, isIpLiteral: true, normalized: ipResult.normalized, family: 4 };
  }
  if (ipv4Result.kind === "malformed_numeric") {
    return {
      ok: false,
      reason: "malformed_ip_literal",
      detail: `Hostname "${normalized}" appears to be a malformed or obfuscated numeric IP literal.`,
    };
  }

  return { ok: true, isIpLiteral: false, normalized };
}
