# UI/UX specification (future dashboard)

## Product feel

Premium, calm, minimalist and evidence-led. Light neutral canvas, dark readable text, one restrained accent, high contrast, generous whitespace, precise typography and no meaningless “AI score” dials. Use consistent spacing and responsive grids.

## Information architecture

- **Overview:** date range, total observations, source mix, import health, top paths.
- **Crawler observations:** classification, confidence, source, evidence, trend, status codes.
- **Referrals:** referrer-host and landing-page counts; clearly separate from crawler logs.
- **Answer observations:** sampled/manual prompt results with model/product label and test metadata.
- **Audits:** runs, rule severity, page list, remediation status, export.
- **Sites / Settings:** verification, source adapters, retention, members, API keys.

## Dashboard components

1. Summary cards show counts and period, not speculative scores.
2. Time series separates categories; tooltip discloses data source and sampling.
3. Evidence table shows confidence label, ruleset version, observed timestamp and drill-down.
4. Finding detail shows “why flagged,” source evidence and remediation.
5. Empty states explain how to run a CLI scan/import; never fabricate sample data without labeling it.
6. Errors disclose partial imports or missing permissions.

## Content language

Use “observed request,” “UA pattern match,” “referral session,” and “sampled citation observation.” Avoid “ChatGPT learned your page,” “AI recommended you,” “guaranteed visibility,” and exact model labels unless evidence exists.

## Accessibility

Keyboard reachable; labels on inputs; semantic heading hierarchy; chart alternatives in table form; color not sole encoding; reduced motion; adequate contrast; responsive down to mobile width. Include loading, empty, partial, error and permission-denied states.
