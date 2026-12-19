# Next action for Antigravity

**Last completed task:** `T024 — Implement import preview/export` (`DONE` on `2026-12-19`; `packages/log-import/src/import-report.ts` + `gravity import` CLI, `3/3` new tests, `97/97` total Vitest tests pass, `ADR-031`)  
**All autonomous Phase 0, Phase 1, and Phase 2 engineering tasks are DONE!**  
**Next tasks (`READY`, BOTH require real human input — never fabricate!):**
- `T019 — Five-user pilot and report usability iteration` (requires 5 real human pilot users running `gravity audit`)
- `T025 — Validate data quality with pilot logs` (requires 2–3 real, authorized, **redacted** pilot access-log samples with schema & timezone notes)  
**Rule:** Do **not** fabricate pilot users, interviews, quotes, or real customer log validation. Do **not** jump ahead to Phase 3 (`T030`) hosting/auth/DB decisions without measured pilot demand (`T025` is a prerequisite of `T030`).

## Manual actions needed from the project owner right now

1. **Choose open-source license (`ADR-007`):** Review `LICENSE_DECISION_PROPOSAL.md` and approve Apache-2.0 or another license before sharing externally.
2. **Initialize local Git repository (`ADR-011`):** Run `git init -b main` locally (or explicitly approve me to run it — no remote created without approval).
3. **Set real contact channels:** Decide real reporting contacts for `SECURITY.md` and `CODE_OF_CONDUCT.md` before sharing publicly.
4. **`T019` — Five-user pilot:** Share `node cli/gravity/dist/index.js` with 5 real users (technical SEO, dev-led SaaS, or publisher) to run `gravity audit` on authorized sites. Capture: setup time, first useful finding, false positives, confusing wording, and whether they made a real fix or requested repeat runs.
5. **`T025` — Real redacted pilot logs:** Collect 2–3 authorized, **redacted** (no real PII/cookies/auth tokens) server/CDN access-log samples (e.g., nginx `log_format`, Cloudflare Logpush export) with schema and timezone notes so we can run `gravity import` on real formats and document true parser error rates and precision limitations.

## Ready-to-run instruction (for next `continue`)

- **If the owner provides real `T019` pilot feedback:** analyze it honestly, record value-gate decision in `PROJECT_STATE.md` / `DECISIONS.md`, create any scoped UX/rule fix tasks, and update `T019`.
- **If the owner provides real redacted `T025` pilot log samples:** run `gravity import` locally against them (do **not** commit real/raw logs to the repo), record exact parser error rates, schema mismatches, timezone quirks, and precision limitations, fix any parser bugs with synthetic regression tests, and update `T025`.
- **If the owner provides neither yet:** stop and remind the owner clearly that both `T019` and `T025` are human-gated (do **not** fabricate pilot results or jump to `T030` prematurely unless the owner explicitly approves a decision ADR scoping Phase 3).
