# Technical Requirements Document (TRD)

## 1. Design constraints

- Free-first means **avoid irreversible spend and unnecessary managed services**, not “every provider is free forever.” Confirm current prices, quotas and account-specific eligibility before deployment.
- Separate production components from development-agent tools (MCP). MCP servers are not application dependencies.
- Core CLI must run locally with no cloud credentials.
- Cloudflare is a plausible optional deployment target; Hostinger Business capabilities for persistent application runtimes/queues are not yet verified for this account.

## 2. Proposed stack

| Layer | Recommendation | Why / caveat |
|---|---|---|
| Monorepo | pnpm workspaces + TypeScript | Shared schemas and versioning; pin versions in lockfile. |
| CLI | Node.js LTS, Commander, Zod, native `fetch` | Local-first; avoid browser rendering in first release. Verify current LTS when implementation begins. |
| Web UI | React + Vite + TypeScript + Tailwind | Simple static dashboard; choose accessible components and avoid unnecessary SSR until SEO requirement is proven. |
| API (later) | Hono on Cloudflare Workers | Edge HTTP API; Worker's runtime is `workerd`, not a normal Node server. Test every dependency in the actual runtime. |
| DB (later) | D1 for small relational metadata/aggregates, only after load tests | D1 databases are single-threaded; high-volume event stores may need a different architecture. |
| Object storage | R2 only for artifacts when required | Set explicit lifecycle, access and cost controls. Do not store raw logs indefinitely. |
| Queue | Cloudflare Queues only when measured asynchronous backlog requires it | Adds delivery/retry/consumer complexity. Start synchronous for low-volume pilot. |
| Auth | Hosted OIDC or maintained auth library after compatibility proof | Do not write password hashing, OAuth or session crypto from scratch. Better Auth's Cloudflare guide is marked beta in the reviewed source; run a spike before selecting. |
| API contract | OpenAPI 3.1 + Zod request schemas | Generate typed clients only after schema is stable. |
| Tests | Vitest; Cloudflare Vitest integration for Worker code; Playwright E2E | Ensure tests run in the real target runtime, not just Node. |
| CI | GitHub Actions | CI runs tests and builds; production deploy requires separate human approval. |
| Observability | Structured logs + provider request/error metrics; optional Sentry after privacy review | Redact paths/query values where needed; no secrets or visitor IPs by default. |
| Billing | None in MVP; Dodo later, test mode first | Pricing/legal/account readiness not established. |
| Email | None in MVP; Resend later with test recipient allowlist | Agent must not send live email during coding without explicit approval. |

## 3. Cloudflare runtime correctness

Cloudflare Workers execute in the Workers `workerd` runtime. Node.js API compatibility is a set of supported APIs/polyfills, not a statement that the application is running on a conventional Node 24 server. For compatibility dates on/after 2026-08-04, supported `nodejs_compat` behaviors are enabled by default; package compatibility still needs runtime tests. Pin `compatibility_date` and test updates in a branch. See `SOURCES.md`.

Use `wrangler.jsonc` for a new project if that is the current recommended configuration format. Do not copy undocumented fields from old examples. Have Antigravity verify schema against the installed Wrangler version and official docs at build time.

## 4. D1 constraints

D1 uses SQLite semantics and each individual database processes queries single-threaded. Current published limits describe up to 10 GB per DB, with per-account quotas/pricing distinct from the per-DB cap. Do not reuse the old report's “5 GB per database free” claim. Treat D1 as metadata/aggregate storage; benchmark actual ingest patterns and plan a migration path for higher-volume telemetry. See `SOURCES.md`.

## 5. Repository layout

```text
aitrafficgravity/
  AGENTS.md
  README.md
  apps/
    web/                 # React/Vite dashboard, later phase
    api/                 # Worker/Hono API, later phase
  packages/
    core/                # domain types, classification and rules
    audit/               # HTTP/HTML audit engine
    log-import/          # source-specific parsers
    schemas/             # Zod + JSON schemas
  cli/
    gravity/             # command entry point
  tests/
    fixtures/            # HTML and access-log fixtures
    security/            # SSRF, authz and injection cases
  docs/                  # generated/maintained product docs
  .agents/
    mcp_config.example.json
  .github/workflows/     # CI only; deploy job approval gated
  .env.example           # names only, no real secrets
  pnpm-workspace.yaml
  package.json
  pnpm-lock.yaml
  wrangler.jsonc         # only after Worker phase
```

## 6. Initial package-level dependencies

Select exact versions only when implementing and check official changelogs. Keep dependency surface small: CLI argument parser, HTML parser, Zod, logger with redaction, test runner, formatter/linter, and later Hono/Drizzle. Avoid “just-in-case” libraries. Use lockfile and automated dependency scanning.

## 7. Configuration / secrets

- `.env.example` documents names only.
- `.env`, `.dev.vars`, provider credentials, personal tokens and MCP auth must be gitignored.
- Use read-only and repository-scoped tokens for initial coding.
- Secrets are injected through provider secret stores only after deployment phase is approved.
- Never paste secrets into Antigravity chat, project Markdown, logs, test snapshots or commits.

## 8. Runtime separation

- Audit crawler runs in local Node process and can enforce DNS/address safety before each connection.
- Hosted API receives normalized imports; it should not fetch arbitrary URLs from a user-supplied endpoint by default.
- AXP renderer serves already authorized content objects; it should not turn into a general proxy.
- MCP server exposes narrow business capabilities, not arbitrary shell, network or SQL tools.

## 9. Performance and scaling

Instrument first: pages/minute, peak memory, bytes fetched, parse failure ratio, event insert latency, rows per import, and aggregate-query latency. Batch writes where supported. Set retention and compaction policies. When D1 single-threading or storage becomes a measured bottleneck, consider Postgres/analytics storage; do not prematurely add multiple databases, event streaming, vector DB, or Kubernetes.
