# Security and quality gates

## Before each task is marked done

- [ ] Acceptance criteria are mapped to code and tests.
- [ ] Formatter and linter run without hidden suppressions.
- [ ] Typecheck passes.
- [ ] Unit tests pass.
- [ ] Relevant integration tests pass in the actual target runtime.
- [ ] CLI/API build passes.
- [ ] Relevant E2E tests pass.
- [ ] Dependency and secret scans reviewed.
- [ ] `git diff` reviewed for credentials, PII, unrelated changes and unsafe defaults.
- [ ] Docs, schemas and migration notes updated.
- [ ] Residual risks and tests not run are explicitly listed.

## Before a release candidate

- [ ] Clean checkout reproduces install/build/test.
- [ ] Lockfile is committed and frozen install passes.
- [ ] All P0/P1 bugs closed with regression tests.
- [ ] No known critical/high security advisory without approved mitigation.
- [ ] SSRF, tenant-isolation, authz, retention and export tests pass for the relevant scope.
- [ ] Backup and restore drill passes where stateful hosted services exist.
- [ ] Staging smoke test passes with non-production credentials/data.
- [ ] Monitoring and incident runbook exist.
- [ ] Rollback instructions have been rehearsed.
- [ ] Human approves public release/deployment separately.

## Bug severity

- **P0:** confirmed critical security breach, cross-tenant exposure, data corruption/loss, or severe service-wide outage.
- **P1:** security/authz defect, major data-quality error, repeated crash or essential workflow unavailable.
- **P2:** important but bounded functional defect with workaround.
- **P3:** cosmetic, minor usability or documentation defect.

## Quality claims

Never promise zero bugs. Report specific test suites, version, environment, coverage limits and outstanding risks. Coverage percentages do not prove correctness. Passing tests prove only tested conditions in a stated environment.
