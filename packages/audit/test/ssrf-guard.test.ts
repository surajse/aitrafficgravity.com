import { describe, expect, it, vi } from "vitest";
import {
  checkHostnameAllowed,
  checkPublicIpAddress,
  isPublicIpAddress,
  isSameOrigin,
  normalizeAuditUrl,
  resolveRedirectLocation,
  validateRedirectUrl,
  validateTargetUrl,
  type DnsResolver,
} from "../src/index.js";

// Synthetic globally-routable test vector (never contacted; DNS resolver is mocked offline).
const PUBLIC_TEST_IPV4 = "93.184.216.34";
const PUBLIC_TEST_IPV6 = "2606:2800:220:1:248:1893:25c8:1946";

describe("normalizeAuditUrl", () => {
  it("normalizes scheme, hostname, default ports, fragments, and strips query by default", () => {
    const res = normalizeAuditUrl("HTTPS://Example.COM:443/docs/intro?token=secret#top");
    expect(res).toEqual({
      ok: true,
      url: "https://example.com/docs/intro",
      origin: "https://example.com",
      protocol: "https:",
      hostname: "example.com",
      port: 443,
      pathname: "/docs/intro",
    });

    const httpRes = normalizeAuditUrl("http://EXAMPLE.COM:80/docs/");
    expect(httpRes.ok).toBe(true);
    if (httpRes.ok) {
      expect(httpRes.url).toBe("http://example.com/docs/");
      expect(httpRes.port).toBe(80);
    }

    const withQuery = normalizeAuditUrl("https://example.com/search?q=test#frag", {
      stripQuery: false,
    });
    expect(withQuery.ok).toBe(true);
    if (withQuery.ok) {
      expect(withQuery.url).toBe("https://example.com/search?q=test");
    }
  });

  it("strips trailing dots on hostnames and allows @ in path", () => {
    const trailingDot = normalizeAuditUrl("https://example.com./docs");
    expect(trailingDot.ok).toBe(true);
    if (trailingDot.ok) {
      expect(trailingDot.hostname).toBe("example.com");
      expect(trailingDot.url).toBe("https://example.com/docs");
    }

    const atInPath = normalizeAuditUrl("https://example.com/@author/post");
    expect(atInPath.ok).toBe(true);
  });

  it("rejects dangerous schemes, credentials, backslashes, control chars, and whitespace", () => {
    const rejected: readonly string[] = [
      "",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "data:text/html,<h1>hi</h1>",
      "ftp://example.com/file",
      "gopher://127.0.0.1:6379/",
      "https://user:pass@example.com/",
      "https://@example.com/",
      "https://example.com\\@example.org/",
      "https://example.com/bad\tpath",
      "https://example.com/bad\npath",
      " https://example.com/",
      "https://example.com/ spaced",
      `https://example.com/${"a".repeat(2050)}`,
    ];
    for (const candidate of rejected) {
      expect(normalizeAuditUrl(candidate).ok, `Expected rejection for: ${candidate}`).toBe(false);
    }
  });
});

describe("isSameOrigin", () => {
  it("matches scheme, hostname, and effective port strictly", () => {
    expect(isSameOrigin("https://example.com/a", "https://EXAMPLE.COM:443/b")).toBe(true);
    expect(isSameOrigin("http://example.com:80/a", "http://example.com/b")).toBe(true);
    expect(isSameOrigin("https://example.com/a", "http://example.com/a")).toBe(false);
    expect(isSameOrigin("https://example.com/a", "https://example.com:8443/a")).toBe(false);
    expect(isSameOrigin("https://example.com/a", "https://sub.example.com/a")).toBe(false);
    expect(isSameOrigin("https://example.com/a", "invalid-url")).toBe(false);
  });
});

describe("ip-guard: IPv4 and IPv6 blocking", () => {
  it("blocks all private, loopback, metadata, reserved, multicast, and doc IPv4 ranges", () => {
    const blockedIpv4 = [
      "0.0.0.0",
      "0.1.2.3",
      "10.0.0.1",
      "10.255.255.255",
      "100.64.0.1",
      "100.127.255.254",
      "127.0.0.1",
      "127.255.255.254",
      "169.254.169.254",
      "169.254.0.1",
      "172.16.0.1",
      "172.31.255.255",
      "192.0.0.1",
      "192.0.2.10",
      "192.168.1.1",
      "198.18.0.1",
      "198.51.100.20",
      "203.0.113.30",
      "224.0.0.1",
      "240.0.0.1",
      "255.255.255.255",
    ];
    for (const ip of blockedIpv4) {
      expect(isPublicIpAddress(ip), `Expected IPv4 blocked: ${ip}`).toBe(false);
    }
  });

  it("blocks obfuscated IPv4 notations (decimal, hex, octal, shorthand, trailing dot)", () => {
    const obfuscated = [
      "2130706433", // 127.0.0.1 decimal
      "0x7f000001", // 127.0.0.1 hex
      "0x7f.0.0.1", // mixed hex
      "0177.0.0.1", // 127.0.0.1 octal
      "127.1", // shorthand loopback
      "0", // 0.0.0.0
      "127.0.0.1.", // trailing dot
      "2852039166", // 169.254.169.254 decimal
      "0xa9fea9fe", // 169.254.169.254 hex
      "0177.0.0.08", // invalid octal -> fail closed
      "999.999.999.999", // out of range -> fail closed
    ];
    for (const ip of obfuscated) {
      expect(isPublicIpAddress(ip), `Expected obfuscated IPv4 blocked: ${ip}`).toBe(false);
    }
  });

  it("blocks special, private, metadata, mapped, NAT64, transition, and doc IPv6 ranges", () => {
    const blockedIpv6 = [
      "::",
      "::1",
      "[::1]",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "::ffff:169.254.169.254",
      "::ffff:a9fe:a9fe",
      "::ffff:10.0.0.1",
      "::127.0.0.1",
      "64:ff9b::127.0.0.1",
      "64:ff9b:1::1",
      "100::1",
      "2001:0000::1",
      "2001:db8::1",
      "2002:7f00:0001::",
      "fc00::1",
      "fd00:ec2::254",
      "fe80::1",
      "fe80::1%eth0",
      "ff02::1",
      ":::1",
    ];
    for (const ip of blockedIpv6) {
      expect(isPublicIpAddress(ip), `Expected IPv6 blocked: ${ip}`).toBe(false);
    }
  });

  it("allows globally routable public IPv4 and IPv6 literals", () => {
    const ipv4 = checkPublicIpAddress(PUBLIC_TEST_IPV4);
    expect(ipv4).toEqual({ ok: true, family: 4, normalized: PUBLIC_TEST_IPV4 });

    const ipv6 = checkPublicIpAddress(PUBLIC_TEST_IPV6);
    expect(ipv6).toEqual({ ok: true, family: 6, normalized: PUBLIC_TEST_IPV6 });

    const mappedPublic = checkPublicIpAddress(`::ffff:${PUBLIC_TEST_IPV4}`);
    expect(mappedPublic.ok).toBe(true);
  });

  it("blocks local and cloud metadata hostnames and fullwidth dot tricks", () => {
    const blockedHosts = [
      "localhost",
      "localhost.",
      "sub.localhost",
      "printer.local",
      "svc.cluster.local",
      "host.localdomain",
      "metadata",
      "metadata.google.internal",
      "metadata.internal",
      "api.internal",
      "example\u3002com",
      "foo.123",
    ];
    for (const host of blockedHosts) {
      expect(checkHostnameAllowed(host).ok, `Expected host blocked: ${host}`).toBe(false);
    }
  });
});

describe("ssrf-guard: validateTargetUrl & validateRedirectUrl", () => {
  it("resolves and returns validated addresses when all DNS records are public", async () => {
    const resolver = vi.fn<DnsResolver>(() =>
      Promise.resolve([
        { address: PUBLIC_TEST_IPV4, family: 4 },
        { address: PUBLIC_TEST_IPV6, family: 6 },
      ]),
    );

    const result = await validateTargetUrl("https://example.com/docs?utm=drop#top", resolver);
    expect(resolver).toHaveBeenCalledWith("example.com");
    expect(result).toEqual({
      ok: true,
      url: "https://example.com/docs",
      origin: "https://example.com",
      protocol: "https:",
      hostname: "example.com",
      port: 443,
      validatedAddresses: [
        { address: PUBLIC_TEST_IPV4, family: 4 },
        { address: PUBLIC_TEST_IPV6, family: 6 },
      ],
    });
  });

  it("skips DNS resolver for allowed public IP literals and rejects blocked IP literals", async () => {
    const resolver = vi.fn<DnsResolver>(() =>
      Promise.reject(new Error("Resolver should not be called for IP literals")),
    );

    const okRes = await validateTargetUrl(`https://${PUBLIC_TEST_IPV4}/`, resolver);
    expect(okRes.ok).toBe(true);
    expect(resolver).not.toHaveBeenCalled();

    const blockedLiteral = await validateTargetUrl("http://2130706433/", resolver);
    expect(blockedLiteral.ok).toBe(false);
    expect(resolver).not.toHaveBeenCalled();

    const metadataLiteral = await validateTargetUrl(
      "http://169.254.169.254/latest/meta-data/",
      resolver,
    );
    expect(metadataLiteral.ok).toBe(false);
    expect(resolver).not.toHaveBeenCalled();
  });

  it("fails closed on mixed A/AAAA answers containing any non-public IP", async () => {
    const mixedResolver: DnsResolver = () =>
      Promise.resolve([
        { address: PUBLIC_TEST_IPV4, family: 4 },
        { address: "::1", family: 6 },
      ]);
    const result = await validateTargetUrl("https://example.com/", mixedResolver);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("dns_contains_blocked_ip");
    }
  });

  it("fails closed on empty DNS, DNS errors, and address-family mismatch", async () => {
    const emptyRes = await validateTargetUrl("https://example.com/", () => Promise.resolve([]));
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) {
      expect(emptyRes.reason).toBe("dns_empty_result");
    }

    const errRes = await validateTargetUrl("https://example.com/", () =>
      Promise.reject(new Error("SERVFAIL")),
    );
    expect(errRes.ok).toBe(false);
    if (!errRes.ok) {
      expect(errRes.reason).toBe("dns_resolution_failed");
    }

    const mismatchRes = await validateTargetUrl("https://example.com/", () =>
      Promise.resolve([{ address: PUBLIC_TEST_IPV4, family: 6 }]),
    );
    expect(mismatchRes.ok).toBe(false);
    if (!mismatchRes.ok) {
      expect(mismatchRes.reason).toBe("dns_family_mismatch");
    }
  });

  it("validates relative redirects and blocks unsafe redirects", async () => {
    const publicResolver: DnsResolver = () =>
      Promise.resolve([{ address: PUBLIC_TEST_IPV4, family: 4 }]);

    const okRelative = await validateRedirectUrl(
      "https://example.com/old/page",
      "../new/page?drop=1#sec",
      publicResolver,
    );
    expect(okRelative.ok).toBe(true);
    if (okRelative.ok) {
      expect(okRelative.url).toBe("https://example.com/new/page");
    }

    expect(resolveRedirectLocation("https://example.com/a", "\\\\127.0.0.1/secret").ok).toBe(false);

    const loopbackRedirect = await validateRedirectUrl(
      "https://example.com/",
      "http://127.0.0.1/admin",
      publicResolver,
      { sameOriginOnly: false, allowHttpsToHttpDowngrade: true },
    );
    expect(loopbackRedirect.ok).toBe(false);

    const metadataRedirect = await validateRedirectUrl(
      "https://example.com/",
      "http://169.254.169.254/latest/meta-data/",
      publicResolver,
      { sameOriginOnly: false, allowHttpsToHttpDowngrade: true },
    );
    expect(metadataRedirect.ok).toBe(false);

    const jsRedirect = await validateRedirectUrl(
      "https://example.com/",
      "javascript:alert(1)",
      publicResolver,
    );
    expect(jsRedirect.ok).toBe(false);

    const crossOrigin = await validateRedirectUrl(
      "https://example.com/",
      "https://example.org/other",
      publicResolver,
    );
    expect(crossOrigin.ok).toBe(false);
    if (!crossOrigin.ok) {
      expect(crossOrigin.reason).toBe("cross_origin_redirect_blocked");
    }

    const downgrade = await validateRedirectUrl(
      "https://example.com/",
      "http://example.com/",
      publicResolver,
    );
    expect(downgrade.ok).toBe(false);
    if (!downgrade.ok) {
      expect(downgrade.reason).toBe("scheme_downgrade_blocked");
    }
  });
});
