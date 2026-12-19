# Review of the uploaded AITrafficGravity report

This note reviews the uploaded `deep-research-report (2).md` and identifies issues that should not be carried into implementation.

## What the original report usefully established

- The product vision combined CLI audit, telemetry, dashboard/API, future AXP and future MCP.
- It recognized the importance of an iterative task workflow and state files.
- It identified potential competitors and developer distribution channels.
- It requested a free-first stack and a conservative MVP.

## Corrections required before implementation

1. **Question count:** the uploaded report contains 200 Q&As, not 300. This pack provides 300 separately numbered discovery questions with answers and validation actions.
2. **ZIP status:** the uploaded report's ZIP section is a proposed manifest and file list, not proof that an archive was generated. This design pack is archived separately and verified by listing and checksum.
3. **Telemetry source:** a browser JavaScript snippet is not a reliable primary crawler sensor because many crawlers do not run page JavaScript. Use customer-authorized server/CDN logs first; browser telemetry measures a different population.
4. **Identity:** User-Agent is self-declared and can be spoofed. Do not call a UA pattern “verified GPT/Claude/model traffic.” Label it as an unverified pattern unless corroborated by a current authoritative method.
5. **Outcome inference:** a request log does not establish that a model ingested, trained on, remembered, used or cited the page. Keep crawler observations, referral visits and sampled answer/citation observations separate.
6. **Cloudflare runtime:** “Workers (Node 24)” is an inaccurate runtime description. Workers use `workerd` and a documented subset/compatibility layer for Node.js APIs. Pin a compatibility date and run target-runtime tests.
7. **D1 limits:** the old report's “5 GB per database” formulation is misleading. Current docs describe a 10 GB maximum per D1 database, with separate account/plan quota and usage pricing. Each database is single-threaded; evaluate workload shape and consider aggregates/retention or another store for large event history.
8. **robots.txt:** it is a crawler directive, not authentication, privacy enforcement or access control.
9. **CORS:** CORS is a browser cross-origin control, not authentication or authorization for REST/MCP tools.
10. **Uptime/scaling:** do not promise 100% uptime, unlimited scaling, or “elastic” performance without an explicit SLA and measurement. Model runtime, DB, queue and provider limits.
11. **MCP configuration:** Antigravity's current workspace config is `.agents/mcp_config.json`; remote servers use Streamable HTTP and `serverUrl`. Provider capabilities and endpoints need separate verification.
12. **Hostinger plan:** the owner's exact Business plan capabilities are not established by the public report. Verify the contract/dashboard before designing deployment around persistent processes or app runtime.
13. **Authentication:** do not implement password hashing, JWT issuance, OAuth/session management from a short AI prompt. Use a maintained library/identity provider after current compatibility and security checks.
14. **Billing:** do not add Dodo or real payment actions to MVP. First validate paying demand, legal/payment eligibility, fees and tax/account requirements; use sandbox/test mode later.
15. **Competitor metrics:** use company announcements carefully. Peec's $20M+ ARR claim is company-announced ARR, not reported MRR. Profound's $1.8B valuation is not revenue. Scrunch's acquisition is confirmed; acquisition price and unverified customer count are not.
16. **Continue approvals:** typing `continue` cannot authorize production deploy, DNS changes, live payments, external messages, destructive data actions or permission changes. These need separate scoped approval.
17. **Bug claims:** no coding agent can honestly guarantee zero bugs. Require reproducible defect records, regression tests, risk-based release blockers and explicit residual-risk reporting.

## What remains hypotheses

The chosen ICP, willingness-to-pay, pricing, market size, free-to-paid conversion, open-source moat, and utility of AXP/MCP must be validated. None is established merely by this blueprint.
