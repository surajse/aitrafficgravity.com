# Ordered task backlog

**Rule:** Only one `READY` task may be executed per `continue` turn. Do not start tasks requiring a human approval gate. Status values: `READY`, `TODO`, `BLOCKED`, `DONE`, `FAILED`. Dependencies must be `DONE` before a task is `READY`.

## Phase 0 — repository and discovery

| ID | Task | Depends on | Acceptance criteria | Initial status |
|---|---|---|---|---|
| T000 | Inspect repo, install toolchain, create decision log | none | Clean baseline recorded; versions verified; no destructive changes | DONE |
| T001 | Create pnpm TypeScript workspace skeleton | T000 | frozen install works; minimal package scripts; clean build | DONE |
| T002 | Add formatting, lint, typecheck and CI | T001 | CI runs on PR; no deploy permissions configured | DONE |
| T003 | Add security policy, contribution guide and license decision proposal | T001 | docs reviewed; license remains pending human decision | DONE |
| T004 | Create synthetic HTML/access-log fixtures | T001 | fixture provenance documented; no third-party PII | DONE |

## Phase 1 — CLI audit

| ID | Task | Depends on | Acceptance criteria | Initial status |
|---|---|---|---|---|
| T010 | Define shared audit/result schemas | T004 | versioned schema and contract tests | DONE |
| T011 | Implement safe URL normalization and SSRF guard | T010 | IPv4/IPv6/private/redirect tests pass | DONE |
| T012 | Implement bounded HTTP fetcher | T011 | time/bytes/pages/redirect/depth caps enforced | DONE |
| T013 | Implement robots and sitemap observation | T012 | parse failures handled; no robots-as-security claim | DONE |
| T014 | Implement HTML metadata/link extraction | T012 | deterministic fixtures and malformed HTML tests pass | DONE |
| T015 | Implement first audit rule pack | T010,T014 | stable rule IDs, evidence and remediation | DONE |
| T016 | Implement JSON/Markdown reports | T010,T015 | schema validation and stable output tests | DONE |
| T017 | Implement CLI commands and help | T012,T016 | local fixture + public URL commands behave as specified | DONE |
| T018 | End-to-end/security hardening for audit | T017 | security suite passes; residual risks documented | DONE |
| T019 | Five-user pilot and report usability iteration | T018 | pilot feedback captured; value gate decision recorded | READY |

## Phase 2 — log import and classification

| ID | Task | Depends on | Acceptance criteria | Initial status |
|---|---|---|---|---|
| T020 | Define normalized event/provenance schema | T010 | source, parser version, confidence, evidence fields present | DONE |
| T021 | Implement first log parser from verified sample schema | T020 | real/synthetic fixtures; rejected line reporting | DONE |
| T022 | Implement second log parser | T021 | supported format documented and tests pass | DONE |
| T023 | Implement UA-only ruleset | T020 | all matches labeled unverified; unknown retained | DONE |
| T024 | Implement import preview/export | T021,T022,T023 | no cloud required; no raw log persistence by default | DONE |
| T025 | Validate data quality with pilot logs | T024 | precision limitations and parser errors documented | READY |

## Phase 3 — optional hosted product

| ID | Task | Depends on | Acceptance criteria | Initial status |
|---|---|---|---|---|
| T030 | Decide hosting/auth/DB from current docs and measured demand | T025 | ADR with cost, compatibility and migration plan | TODO |
| T031 | Worker/API proof-of-concept if selected | T030 | workerd runtime tests pass; no production deploy | TODO |
| T032 | Schema migrations and tenant authorization model | T031 | cross-tenant negative tests pass | TODO |
| T033 | Site verification and import API | T032 | ownership flow and idempotency tests pass | TODO |
| T034 | Dashboard read-only views and exports | T033 | evidence provenance is visible and UI tests pass | TODO |
| T035 | Retention, deletion, backup/restore | T034 | retention tests and restore drill documented | TODO |
| T036 | Staging release candidate | T035 | full quality/security gates pass; human approval pending | TODO |
| T037 | Production deploy | T036 | only after separate explicit human approval | BLOCKED |

## Phase 4 — AXP

| ID | Task | Depends on | Acceptance criteria | Initial status |
|---|---|---|---|---|
| T040 | Define AXP content contract and source provenance | T019,T025 | canonical URL/hash/transform/version/access policy | TODO |
| T041 | Build static Markdown/JSON representation prototype | T040 | semantic parity test; private fields excluded | TODO |
| T042 | Add opt-in public serving | T041,T036 | customer-controlled enable/disable; safe caching | TODO |

## Phase 5 — MCP gateway

| ID | Task | Depends on | Acceptance criteria | Initial status |
|---|---|---|---|---|
| T050 | Evaluate official MCP SDK/version and client compatibility | T034 | protocol ADR and conformance plan | TODO |
| T051 | Implement read-only tools over service layer | T050,T034 | authz, rate limit, pagination, error tests pass | TODO |
| T052 | Test with Antigravity and adversarial tool results | T051 | tool result injection and scope tests pass | TODO |
| T053 | Decide whether public MCP release is justified | T052 | pilot workflow and security review documented | TODO |

## Phase 6 — commercial options (future)

| ID | Task | Depends on | Acceptance criteria | Initial status |
|---|---|---|---|---|
| T060 | Validate willingness-to-pay and pricing | T025,T034 | three credible paid-pilot signals or revisit model | TODO |
| T061 | Evaluate Dodo in test mode | T060 | country/age/legal/payment fees and webhook contract verified | BLOCKED |
| T062 | Implement billing & subscription state | T061 | signed webhook, replay protection, test transactions only | TODO |
| T063 | Production billing activation | T062 | adult/legal account holder and separate human approval | BLOCKED |

## Task status policy

An agent must edit status only after verifying the corresponding evidence. If a prerequisite fails, move the task to `BLOCKED`/`FAILED`, describe why and add a bug or decision. Never mark a deployment, provider integration, or billing task `DONE` on the basis of a mock test alone.
