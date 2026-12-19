# Competitor and adjacent-product analysis

**Research date:** 19 December 2026. Public claims below are company/provider announcements unless otherwise stated. Feature matrices are directional; verify current plan details before quoting them in sales material.

## Landscape

| Product/company | Category | Publicly supported observation | Strategic implication |
|---|---|---|---|
| Peec AI | AI search / brand visibility analytics | Peec's 2 Nov 2026 announcement says it exceeded $20M ARR and 4,000+ customers. This is a company-announced ARR metric, not audited financial statements or reported monthly revenue. | There is commercial demand for AI search analytics, but a funded specialist is not competed with by copying its dashboard. Focus on transparent raw evidence and open integrations. |
| Profound | Enterprise AI visibility platform | Company announcement on 15 Sep 2026 says it raised $180M Series D at a $1.8B valuation. Valuation/funding is not revenue. | Enterprise buyers and investment interest exist; competing head-on on enterprise breadth is not an MVP strategy. |
| Scrunch / Sitecore | AI experience / discovery optimization | Sitecore announced acquisition of Scrunch on 3 Jun 2026. That confirms acquisition, not any unverified historical customer count. | Enterprise content experience and AEO optimization are adjacent; integration into broader CX stacks may increase competition. |
| OtterlyAI | AI search monitoring | Exact current feature scope, pricing and user count were not independently established in this source pass. | Keep in watchlist; do not repeat the old report's 40,000-user claim without a primary source. |
| Cloudflare AI Crawl Control | Infrastructure crawler visibility/control | Cloudflare docs say it provides AI-service crawler visibility, access controls and robots.txt compliance monitoring; available across plan tiers per current docs. | Strong adjacent/substitute for customers already on Cloudflare. AITrafficGravity must be cross-host, exportable, and useful for non-Cloudflare log sources. |
| Ahrefs / Semrush | SEO platforms with AI-related features | Exact current package, pricing and coverage were not exhaustively verified here. | Strong distribution and SEO incumbency; don't claim feature gaps without current plan-by-plan analysis. |
| Open-source crawlers/audit tools | Technical crawl and SEO audits | Existing open-source tools prove the CLI idea is not novel by itself. | The specific differentiation must be event provenance, safe imports, confidence-aware bot classification and a consistent data model.

## Public revenue / valuation discipline

- **Peec AI:** company-announced $20M+ ARR on 2 Nov 2026. Do not call this “$20M MRR.” ARR is an annualized recurring-revenue measure; even ARR divided by 12 is only implied monthly run-rate arithmetic, not reported MRR.
- **Profound:** $1.8B valuation and $180M Series D announced 15 Sep 2026. Neither figure is revenue.
- **Scrunch:** acquisition by Sitecore announced 3 Jun 2026; acquisition price/revenue not established in the cited announcement.
- **OtterlyAI and all other private firms:** revenue/MRR not verified in this pass; mark **undisclosed / not established**.

## Feature comparison to validate in a structured teardown

Before positioning or pricing, create a dated comparison with direct product trials or current vendor docs for: prompts/models monitored; geography/language; source/citation evidence; crawler logs; bot authenticity method; log import support; API/export; content optimization; competitor comparison; team/agency workflow; data retention; privacy; self-hosting; open-source license; pricing and quotas.

Do not fill cells from guesses. Use `unknown` until verified. Record plan tier, date, source URL, and whether a claim is vendor marketing or tested behavior.

## AITrafficGravity's credible wedge

1. A portable, self-hostable CLI rather than only a closed dashboard.
2. Source-record traceability, parser versions and confidence explanations.
3. Separate measurements for crawlers, referrals and observed answers/citations.
4. Cross-host log adapters and exports.
5. AXP/MCP modules only as open protocols with customer-controlled permissions.

## Risks

- Cloudflare's built-in tooling may satisfy customers on that platform at lower marginal cost.
- AI visibility category features may commoditize or consolidate into SEO suites.
- “Crawled by AI” is not the same as “recommended by AI”; customers may not pay for low-level log counts alone.
- The open-source CLI may acquire users without generating SaaS conversion. Validate the conversion path before adding paid-only complexity.
