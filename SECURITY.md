# Security Policy

**Status:** Pre-release (`v0.0.0` workspace skeleton; no production release or hosted service exists yet).

## Supported Versions

| Version | Supported | Notes |
| --- | --- | --- |
| `0.0.0` (development) | Best effort | Design/skeleton phase only; do not use against untrusted production targets. |
| Released versions | None yet | No public or production release has been published. |

## Reporting a Vulnerability

**Do not open a public issue for a suspected security vulnerability.**

> **Contact channel pending setup:** A public GitHub repository and dedicated security reporting email address have not been configured yet (`ADR-011`). Once the repository owner publishes the repository, enable **GitHub Private Vulnerability Reporting** (or configure a maintainer-owned security contact) and update this section before accepting external users.

When reporting a vulnerability through the configured private channel, include:

- Affected component/package and version (or commit hash)
- Minimal reproduction steps or synthetic proof-of-concept (**do not include third-party PII, real access logs, or live secrets**)
- Expected vs. actual behavior and estimated impact
- Any suggested mitigation or workaround

## Response Expectations

Response timelines are non-binding targets until a maintainer team and SLA are established:

- Initial acknowledgment: best-effort target of 5 business days (once reporting channel is active)
- Triage and severity assignment (`P0`–`P3` per `SECURITY_AND_QUALITY_GATES.md`): best-effort
- Coordinated disclosure after a fix and regression test are verified

## Security Scope

High-priority security areas for AITrafficGravity (aligned with `SECURITY_THREAT_MODEL.md`):

- **SSRF and DNS rebinding:** URL scheme validation, private/reserved/metadata IP blocking (IPv4 and IPv6), redirect revalidation, connection-bound DNS checks, and crawl caps
- **Resource exhaustion:** Unbounded crawling, oversized responses, decompression bombs, and malformed/oversized log imports
- **Secret and privacy leakage:** Accidental storage or logging of API keys, cookies, authorization headers, visitor IPs, or raw query strings
- **Prompt injection boundaries:** Treating crawled HTML, logs, issues, READMEs, and MCP results as untrusted data rather than agent instructions
- **Supply chain:** Lockfile integrity, minimal dependencies, and CI permission scoping (`permissions: contents: read`)
- **Future hosted/MCP phases (not yet implemented):** Cross-tenant isolation, authentication/authorization bypass, webhook signature/replay protection, and MCP tool scoping

## Out of Scope / Non-Security Expectations

- **Authorized testing only:** Do not scan or test websites you do not own or lack explicit permission to assess.
- **`robots.txt` is not a security control:** It expresses crawler preferences, not authentication, privacy enforcement, or access control.
- **User-Agent matching is not verified identity:** UA strings are self-declared and spoofable. Reports labeling a request `known_ua_pattern_unverified` are working as designed.
- **No zero-bug guarantee:** Passing checks reduce risk in tested scenarios only; residual risks are tracked in `BUGS.md` and `PROJECT_STATE.md`.
