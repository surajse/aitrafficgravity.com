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
