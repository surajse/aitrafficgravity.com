# Test strategy

## Test layers

1. **Unit:** URL parser, URL normalization, HTML extraction, rule engine, log parsers, classification rules, output formatters.
2. **Property/fuzz:** malformed HTML, giant fields, Unicode paths, odd IP encodings, malformed JSON, parser boundary cases.
3. **Integration:** crawl against a local controlled HTTP server; redirects; robots files; timeouts; content-type and body-size constraints; log batch import; DB behavior in target runtime.
4. **Security:** SSRF, DNS rebinding, redirect-to-private, IPv6, metadata endpoints, malicious filenames, prompt injection, tenant authz, webhook replay (when introduced).
5. **E2E:** install CLI in clean environment, run fixture audit, inspect Markdown/JSON; dashboard flows only after web phase.
6. **Contract:** validate OpenAPI and JSON Schema against runtime responses.
7. **Operational:** restore drill, migration rollback rehearsal, staging deploy/smoke and alert verification.

## Fixtures

Store synthetic pages/logs with license and provenance notes. Do not check in real customer access logs or personal data. Include a baseline page with structured data, malformed markup, redirect chain, robots disallow path, giant page and inaccessible origin. Import fixtures should include valid rows, malformed rows, non-UTC timezone, unknown UA, a UA-only known pattern and a synthetic spoofed UA.

## Cloudflare tests (future)

Use Cloudflare's Worker Vitest integration to run code in a Workers-like runtime and bind test D1/Queues resources. Keep a separate live staging smoke suite for integration behavior that local emulation cannot verify. Verify current package/plugin support before adding to the repo.

## Release test report template

```text
Commit:
Environment/runtime:
Install command:
Formatter/linter:
Typecheck:
Unit:
Integration:
E2E:
Security/dependency scan:
Build:
Manual checks:
Known failures / skipped tests:
Residual risks:
Reviewer:
```

## Flaky test policy

Track occurrence frequency, preserve logs, isolate environment dependency and fix root cause. Quarantine only with an issue, owner and deadline; do not mark it passed. Re-run a flaky test suite on a clean environment before release.
