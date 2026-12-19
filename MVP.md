# MVP definition

## Release target: Gravity Audit + Log Import Preview

Do not build billing, OAuth, hosted multi-tenancy, AXP publishing, or MCP in this release. A local CLI provides a fast feedback loop and sharply reduces the blast radius while product assumptions are tested.

### MVP features

**A. `gravity audit`**
- Accept one public HTTP(S) URL or a local HTML fixture.
- Crawl same-origin links by default; cap depth, pages, response bytes, redirects and elapsed time.
- Respect `robots.txt` by default for public crawling. A user may choose a documented override only where they have authorization and policy allows it; never treat robots as a security wall.
- Extract structural metadata and links, not entire sites' full content for redistribution.
- Emit deterministic JSON/Markdown findings with rule IDs, severity, location, evidence and remediation.

**B. `gravity logs preview`**
- Parse customer-supplied fixture files locally.
- Support exactly two formats selected during implementation, based on real sample availability (recommended candidates: Nginx combined and Cloudflare HTTP request log schema). Do not claim a parser exists until tests use real documented sample records.
- Show parsed row count, rejected lines, timezone assumptions, omitted fields and source file checksum.
- Keep parsing offline; upload not required.

**C. Classification engine**
- Ruleset maps known, documented UA patterns to `known_ua_pattern_unverified`.
- `verified_provider_network` is unavailable until provider IP range verification is implemented from a current authoritative source with refresh behavior, tests and a provenance timestamp.
- No model-version inference. Unknown and generic bot categories are valid outputs.

### Acceptance checklist

- [ ] `gravity --help` and `gravity audit --help` work and include examples.
- [ ] Local fixture mode has no network dependency.
- [ ] Redirect count, crawl depth, page count, bytes per response and total time are capped.
- [ ] URL normalization, canonicalization, duplicate handling and malformed HTML cases are tested.
- [ ] SSRF tests cover loopback, RFC1918, link-local, IPv6 local ranges, cloud metadata addresses, DNS rebinding, redirects to private addresses, unusual IP notation and mixed A/AAAA answers.
- [ ] robots parsing failures are reported and do not crash the scanner.
- [ ] No raw query strings, cookies, authorization headers or IPs are persisted by default.
- [ ] JSON schema has a version and stable rule identifiers.
- [ ] Same fixture yields materially stable output across repeated runs.
- [ ] Unit, integration, type, lint, build, dependency and security checks pass.
- [ ] README documents the limits and warns that a crawler hit does not prove ingestion/citation.

### MVP measurement

A pilot succeeds when five target users can independently install/run it, understand a finding without founder assistance, and complete a meaningful fix. Collect time-to-first-success, useful finding rate, false-positive reports, successful repeat runs, and willingness to share the report with teammates.

### Exit criteria to hosted telemetry

Proceed only after the CLI is useful and at least three pilot users can provide lawful, representative access-log samples with schemas and authorization. Otherwise improve the CLI or change the wedge; do not build a dashboard just because it looks like a SaaS.
