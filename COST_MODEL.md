# Cost model — free-first, not free-guaranteed

## Cost principle

Do not add SaaS infrastructure until the local CLI has proven user value. Use open-source libraries and local execution first. Free quotas may change, and a free tier is not a cost guarantee.

## Candidate provider cost drivers

| Component | Cost driver | Current research note |
|---|---|---|
| Google Antigravity | Product plan/usage eligibility | Current account access and quotas are user/account-specific; do not assume free or perpetual access. |
| Hostinger Business | Renewal price, storage, resource limits, add-ons | Exact current account entitlement not verified. Check account dashboard/contract, especially whether app runtime and API deployment are included. |
| Cloudflare Workers | Requests, CPU, plan | Current docs list a Free tier request cap and different CPU allowance; paid pricing/limits may vary. Verify account billing before deploy. |
| Cloudflare D1 | Rows read/written, storage, number of DBs, per-DB capacity | D1 docs show separate free/paid billing and a 10 GB per-DB upper limit; each database is single-threaded. Benchmark before selecting for sustained high-volume event ingest. |
| Cloudflare R2 | Storage, operations, egress rules | Add only if reports/artifacts need durable object storage. Set lifecycle rules. |
| Cloudflare Queues | Message operations, retention, consumer settings | Introduce only after asynchronous backlog or retry requirements justify it. |
| Auth provider | MAU, email/SMS, enterprise features | Not needed for local MVP. Compare total cost and lock-in at time of selection. |
| Email | Send volume, domains, reputation | Not needed for MVP; use test recipient allowlist in future. |
| Dodo Payments | Transaction/platform fees, tax/compliance and country-specific availability | Verify current fee schedule, supported country, settlement terms, tax responsibility and legal account requirements before launch. |
| Observability | Event volume, retention, seats | Start with structured logs and provider dashboards; add third-party only on measurable need. |

## Monthly budget worksheet

Fill this only with current quotes/account dashboards:

| Item | Free allowance / price source | Forecast use | Expected monthly cost | Owner approval |
|---|---|---:|---:|---|
| Domain renewal | Account invoice | | | |
| Hostinger | Current plan invoice | | | |
| Workers | Current Cloudflare calculator | | | |
| D1 | Rows/storage/DB count estimate | | | |
| R2 / Queues | Usage estimate | | | |
| Email/auth/monitoring | Current provider pricing | | | |
| Payment provider | Signed pricing terms | | | |

## Cost guardrails

- No production account connection during MVP.
- Set provider spending limits and billing alerts before enabling paid services.
- Use rate limits and quotas at the app layer, not only provider quotas.
- Cost per tenant/site/import should be measured before public plans are priced.
- Never imply users can run unlimited scans for free.
