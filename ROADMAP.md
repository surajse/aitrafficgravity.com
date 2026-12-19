# Roadmap and phase gates

## Phase 0 — discovery and foundations
- Validate who has the problem and what evidence they already have.
- Pick initial ICP and log formats from real samples.
- Create private repository, agent rules, CI and local fixtures.
- Gate: user interviews and approved technical decision record.

## Phase 1 — CLI audit (v0.1)
- URL safety, bounded fetch, HTML parsing, audit rules, JSON/Markdown output.
- Gate: security tests and five pilot users complete a valuable task.

## Phase 2 — log import and classification (v0.2)
- Two supported access-log parsers, provenance model, UA-only cautious taxonomy.
- Gate: real authorized samples from multiple users; import quality metrics acceptable.

## Phase 3 — hosted read-only analytics (v0.3)
- Auth, site ownership verification, ingestion/import API, dashboard, export, retention.
- Gate: tenant isolation/security audit; clear ongoing cost model; repeat usage.

## Phase 4 — AXP (v0.4)
- Canonical content representation; source hash and transform provenance; opt-in publication.
- Gate: user test demonstrates agent-client usability and no harmful content divergence/cloaking.

## Phase 5 — read-only MCP gateway (v0.5)
- Narrow tools over the same authorized service layer; protocol conformance.
- Gate: concrete agent workflows require MCP rather than simple REST/CLI; security review passes.

## Phase 6 — commercial and ecosystem (v1+)
- Billing, teams, retention tiers, agency workflows, more adapters, supported hosting options.
- Gate: actual willingness-to-pay and legal/account readiness. Do not build billing merely because a payment MCP exists.

## Deferred unless evidence changes
Vector search, custom model training, prompt/citation tracking at internet scale, arbitrary web proxy, automated content generation, agent write tools, Kubernetes/microservices, enterprise SSO, mobile apps.
