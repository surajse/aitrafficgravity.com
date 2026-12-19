# Product Requirements Document (PRD)

**Version:** 1.0  
**Date:** 19 December 2026  
**Status:** Proposed; discovery and implementation gates remain open.

## 1. Problem statement

Website owners have fragmented visibility into automated access to their sites, machine-readability issues, and the distinction between crawler activity and user-facing AI referrals or answer citations. Existing infrastructure logs often require manual parsing; AI visibility tools may emphasize answer monitoring rather than portable request-level provenance. AITrafficGravity should make those data sources understandable without claiming that any single one proves “AI visibility.”

## 2. Product goal

Create an open-source, host-agnostic system to audit public website structure, import authorized access logs, classify automated requests with explainable confidence, and expose customer-owned findings through UI/API and later MCP.

## 3. Users and roles

- **Developer / site owner:** runs CLI, configures log export, fixes issues.
- **SEO / content operator:** interprets findings and prioritizes content/metadata work.
- **Agency operator:** manages several customer workspaces with explicit client authorization.
- **Workspace owner:** manages memberships, retention and integrations.
- **Read-only analyst:** views reports and exports.

MVP begins single-user/local-first; multi-tenant hosted accounts are a later stage after authorization and isolation tests exist.

## 4. User stories

1. As a developer, I can audit a public URL with a page/time/depth cap and receive JSON + Markdown.
2. As a developer, I can audit a local HTML fixture without internet access.
3. As an operator, I can import a supported access-log file and see source rows, parser errors and normalized events.
4. As an analyst, I can distinguish known UA pattern, verified network identity (only if the source proves it), and unknown.
5. As an owner, I can export all project data in documented formats.
6. As a user, I can inspect why a finding or classification was produced.
7. As an organization, I can later separate tenants and roles with tests for cross-tenant access denial.

## 5. Functional requirements

### FR-01: CLI audit
- Command: `gravity audit <url>`.
- Options: `--max-pages`, `--max-depth`, `--timeout-ms`, `--max-bytes`, `--same-origin-only`, `--format json|markdown|both`, `--output`, `--respect-robots` (default true for public crawling), `--user-agent` (clear product identification; no provider impersonation).
- Default safe caps are configurable and documented; no unbounded crawl.
- Audit: HTTP status, canonical URL, title, meta description, canonical link, headings, internal links, structured data parseability, robots/sitemap observations, content type, response size, and basic broken-link checks.
- The report says “observed on this scan”; no “AI model readiness” guarantee.

### FR-02: Telemetry ingestion / import
- MVP accepts customer-provided access logs via CLI file import; no mandatory site script.
- Parser adapters are versioned and must declare supported schema, timezone behavior, fields used and dropped fields.
- Raw rows may be held temporarily for import validation then discarded or encrypted with an explicit retention choice. Default persistence is normalized, minimized event records.
- Source must be identified (e.g. Cloudflare HTTP request log export, nginx, Apache) and each event linked to an import batch and parser version.

### FR-03: Classification
- Classification output includes `class`, `confidence`, `evidence_type`, `ruleset_version`, `matched_signals`, and `limitations`.
- Default values: `known_ua_pattern_unverified`, `verified_provider_network` (only if current provider-published IP/network verification is actually implemented and refreshed), `generic_bot`, `human_or_unknown`, `unknown`.
- Never infer model version from a UA unless the UA literally declares it, and then label it as a claimed string, not proof.

### FR-04: Dashboard (later phase)
- Overview of total observations by source, date range, classification and path.
- Evidence drawer with raw/normalized fields and explanation.
- No single “AI visibility score” in MVP.
- Separate tabs for crawler requests, referral visits and manual/sampled answer citations.

### FR-05: AXP (later phase)
- Customer may publish a machine-readable representation of a public page.
- Every representation exposes canonical URL, content hash, generated time, source update time if known, content type, locale if known and transformation version.
- No bot-only cloaking; content semantics should be consistent with the public human page. Respect customer configuration and lawful access requirements.

### FR-06: MCP gateway (later phase)
- Start read-only: `list_sites`, `get_audit`, `get_metrics`, `export_report` scoped to authenticated principal.
- All tool descriptions explain uncertainty. All calls are authorization-checked server-side.
- No `execute_shell`, arbitrary URL fetch, content publish, DNS write, billing or destructive tool in initial MCP server.

## 6. Non-functional requirements

- Security: SSRF-safe crawler, tenant isolation, strict authz, secret minimization, import file limits, webhook verification in any future billing adapter.
- Privacy: data minimization, configurable retention, no visitor IP by default, no query-string storage by default.
- Reliability: idempotent imports, deterministic audit rules, explicit partial-failure results, bounded retry.
- Performance: define and measure budgets in pilot; do not promise global latency or uptime before measurement.
- Portability: JSON schema and export formats versioned; core audit CLI should not require Cloudflare.
- Accessibility: semantic HTML, keyboard navigation, labels, color-independent chart encoding.

## 7. MVP acceptance criteria

The MVP is only the local/CLI audit + log import/classification proof. It passes when:
- A deterministic HTML fixture yields identical normalized output on repeated runs (timestamps and generated IDs excluded from stable comparison).
- Invalid URL schemes and private-network destinations are rejected.
- Redirect targets are revalidated; DNS rebinding protections are tested.
- Crawl caps enforce page count, depth, bytes and time.
- The CLI exits non-zero on fatal errors and emits machine-readable diagnostics.
- At least two log fixture formats parse correctly, malformed lines are reported and source provenance is retained.
- UA-only labels are clearly marked unverified.
- Test, lint, typecheck, build and dependency/security checks pass.

## 8. Out of scope

Payments, paid plans, auto-generated copy, model training inference, guaranteed citation tracking, browser extension, private authenticated crawling, cross-tenant hosted production accounts, automatic robots policy changes, agent write tools, and production deployment automation.

## 9. Success metrics

Use activation and repeated utility rather than vanity counts: first successful scan, findings acted upon, import completion rate, parser error ratio, report exports, repeat runs, pilot retention, issue-to-fix time, and explicitly validated willingness to pay. Keep crawler hits, referrals and answer citations separate.

## 10. Open decisions

- First two log formats and their sample source files.
- Exact CLI package name availability and namespace ownership.
- Open-source license (proposed Apache-2.0, human approval required).
- Whether first dashboard is self-hosted or hosted SaaS.
- Whether D1 is sufficient for metadata/aggregates after measured load; do not assume it is an event warehouse.
