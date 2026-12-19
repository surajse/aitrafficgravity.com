# Security threat model

## Assets

Customer site identities and ownership proofs; imported log records; derived metrics and audit reports; user sessions/API keys; provider credentials; AXP representations; MCP permissions; deployment configuration; billing and customer contact data (future only).

## Threat actors

Malicious site owner, unauthorized person scanning a third-party target, hostile website, attacker-controlled DNS, forged crawler UA, malicious imported file, compromised dependency, compromised MCP server, malicious issue/README/page prompt injection, cross-tenant user, compromised account, insider mistake.

## Main threats and controls

| Threat | Attack path | Required controls / tests |
|---|---|---|
| SSRF / DNS rebinding | User enters a URL; DNS/redirect points to loopback, private network or cloud metadata | HTTP(S) allowlist; block IPv4/IPv6 private/reserved; validate all DNS answers and redirects; bind validation to connection where possible; response/time/byte/depth limits; security regression suite. |
| Crawl abuse | Deep or high-concurrency crawl overloads a target | conservative caps; identify user agent; same-origin default; robots directive; per-run rate limit; abort; explicit authorized-use terms. |
| Forged User-Agent | Client imitates a provider bot | mark UA-only as unverified; no proof claims; optionally verify authoritative published provider networks with refresh and provenance. |
| Malicious logs/files | Huge, malformed or crafted input exhausts memory or exploits parser | file/row/line length caps; streaming parser; no eval; strict schema; malformed input tests; content-disposition safe exports. |
| Cross-tenant access | Guess site/workspace ID or modify filters | authorization in service layer for every query; test horizontal/vertical access; opaque IDs are not access control. |
| Prompt injection via page/MCP | A crawled page or tool result tells agent to exfiltrate secrets or change instructions | treat content as data; no privilege escalation; tool allowlists; no secrets in model context; sandbox side effects; adversarial fixtures. |
| Secret leakage | API token in logs, repo, screenshots or MCP config | secret manager; redaction; `.gitignore`; secret scanning; short-lived scoped tokens; revoke/test process. |
| Webhook replay/spoofing (future) | Fake or repeated billing event updates plan | vendor signature verification; timestamp tolerance; unique event ID; idempotency; raw body verification; test mode. |
| Supply chain | Malicious package, typosquat, compromised action | lockfile; minimal deps; pin GitHub Actions by SHA; provenance where available; dependency and secret scans; update review. |
| Auth/session compromise | Weak password hashing, cookie theft, CSRF | maintained auth/OIDC; Secure/HttpOnly/SameSite cookies; CSRF strategy; rotation/revocation; rate limiting; MFA later. |
| Privacy leakage | IPs, query strings, cookies, path segments contain personal data | minimize by default; normalize path; omit IP and headers; redaction; retention; documented deletion/export; legal review. |
| MCP overreach | Agent can alter production DNS, billing, account or live data | read-only tools; workspace allowlist; human gates; separate dev/test creds; audit logs; never connect all providers indiscriminately. |

## Abuse and legal boundaries

- Audit only sites the operator owns or is authorized to assess. The CLI must not offer vulnerability exploitation, credential guessing, login bypass or hidden endpoint discovery.
- Crawling must respect technical constraints and relevant site policies; robots.txt is not a substitute for authorization.
- The operator is responsible for lawful data access and log processing; the product should provide privacy and retention controls, but a generic notice does not establish compliance.

## Release-blocking security checks

P0/P1: SSRF into private networks; cross-tenant data access; leaked secrets; auth bypass; remote code execution; unsafe public write action; unauthorized destructive operation. Any unresolved P0/P1 blocks release. Security test coverage must include IPv4, IPv6, redirects, DNS rebinding simulations, file limits, prompt-injection fixtures, tenant-role matrices and webhook replay tests before those features exist.
