# Bug register

No implementation bugs have been verified yet because this pack does not include application code.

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
