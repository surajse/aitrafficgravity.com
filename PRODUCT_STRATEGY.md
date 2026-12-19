# Product strategy

## Thesis

Website teams increasingly need to understand how automated systems access public content and whether their sites are easy for machines to parse. That creates a plausible market for **evidence-based website agent observability**, but it does not prove that every SMB will pay for a broad “AXP” platform. The first job is to turn logs and web structure into trustworthy, actionable evidence.

## Wedge and non-goals

**Wedge:** a portable audit CLI plus a safe log-import/classification workflow. It should work without an account and without a paid AI model API.

**Not the first product:** an all-in-one dashboard, live browser tracker claiming to identify all AI crawlers, automatic content rewriting, a generic agent proxy, or a full payment-enabled SaaS.

## Initial ICP hypotheses

1. Technical SEO consultants/agencies managing several client websites.
2. Developer-led SaaS teams with access to CDN/server logs.
3. Publishers who need a transparent record of crawler access and robots policy compliance.

Do not assume these segments are buyers. Interview at least 15 people across two segments before building premium analytics. The initial buyer, daily user, approver, and data owner may be different people.

## Jobs to be done

- “When I need to understand automated access to my website, show me what the logs actually prove and what they do not prove.”
- “When I need to fix machine-readability problems, produce a reproducible report my developer can act on.”
- “When I manage many sites, help me compare signals without mixing crawler requests, referral visits, and answer citations.”

## Positioning

**Working positioning:** “Open-source observability for how automated agents access and interpret your public website.”

Avoid statements such as “guarantee citations,” “get recommended by ChatGPT,” “know what models have learned,” or “identify every AI bot.” They are not measurable promises.

## Product principles

1. Evidence before scoring; show raw source, timestamp, method, and confidence.
2. Useful without vendor lock-in: export JSON/CSV/Markdown.
3. Local-first for audit CLI; cloud dashboard is optional.
4. Conservative crawling with explicit limits and SSRF protection.
5. Explainable classification and visible uncertainty.
6. Human-controlled publication, billing, account permissions and deployment.
7. Build only when an observed customer job justifies it.

## Validation gates

- **Problem gate:** 10+ interviews reveal repeated, recent problems with workarounds and a clear owner.
- **Value gate:** at least five pilot users run the CLI against real authorized sites and use the report to make a change.
- **Telemetry gate:** two independent log formats are imported correctly; every displayed event can be traced to a source record.
- **Retention gate:** pilots return to review new observations in a second period, not only because the founder asks.
- **Willingness-to-pay gate:** obtain explicit price feedback and at least three credible paid-pilot commitments before implementing billing.

## Competitive reality

This is not an empty market. AI visibility analytics, SEO suites, web infrastructure providers and site crawlers overlap with parts of the concept. The differentiator cannot be “we have a dashboard.” It must be open, portable evidence collection, transparent confidence, clean exports, and a developer workflow that customers actually prefer. See `COMPETITOR_ANALYSIS.md`.

## Business model hypotheses

- Open-source CLI and self-hosted collector remain genuinely useful.
- Hosted SaaS may charge for team collaboration, retention, multi-site operations, scheduled imports, audit history, access control, exports and support.
- Paid gateway usage is a later hypothesis. Do not charge for generic MCP access until there is demonstrated usage and operational cost.
- Prices in this pack are intentionally not asserted as market facts. Run customer discovery and provider-cost modelling first.

## Moat hypotheses

Potential defensibility comes from high-quality labeled event provenance, reliable import adapters, ecosystem integrations, trusted open governance, and customer workflow embedment. None is a moat merely because it appears in a roadmap. Data aggregation must be opt-in, privacy-conscious, and never presented as universal ground truth.
