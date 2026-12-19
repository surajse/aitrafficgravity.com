# MCP configuration notes

- Rename/copy this file to `.agents/mcp_config.json` only after reading the current Google Antigravity configuration documentation.
- Do not copy OAuth tokens or bearer tokens into this repository.
- Cloudflare is disabled in the example because it is not required for local MVP.
- Add only one provider at a time, review its tool list and allowlist only required read-only tools.
- Hostinger, Dodo Payments and Resend are intentionally omitted from the default config because their tools may control domains/hosting, financial actions or outbound messages.
- Current Antigravity docs: https://antigravity.google/docs/mcp/ .
