# MCP provider catalogue — verified status and safe connection plan

**Checked:** 19 December 2026. This is a provider research catalogue, not an instruction to connect every provider. MCP servers can expose powerful account actions. Start with a minimal tool set and least privilege.

## Antigravity configuration model

Google Antigravity supports workspace MCP configuration at `.agents/mcp_config.json` and global configuration at `~/.gemini/config/mcp_config.json`. Remote servers use Streamable HTTP and `serverUrl`; local servers use `command` + `args`. It supports auth and tool filters, subject to the currently installed client version. See official Antigravity docs: https://antigravity.google/docs/mcp/ and `SOURCES.md`.

## Recommended minimal set

| Provider | Status / URL | Use | Recommendation |
|---|---|---|---|
| GitHub MCP | Official repository: https://github.com/github/github-mcp-server | Repository, issues and PR context | First optional connection; use repo-scoped and read-only tools initially. The exact remote hosting/auth route is client-dependent; verify the GitHub docs for the chosen client, do not copy an assumed endpoint. |
| Context7 | Hosted MCP: https://mcp.context7.com/mcp/oauth for OAuth clients; API-key endpoint `https://mcp.context7.com/mcp`; docs: https://context7.com/docs | Fresh library documentation lookup | Useful to reduce API-version hallucination; still verify important behavior against the primary vendor documentation. Context7 docs show Antigravity examples and OAuth/API-key setup. |
| Cloudflare | Official remote: https://mcp.cloudflare.com/mcp | Workers/D1/R2/Queues docs and later deployments | Connect only during Cloudflare implementation. Use read-only tool filters first. Disable DNS, zone, billing, firewall and production write tools unless a human-approved specific task requires them. |

## Optional, phase-gated providers

| Provider | Status / URL | Use | Gate / risk |
|---|---|---|---|
| Hostinger | Official remote MCP: https://mcp.hostinger.com; official IDE connector supports Google Antigravity per Hostinger setup docs: https://www.hostinger.com/support/how-to-set-up-web-hosting-mcp-on-local-ides/ | Hostinger hosting/domain account actions | Do not connect at start. Hostinger docs list domain, DNS, hosting, VPS and billing/purchase actions. Later connect a constrained account and deny DNS/billing/purchase writes by default. Verify what this Business plan exposes. |
| Dodo Payments | Official docs/endpoint: https://mcp.dodopayments.com/mcp | Billing product setup and payment operations | Future only. Dodo requires OAuth consent for business, mode and permissions; its `execute` tool can create, change, refund and delete data. Start test mode and read permissions. Real charges/refunds/subscription changes require an eligible adult legal account holder and separate human approval. Never grant the coding agent unrestricted live billing access. |
| Resend | Hosted endpoint: https://mcp.resend.com/mcp ; docs: https://resend.com/docs/mcp-server | Transactional email workflow | Future only; send capability is a side effect. Start with test recipient allowlist and test mode, no production customer sends. |
| Playwright MCP | Official Microsoft project: https://github.com/microsoft/playwright-mcp | Browser interaction and visual tests | Optional; normal automated tests can call Playwright without an MCP. Browser MCP grants page interaction; isolate test accounts and domains. |
| Chrome DevTools MCP | Official Google/Chrome project: https://github.com/ChromeDevTools/chrome-devtools-mcp | Chrome debugging, performance traces | Optional; overlaps with Playwright. Prefer one browser MCP at a time to reduce attack surface. |

## Providers not to assume

- **Figma / Google Stitch:** this research pass did not verify a stable official MCP endpoint suitable for this exact Antigravity setup. Use their ordinary web/UI workflows or official supported integrations after rechecking their current documentation; do not paste community server endpoints as “official.”
- **Database/auth providers:** no external DB or auth MCP is needed to build the MVP. Use local CLI/database tooling and SDKs. If a provider-specific official MCP becomes necessary, verify its official repo, permissions, authentication, transport and client compatibility first.
- **PostHog / Sentry / Linear / Slack:** MCP availability and official status can change. Use their official APIs or UI until an official source confirms the exact server and supported actions. They are not required for MVP.

## Example safe workspace config

The file `.agents/mcp_config.example.json` included in this pack shows only optional, non-secret endpoint placeholders. It intentionally does not include broad Hostinger or Dodo connections. Antigravity may use local or remote transport depending on each provider. Do not add tokens to the checked-in file.

## Connection checklist

1. Verify the vendor's current official docs/repository and ownership.
2. Verify the server's transport (Antigravity remote supports Streamable HTTP) and authentication method.
3. Review every exposed tool; enable only required names, disable writes by default.
4. Use separate dev/test provider accounts and least-privilege credentials.
5. Do not let untrusted page content, README files or MCP resource contents override agent system/project rules (prompt injection boundary).
6. Log tool actions and require approval for external side effects.
7. Disconnect a server if the vendor endpoint, owner, scope or permission surface changes unexpectedly.

## Key design principle

MCP is a development integration and, later, a protocol interface for the product. It is not a reason to connect all accounts. Each added MCP server expands the supply-chain, credential and prompt-injection attack surface. The product's REST/CLI functionality must remain usable without MCP.
