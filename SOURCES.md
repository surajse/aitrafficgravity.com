# Sources and verification ledger

**Checked date:** 19 December 2026. Prefer these primary documentation sources over copied snippets. Provider pages can change; re-check before implementation or external publication.

## Official technical documentation

1. **Google Antigravity MCP** — https://antigravity.google/docs/mcp/ — workspace/global config paths, Streamable HTTP remote transport, `serverUrl`, local stdio and config examples. Checked 19 Dec 2026.
2. **Cloudflare Workers limits** — https://developers.cloudflare.com/workers/platform/limits/ — request/CPU/memory and account plan limits. The current page is dated 17 Dec 2026. Limits can change and must be rechecked before deployment.
3. **Cloudflare Workers compatibility flags** — https://developers.cloudflare.com/workers/configuration/compatibility-flags/ — Node compatibility behavior by compatibility date; Workers remains a workerd runtime, not a Node server. Checked 19 Dec 2026.
4. **Cloudflare Node compatibility changelog** — https://developers.cloudflare.com/changelog/post/2026-08-04-nodejs-compat-default/ — default behavior for compatibility dates from 4 Aug 2026.
5. **Cloudflare D1 limits** — https://developers.cloudflare.com/d1/platform/limits/ — 10 GB per database and single-threaded-per-database query processing in current docs. Checked 19 Dec 2026.
6. **Cloudflare D1 pricing** — https://developers.cloudflare.com/d1/platform/pricing/ — rows read/written, storage and DB-count billing. Checked 19 Dec 2026.
7. **Cloudflare AI Crawl Control** — https://developers.cloudflare.com/ai-crawl-control/ — crawler visibility, access controls and robots.txt compliance monitoring; current docs say available on all plans. Checked 19 Dec 2026.
8. **OpenAI Crawlers** — https://developers.openai.com/api/docs/bots — separates `OAI-SearchBot` and `GPTBot` purposes; a crawler's function should not be collapsed into a generic “GPT visit.” Checked 19 Dec 2026.
9. **Google robots.txt guidance** — https://developers.google.com/search/docs/crawling-indexing/robots/intro — robots.txt is not a security mechanism. Checked 19 Dec 2026.
10. **Cloudflare Workers Vitest integration** — https://developers.cloudflare.com/workers/testing/vitest-integration/ — current testing approach for Workers runtime bindings; verify package compatibility when implementing.
11. **Cloudflare D1 migrations** — https://developers.cloudflare.com/d1/reference/migrations/ — versioned migration guidance.
12. **Context7 docs** — https://context7.com/docs/resources/all-clients — lists Antigravity setup, OAuth endpoint `/mcp/oauth`, and API-key endpoint `/mcp`. Checked 19 Dec 2026.
13. **GitHub MCP server** — https://github.com/github/github-mcp-server — official repository; client/hosted connection behavior depends on the GitHub and Antigravity setup.
14. **Cloudflare MCP docs** — https://developers.cloudflare.com/agents/model-context-protocol/mcp-servers-for-cloudflare/ — official remote MCP endpoint and feature scope.
15. **Hostinger MCP** — https://mcp.hostinger.com and https://www.hostinger.com/support/how-to-set-up-web-hosting-mcp-on-local-ides/ — official remote MCP and IDE Connector setup; page states Antigravity support and lists high-impact domain/DNS/hosting/VPS/billing/purchase actions. Verify this account's plan and permissions before connecting.
16. **Dodo Payments MCP** — https://mcp.dodopayments.com/ — official Streamable HTTP endpoint; OAuth consent scopes business, mode and permissions. The execute tool can create/change/refund/delete records; test mode and read permissions first.
17. **Resend MCP server** — https://resend.com/docs/mcp-server and https://mcp.resend.com/mcp — official remote MCP server; sending messages is a side effect.
18. **Playwright MCP** — https://github.com/microsoft/playwright-mcp — official Microsoft repository.
19. **Chrome DevTools MCP** — https://github.com/ChromeDevTools/chrome-devtools-mcp — Chrome DevTools agent integration; optional and overlapping with Playwright.
20. **MCP specification** — https://modelcontextprotocol.io/specification/2026-07-28 — versioned specification; verify currently supported protocol version during implementation.
21. **NGINX `ngx_http_log_module` (`log_format combined`)** — https://nginx.org/en/docs/http/ngx_http_log_module.html — official predefined `combined` access-log format (`$remote_addr - $remote_user [$time_local] "$request" $status $body_bytes_sent "$http_referer" "$http_user_agent"`), `escape=default|json|none` behavior, and `http` context. Checked via search summary 19 Dec 2026 (`T021`). Does not verify any specific pilot customer's custom nginx `log_format`.
22. **Cloudflare Logpush `http_requests` fields & timestamp formats** — https://developers.cloudflare.com/logs/reference/log-fields/zone/http_requests/ and Logpush `output_options.timestamp_format` (`rfc3339`, `rfc3339ms`, `rfc3339ns`, `unix`, `unixnano`; API default `unixnano`, dashboard default `rfc3339`). Field names `ClientIP`, `ClientRequestMethod`, `ClientRequestURI`, `ClientRequestReferer`, `ClientRequestUserAgent`, `EdgeResponseStatus`, `EdgeResponseBytes`, and `EdgeStartTimestamp` checked via search summary 19 Dec 2026 (`T022`). Does not verify any specific customer's enabled `field_names` or Instant Logs export configuration.
23. **OpenAI Crawlers (`GPTBot`, `OAI-SearchBot`, `ChatGPT-User`, `OAI-AdsBot`)** — https://developers.openai.com/api/docs/bots — separate crawler roles and published IP-range JSON URLs (`gptbot.json`, `searchbot.json`, `chatgpt-user.json`). Checked via search summary 19 Dec 2026 (`T023`). UA-only matches remain unverified (`ADR-003`).
24. **Anthropic Crawlers (`ClaudeBot`, `Claude-SearchBot`, `Claude-User`)** — https://support.anthropic.com (redirected to official `claude.com` support article) — separates model-training (`ClaudeBot`), search-indexing (`Claude-SearchBot`), and user-initiated (`Claude-User`) agents. Checked via search summary 19 Dec 2026 (`T023`). UA-only matches remain unverified (`ADR-003`).
25. **Google `Google-Extended` & common crawlers (`Googlebot`, `GoogleOther`)** — https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers and Google-Extended documentation — confirms `Google-Extended` is a `robots.txt` product token only and has **no** separate HTTP User-Agent string; intentionally excluded from `UA_PATTERN_CATALOG`. Checked via search summary 19 Dec 2026 (`T023`).
26. **Cloudflare Workers & D1 limits/pricing + `@cloudflare/vitest-plugin`** — https://developers.cloudflare.com/workers/platform/limits/, https://developers.cloudflare.com/d1/platform/limits/, https://developers.cloudflare.com/d1/platform/pricing/, and https://developers.cloudflare.com/workers/testing/vitest-integration/write-your-first-test/. Verified via search summary 19 Dec 2026 (`T030`): Workers Free (10 ms CPU, 128 MB RAM, 100K req/day, 50 subrequests); Workers Paid ($5/mo base, 128 MB RAM, 10M req/mo); D1 Free (500 MB/DB, 5M reads/day, 100K writes/day, 10 DBs); D1 Paid (10 GB/DB max, single-threaded SQLite per DB, 25B reads/mo, 50M writes/mo, 5 GB included, billed on rows **scanned**); Vitest plugin package renamed to `@cloudflare/vitest-plugin` (previously `@cloudflare/vitest-pool-workers`). Pricing/quotas change over time; re-verify before any paid plan or production deploy.
27. **MCP Streamable HTTP (`2026-07-28`) & `@modelcontextprotocol/sdk@1.32.3`** — https://modelcontextprotocol.io/specification/2026-07-28 and `npm.cmd view @modelcontextprotocol/sdk` (checked 19 Dec 2026, `T050`): MIT license, `node >=18`, peerDeps `zod: "^3.25 || ^4.0"` and `@cfworker/json-schema: "^4.1.1"`. The `2026-07-28` Streamable HTTP revision is fully stateless on a single `POST /mcp` endpoint (removed `Mcp-Session-Id` sessions and GET stream endpoint) and requires `Origin` header validation (`403`) + `127.0.0.1` binding for local servers. Antigravity connects via `serverUrl` (no `httpUrl`/`sseUrl`).

## Market / competitor announcements

21. **Peec AI company announcement** — https://www.globenewswire.com/news-release/2026/11/02/3393511/0/en/peec-ai-doubles-revenue-in-six-months-to-hit-20m-arr.html — published 2 Nov 2026, company-announced $20M+ ARR and 4,000+ customers. ARR is not reported MRR; this is a company press statement, not an independent audit.
22. **Profound Series D announcement** — https://www.tryprofound.com/newsroom/profound-raises-usd180m-series-d-at-usd1-8b-valuation-to-build-the-ai-platform-for-marketing-teams — published 15 Sep 2026, company announcement of $180M Series D and $1.8B valuation. Funding/valuation is not revenue.
23. **Sitecore acquisition announcement** — https://www.sitecore.com/company/newsroom/press-releases/2026/06/sitecore-acquires-scrunch-to-help-brands-influence-discovery--and-buying-decisions — published 3 Jun 2026; confirms acquisition of Scrunch. Does not verify any customer-count/revenue claim not stated in the announcement.
24. **Scrunch announcement** — https://scrunch.com/blog/scrunch-is-now-a-sitecore-company — published 3 Jun 2026, company description of ongoing operations after acquisition.

## Claims intentionally excluded / unknown

- OtterlyAI “40,000 users” was not established by a primary source in this pass; not repeated as fact.
- Profound revenue/MRR is not provided by the cited funding announcement; mark undisclosed.
- Scrunch acquisition price/revenue and historical “500+ clients” are not established by the cited acquisition source; mark unknown.
- Exact Ahrefs/Semrush plan-level AI feature coverage and pricing were not comprehensively re-checked; do not state them as current without plan-specific verification.
- Exact Hostinger Business account entitlements are not known from public docs; confirm from the owner's current account/contract.
- Exact Dodo fees, India eligibility, settlement/tax responsibility, free quotas and legal account eligibility must be checked directly before any live billing decision.

## Citation standard for future documents

For every time-sensitive claim record: source URL, publication/update date, event date (if different), accessed date, what the source proves, what it does not prove, and whether it is vendor/company-reported or independently verified. Never use fundraising valuation as revenue or divide ARR by 12 and label it reported MRR.
