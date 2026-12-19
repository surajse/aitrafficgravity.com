# AITrafficGravity — production design pack

**Project:** `aitrafficgravity.com`  
**Pack date:** 19 December 2026  
**Status:** Design and implementation blueprint; not deployed software, not a guarantee of revenue, zero defects, or product-market fit.

## Strategic decision

Build this as a **CLI-first website observability product**, not as three simultaneous products. Start with reproducible website audits and safe import/analysis of customer-authorized server/CDN logs. Add a thin hosted dashboard only after the data model and evidence model are proven. Add AXP publishing and an MCP gateway as separate, opt-in modules after customers demonstrate they need them.

### Product sequence

1. **Gravity Audit CLI (v0.1):** bounded, read-only public-site audit; actionable, reproducible findings in Markdown/JSON.
2. **Telemetry import (v0.2):** customer-authorized access-log/CDN-log import; transparent classification of observed requests; no claim that a request proves training or citation.
3. **Hosted dashboard (v0.3):** multi-site reports, aggregation, exports, and evidence provenance.
4. **AXP content endpoints (v0.4):** customer-controlled canonical Markdown/JSON representations with source URL, content hash, updated time, and robots/access policy notes.
5. **Read-only MCP gateway (v0.5):** authenticated, narrowly scoped tools for retrieving a customer's own reports and metrics. Write tools are later and separately approved.

## What's in this pack

- Product strategy, PRD, TRD, MVP, architecture, data model, API draft, OpenAPI notes.
- Current MCP provider catalogue and a safe Antigravity example configuration.
- Competitor landscape and sourced market observations.
- 300 question-and-answer discovery/risk prompts, including unconventional “atrangi” scenarios.
- Antigravity `continue` workflow, agent system prompt, `AGENTS.md`, task backlog and durable project-state templates.
- Security threat model, quality gates, test strategy, deployment runbook, cost model, roadmap, customer discovery, governance and sources.

## How to use this pack

1. Create a **private local Git repository first**. Do not publish secrets or connect production accounts at the beginning.
2. Copy the pack into the repository root, preserving the `.agents/` folder.
3. Open that folder in Google Antigravity. The documentation is for Google Antigravity; verify the exact installed app/build version in your account rather than assuming a version label from a prompt. Read `AGENTS.md`, then send the one-time bootstrap prompt in `prompts/INITIAL_BUILD_PROMPT.md`.
4. After the agent completes one safe task and updates `CONTINUE.md`, type only `continue` to resume the next task.
5. Keep the `continue` workflow's explicit approval gates. The word `continue` is not permission for production deploys, DNS changes, spending, real billing, deleting data, sending live emails, or changing account permissions.
6. Run all tests yourself before approving a release. AI agents can help fix bugs but cannot prove that no bugs remain.

## Evidence labels

- **Verified fact:** supported by a cited primary source as checked on 19 December 2026.
- **Recommendation:** a reasoned design choice, not a provider guarantee.
- **Hypothesis:** requires customer or technical validation.
- **Unknown:** not established by the sources reviewed; do not invent it.
- **Human decision:** an account, legal, budget, product, or irreversible choice for the project owner.

## Important product-truth rules

- A User-Agent string is self-declared and spoofable. It is a clue, not proof of bot identity, company, model, or task.
- A crawler request proves only that a request was observed by the relevant log source. It does not prove that a model ingested the page, used it in an answer, or cited it.
- Track three separate evidence families: **crawler/request observations**, **human referral/landing visits**, and **sampled answer/citation observations**. Never merge them into one “AI visibility score” without showing how each was measured.
- Browser JavaScript is not a reliable primary sensor for crawlers that do not execute scripts. Server/CDN logs are the preferred source when available.
- `robots.txt` communicates crawler preferences; it is not authentication, access control, or a security boundary.
- Start without billing, email sending, production deployment, or broad MCP write access.

## First milestone

The first code milestone is complete only when a user can run a bounded audit against a local fixture and a permitted public URL, obtain deterministic JSON and Markdown, and pass unit, integration, security, and CLI smoke tests. This is a deliberately small proof of usefulness, not a claim to solve AI search visibility.

## Sources

See `SOURCES.md` for primary source links, the dates checked, and the claims each source supports.
