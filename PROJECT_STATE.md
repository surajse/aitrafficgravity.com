# Project state — source of truth

**Project:** AITrafficGravity  
**Repo status:** Phase 0 complete (`T000`–`T004`). Phase 1 engineering complete (`T010`–`T018`; `T019` READY human-led pilot). Phase 2 engineering complete (`T020`–`T024` DONE; `97/97` Vitest tests pass; `T025` READY — requires real redacted pilot logs). No `.git` repository, no `.env`, no active `.agents/mcp_config.json`, no provider accounts connected.  
**Current phase:** Phase 2 — human-gated validation (`T020`–`T024` DONE; `T019` & `T025` READY — both require real human input).  
**Date initialized:** 19 December 2026.  
**Last updated:** 19 December 2026 (T024 local log import preview/export & `gravity import`).

## Confirmed

- Domain chosen by owner: `aitrafficgravity.com`.
- User intends to use Google Antigravity as the primary coding agent.
- Product direction: open-source audit CLI, telemetry engine, later AXP and read-only MCP gateway.
- Current design deliberately excludes live billing and production deployment from MVP.

## Not confirmed / unknown

- GitHub repository URL and owner.
- Hostinger plan capabilities for app runtime, deploy, SSH, API, backups and current billing terms.
- Cloudflare account/zone ownership, DNS configuration, plan and willingness to use it.
- Actual log formats available from first pilot customers.
- First ICP and validated willingness-to-pay.
- Open-source license; Apache-2.0 is only a candidate.
- Exact Node LTS, pnpm, framework and dependency versions at implementation date.
- Authentication solution, database and hosting decision for hosted phase.
- Any payment provider legal/account readiness.

## Working decisions

- Begin with local CLI; no cloud credentials required.
- Public crawl is bounded, HTTP(S)-only and SSRF-hardened.
- Log import is primary telemetry proof; browser JavaScript is not the primary crawler sensor.
- UA patterns are unverified unless stronger current evidence is implemented.
- Crawler events, referrals and sampled answer observations stay distinct.
- MCP is optional and read-only first.

## Current risks

1. User may over-scope AXP, crawler analytics and gateway before a customer wedge is validated.
2. Server-side URL crawling creates SSRF and abuse risk.
3. User-Agent classification has false positives and cannot prove model ingestion/citation.
4. D1 may be inappropriate for long-retention high-volume event storage due to per-DB single-threaded behavior.
5. Free-tier pricing and quotas change; costs are not guaranteed to remain zero.
6. Hosted auth, billing, email and legal setup are not in MVP.

## Progress ledger

- [x] First strategy and architecture review.
- [x] Source-backed corrections recorded in design pack.
- [x] T000 — workspace inspection, manifest verification, environment baseline, conflict audit, and decision log update.
- [x] T001 — pnpm TypeScript workspace skeleton (`packages/schemas`, `packages/core`, `packages/audit`, `packages/log-import`, `cli/gravity`, `pnpm-lock.yaml`).
- [x] T002 — Prettier `3.10.3`, ESLint `10.17.0` + `typescript-eslint@8.76.0` (type-checked), `.gitignore` hygiene updates, and read-only `.github/workflows/ci.yml`.
- [x] T003 — `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, and `LICENSE_DECISION_PROPOSAL.md` (no `LICENSE` file; `ADR-007` still pending human approval).
- [x] T004 — 10 synthetic zero-PII fixtures under `tests/fixtures/` (`html/`, `robots-sitemaps/`, `logs/`, `README.md`), excluded from Prettier (`ADR-017`).
- [x] T010 — Versioned Zod v4 (`4.6.7`) audit schemas in `packages/schemas` + Vitest (`5.1.2`) contract tests (`10/10` pass, `ADR-018`).
- [x] T011 — URL normalization, strict IPv4/IPv6 obfuscation-aware IP guard, and injectable DNS/redirect SSRF guard in `packages/audit` (`14/14` new tests; `24/24` total pass, `ADR-019`).
- [x] T012 — Connection-pinned bounded HTTP(S) fetcher and `CrawlBudget` helper in `packages/audit` (`9/9` new tests; `33/33` total pass, `ADR-020`).
- [x] T013 — ReDoS-safe `robots.txt` parser/matcher and XXE-safe sitemap XML parser in `packages/audit` (`8/8` new tests; `41/41` total pass, `ADR-021`).
- [x] T014 — Streaming HTML metadata/link/JSON-LD extraction (`htmlparser2@12.0.0`) in `packages/audit` (`5/5` new tests across all 4 HTML fixtures; `46/46` total pass, `ADR-022`).
- [x] T015 — Pure 14-rule audit pack (`AUDIT_RULESET_VERSION = "audit-rules-1.0.0"`) in `packages/core` (`types: []`, `5/5` new tests; `51/51` total pass, `ADR-023`).
- [x] T016 — Pure deterministic JSON and safely escaped Markdown report formatters in `packages/core` (`5/5` new tests; `56/56` total pass, `ADR-024`).
- [x] T017 — Working Gravity Audit CLI (`cli/gravity`: `runner.ts`, `cli.ts`, `index.ts`) using `node:util` `parseArgs` (`4/4` new tests + compiled CLI smoke tests; `60/60` total pass, `ADR-025`).
- [x] T018 — Offline `tests/security/` E2E & security hardening suite (`8/8` new tests; `68/68` total pass; `pnpm audit --prod` exit 0, 0 first-party dangerous patterns across 18 `src/` files, `ADR-026`).
- [x] T020 — Versioned telemetry/provenance Zod v4 schemas (`TELEMETRY_SCHEMA_VERSION = "1.0.0"`) in `packages/schemas/src/telemetry.ts` enforcing `ADR-003` and `ADR-004` (`10/10` new tests; `78/78` total pass, `ADR-027`).
- [x] T021 — Bounded, linear-time, runtime-agnostic `nginx_combined` parser (`nginx-combined-1.0.0`) in `packages/log-import/src/nginx-combined.ts` with minimized fingerprints & PII-free rejections (`5/5` new tests; `83/83` total pass, `ADR-028`).
- [x] T022 — Bounded, runtime-agnostic `cloudflare_http_jsonl` parser (`cloudflare-http-jsonl-1.0.0`) in `packages/log-import/src/cloudflare-jsonl.ts` + shared `normalize.ts` (`5/5` new tests; `88/88` total pass, `ADR-029`).
- [x] T023 — Pure, linear-time UA-only classifier (`ua-rules-1.0.0`) in `packages/core/src/ua-classifier.ts` enforcing `ADR-003` with `Google-Extended` excluded (`6/6` new tests; `94/94` total pass, `ADR-030`).
- [x] T024 — Local log import preview/export (`packages/log-import/src/import-report.ts`) and `gravity import` CLI command with JSON/Markdown/NDJSON exports and 50 MiB file cap (`3/3` new tests; `97/97` total pass, `ADR-031`).
- [ ] Private local Git repo bootstrap (awaiting owner action/approval; see `ADR-011`).
- [ ] Customer discovery & 5-user pilot (`T019` — requires real human users; cannot be fabricated by AI).
- [x] Local CLI v0.1 engineering implementation (`T010`–`T018`; live HTTPS TLS test & `T019` pilot remain).

## Environment record

Verified read-only on `2026-12-19` (T000):

- **OS:** Microsoft Windows 11 Pro `10.0.26300` (Build `26300`, `64-bit`)
- **Shell:** Windows PowerShell `5.1.26100.10248` (`Desktop`), `ExecutionPolicy`: `Restricted` (blocks `.ps1` shims; use `npm.cmd`, `pnpm.cmd`, `npx.cmd`, `corepack.cmd`)
- **Git:** `2.56.1.windows.2` (`C:\Program Files\Git\cmd\git.exe`); **no `.git` directory** in workspace or parent directories; global `init.defaultbranch=master`, `core.autocrlf=true`
- **Node.js:** `v24.21.0` (`x64`, `win32`, `C:\Program Files\nodejs\node.exe`)
- **npm:** `11.19.0` (`npm.cmd`)
- **npx:** `11.19.0` (`npx.cmd`)
- **pnpm:** `10.34.10` (`pnpm.cmd`)
- **corepack:** `0.36.0` (`corepack.cmd`)
- **Docker:** `29.8.2`, build `7fc2dff`
- **Python:** `3.14.8` (`C:\Python314\python.exe`); `python3` resolves only to WindowsApps Store alias
- **Absent:** `gh`, `wrangler`, `cf`, `uv`
- **Manifest check:** `MANIFEST.json` baseline verified (`38` listed files + `MANIFEST.json` = `39` files on disk, `0` missing, `0` mismatches) prior to T000 edits to `DECISIONS.md`, `PROJECT_STATE.md`, `TASKS.md`, and `CONTINUE.md`. `MANIFEST.json` intentionally kept unmodified as the original pack snapshot (`ADR-010`).
