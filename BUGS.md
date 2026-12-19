# Bug register

No implementation bugs have been verified yet because this pack does not include application code.

## Logged bugs

```text
ID: BUG-2026-001
Severity: P2
Status: VERIFIED
Environment: Windows 11 Pro 10.0.26300 / Node v24.21.0 / pnpm 10.34.10 / workerd (@cloudflare/vitest-plugin 1.13.0) / zod 4.6.7
Component: apps/api/src/mcp.ts (handleMcpPostRequest)
Reproduction steps: POST /mcp with JSON-RPC arguments containing own-property "__proto__": {"role": "owner"}
Expected: Reject with JSON-RPC error -32602 (Invalid params)
Actual: Zod z.object().strict() / z.record() skipped own-property "__proto__" instead of rejecting it.
Evidence/logs (redacted): workerd test mcp-adversarial.test.ts failed reading error.code (undefined) in task-1193.
Customer/data/security impact: Potential parser/validation bypass for prototype-pollution-shaped tool argument keys.
Root cause: Relied solely on Zod object strictness without explicit forbidden-key scan on parsed JSON.
Fix commit / files: apps/api/src/mcp.ts (added recursive hasForbiddenArgKey check for __proto__, constructor, prototype before Zod validation).
Regression test: apps/api/test/mcp-adversarial.test.ts
Verification command and result: pnpm.cmd --filter @aitrafficgravity/api test:workerd (task-1201) -> 6/6 files, 16/16 tests PASS.
Residual risk / workaround: Keep strict body-size caps (256 KiB) to bound recursion depth; live Antigravity client handshake still pending T037.
Owner: AITrafficGravity agent (T052)
```

```text
ID: BUG-2026-002
Severity: P3
Status: VERIFIED
Environment: Windows 11 Pro 10.0.26300 / Node v24.21.0 / pnpm 10.34.10 / gravity audit 0.0.0
Component: packages/core/src/audit-rules.ts (evaluatePageRules)
Reproduction steps: Run `node cli/gravity/dist/index.js audit https://aitrafficgravity.com --max-pages 10` when origin returns HTTP 403 Forbidden.
Expected: Emit only `http.status-error` for 4xx/5xx error pages.
Actual: Also emitted `html.missing-canonical`, `html.missing-lang`, `html.missing-meta-description`, and `structured-data.none` against the 403 error HTML body.
Evidence/logs (redacted): Live self-test report reports/self-test.md (HTTP 403, 787 bytes, title "403 Forbidden").
Customer/data/security impact: Noisy false-positive SEO findings on HTTP error pages (report UX defect).
Root cause: `evaluatePageRules` did not return early after pushing `http.status-error` for `statusCode >= 400`.
Fix commit / files: packages/core/src/audit-rules.ts (return early after `http.status-error` when `statusCode >= 400`).
Regression test: packages/core/test/audit-rules.test.ts ("suppresses HTML/metadata SEO findings on 4xx/5xx error pages (BUG-2026-002)").
Verification command and result: pnpm.cmd test (all 102 Node tests PASS).
Residual risk / workaround: Soft-404 pages returning HTTP 200 are still evaluated normally.
Owner: AITrafficGravity agent (live self-test fix)
```

```text
ID: BUG-2026-003
Severity: P3
Status: VERIFIED
Environment: Windows 11 Pro 10.0.26300 / Node v24.21.0 / pnpm 10.34.10 / gravity audit 0.0.0
Component: packages/core/src/audit-rules.ts (evaluatePageRules)
Reproduction steps: Run `node cli/gravity/dist/index.js audit https://aitrafficgravity.com --max-pages 10` when the homepage links to `/robots.txt` and `/sitemap.xml`.
Expected: Skip HTML/metadata/structured-data SEO rules for non-HTML content types (`text/plain`, `application/xml`).
Actual: Emitted `html.missing-h1`, `html.missing-title`, `html.missing-canonical`, `html.missing-meta-description`, and `structured-data.none` on `robots.txt` and `sitemap.xml`.
Evidence/logs (redacted): Live audit report reports/live-check.md (3 pages visited, HTTP 200 OK).
Customer/data/security impact: Noisy false-positive HTML SEO findings when crawlers visit linked non-HTML resources.
Root cause: `evaluatePageRules` did not check `observation.contentType` before evaluating HTML rules.
Fix commit / files: packages/core/src/audit-rules.ts (added `isHtmlContentType` early return).
Regression test: packages/core/test/audit-rules.test.ts ("skips HTML/metadata SEO findings on non-HTML resources like robots.txt and sitemap.xml (BUG-2026-003)").
Verification command and result: pnpm.cmd test (103/103 Node tests PASS) + live re-audit of https://aitrafficgravity.com (0 critical/high/medium/low).
Residual risk / workaround: Resources with missing `contentType: null` are still evaluated as HTML.
Owner: AITrafficGravity agent (live self-test fix)
```

## Required bug template

```text
ID: BUG-YYYY-NNN
Severity: P0 | P1 | P2 | P3
Status: OPEN | TRIAGED | IN_PROGRESS | FIXED | VERIFIED | DEFERRED
Environment: OS / runtime / package versions / commit
Component:
Reproduction steps:
Expected:
Actual:
Evidence/logs (redacted):
Customer/data/security impact:
Root cause:
Fix commit / files:
Regression test:
Verification command and result:
Residual risk / workaround:
Owner:
```

## Closure rule

A bug may be marked `VERIFIED` only when the reproduction no longer occurs and a regression test passes in the stated environment. A code change without verification is `FIXED` at most, not `VERIFIED`. P0/P1 issues block release.
