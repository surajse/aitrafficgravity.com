import { describe, expect, it } from "vitest";
import {
  TELEMETRY_SCHEMA_VERSION,
  UA_UNVERIFIED_LIMITATION,
  type ImportBatch,
  type RequestObservation,
} from "@aitrafficgravity/schemas";
import type { MembershipRecord, Principal } from "../src/authz.js";
import { createApiApp } from "../src/index.js";
import { MCP_PROTOCOL_VERSION } from "../src/mcp.js";
import {
  SiteAndImportService,
  type ApiDataStore,
  type ManagedSiteRecord,
  type StoredAuditRecord,
} from "../src/service.js";

const SHA256_SAMPLE = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function createMcpHarness(rateLimiter?: (p: Principal) => boolean) {
  const sites = new Map<string, ManagedSiteRecord>([
    [
      "site_a",
      {
        id: "site_a",
        workspaceId: "ws_a",
        canonicalHost: "example.com",
        displayName: "Site A",
        status: "active",
        verificationStatus: "verified",
        verificationToken: "atg-verify-a",
        retentionDays: 30,
        createdAt: "2026-12-19T10:00:00Z",
      },
    ],
    [
      "site_b",
      {
        id: "site_b",
        workspaceId: "ws_b",
        canonicalHost: "example.org",
        displayName: "Site B",
        status: "active",
        verificationStatus: "verified",
        verificationToken: "atg-verify-b",
        retentionDays: 30,
        createdAt: "2026-12-19T10:00:00Z",
      },
    ],
  ]);

  const memberships = new Map<string, MembershipRecord>([
    ["ws_a:user_a", { workspaceId: "ws_a", userId: "user_a", role: "viewer" }],
    ["ws_b:user_b", { workspaceId: "ws_b", userId: "user_b", role: "owner" }],
  ]);

  const batches = new Map<string, ImportBatch>();
  const observations: RequestObservation[] = [
    {
      schemaVersion: TELEMETRY_SCHEMA_VERSION,
      id: "obs_1",
      siteId: "site_a",
      importBatchId: "batch_a",
      evidenceCategory: "crawler_request",
      observedAt: "2026-12-19T12:00:00.000Z",
      method: "GET",
      normalizedPath: "/docs",
      statusCode: 200,
      userAgentClaim: "GPTBot/1.4",
      refererHost: null,
      bytesSent: 100,
      classification: "known_ua_pattern_unverified",
      confidence: "low",
      evidenceType: "user_agent_string",
      rulesetVersion: "ua-rules-1.0.0",
      matchedSignals: ["ua_pattern:openai.gptbot:role=model_training"],
      limitations: [UA_UNVERIFIED_LIMITATION],
      sourceRecordFingerprint: SHA256_SAMPLE,
    },
  ];
  const audits = new Map<string, StoredAuditRecord>();

  const store: ApiDataStore = {
    findSiteById: (id) => Promise.resolve(sites.get(id) ?? null),
    findMembership: (ws, u) => Promise.resolve(memberships.get(`${ws}:${u}`) ?? null),
    createSite: () => Promise.resolve(),
    updateSiteVerification: () => Promise.resolve(),
    findBatchById: (id) => Promise.resolve(batches.get(id) ?? null),
    findBatchByIdempotencyKey: () => Promise.resolve(null),
    createImportBatch: () => Promise.resolve(),
    updateImportBatch: () => Promise.resolve(),
    listObservationsBySite: (siteId) =>
      Promise.resolve(observations.filter((o) => o.siteId === siteId)),
    countSampledAnswerObservationsBySite: () => Promise.resolve(1),
    findAuditById: (siteId, auditId) => {
      const rec = audits.get(auditId);
      return Promise.resolve(rec && rec.siteId === siteId ? rec : null);
    },
    listSitesForUser: (userId) => {
      const out: ManagedSiteRecord[] = [];
      for (const s of sites.values()) {
        if (memberships.has(`${s.workspaceId}:${userId}`)) {
          out.push(s);
        }
      }
      return Promise.resolve(out);
    },
  };

  const service = new SiteAndImportService({
    store,
    ownershipVerifier: { verifyDnsTxt: () => Promise.resolve(true) },
  });

  const api = createApiApp({
    service,
    resolvePrincipal: (req) => {
      const u = req.headers.get("x-test-user");
      return Promise.resolve(u !== null ? { userId: u } : null);
    },
    mcpAllowedOrigins: ["https://allowed.example.com"],
    ...(rateLimiter !== undefined ? { mcpRateLimiter: rateLimiter } : {}),
  });

  return { api };
}

function mcpPost(
  api: ReturnType<typeof createApiApp>,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return api.fetch(
    new Request("http://local.test/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
}

describe("stateless read-only MCP gateway (workerd runtime)", () => {
  it("rejects disallowed Origin with 403, unauthenticated with 401, and rate-limited with 429", async () => {
    const { api } = createMcpHarness();

    const badOrigin = await mcpPost(
      api,
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      { Origin: "https://evil.example.net", "x-test-user": "user_a" },
    );
    expect(badOrigin.status).toBe(403);

    const unauth = await mcpPost(api, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(unauth.status).toBe(401);

    const limited = createMcpHarness(() => false);
    const rateRes = await mcpPost(
      limited.api,
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      { "x-test-user": "user_a" },
    );
    expect(rateRes.status).toBe(429);
    expect(rateRes.headers.get("Retry-After")).toBe("60");
  });

  it("initializes, lists exactly 4 read-only tools, enforces tenant authz, and handles errors", async () => {
    const { api } = createMcpHarness();

    const init = await mcpPost(
      api,
      { jsonrpc: "2.0", id: 1, method: "initialize" },
      { "x-test-user": "user_a" },
    );
    expect(init.status).toBe(200);
    const initBody = (await init.json()) as { result: { protocolVersion: string } };
    expect(initBody.result.protocolVersion).toBe(MCP_PROTOCOL_VERSION);

    const list = await mcpPost(
      api,
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      { "x-test-user": "user_a", Origin: "https://allowed.example.com" },
    );
    expect(list.status).toBe(200);
    const listBody = (await list.json()) as {
      result: { tools: Array<{ name: string; annotations: { readOnlyHint: boolean } }> };
    };
    expect(listBody.result.tools.map((t) => t.name)).toEqual([
      "list_sites",
      "get_metrics",
      "get_audit",
      "export_report",
    ]);
    expect(listBody.result.tools.every((t) => t.annotations.readOnlyHint)).toBe(true);

    // list_sites returns only user_a's site (never site_b).
    const sitesRes = await mcpPost(
      api,
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "list_sites", arguments: {} },
      },
      { "x-test-user": "user_a" },
    );
    const sitesBody = (await sitesRes.json()) as {
      result: { content: Array<{ text: string }> };
    };
    expect(sitesBody.result.content[0]?.text).toContain("site_a");
    expect(sitesBody.result.content[0]?.text).not.toContain("site_b");

    // Cross-tenant get_metrics returns isError with not_found.
    const crossMetrics = await mcpPost(
      api,
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "get_metrics", arguments: { siteId: "site_b" } },
      },
      { "x-test-user": "user_a" },
    );
    const crossBody = (await crossMetrics.json()) as { result: { isError: boolean } };
    expect(crossBody.result.isError).toBe(true);

    // export_report works cleanly.
    const exportRes = await mcpPost(
      api,
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "export_report", arguments: { siteId: "site_a", format: "json" } },
      },
      { "x-test-user": "user_a" },
    );
    const exportBody = (await exportRes.json()) as {
      result: { content: Array<{ text: string }> };
    };
    expect(exportBody.result.content[0]?.text).toContain('"rawContentRetained": false');

    // Unknown tool -> -32601, invalid args -> -32602.
    const unknownTool = await mcpPost(
      api,
      {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "execute_shell", arguments: {} },
      },
      { "x-test-user": "user_a" },
    );
    expect(((await unknownTool.json()) as { error: { code: number } }).error.code).toBe(-32601);

    const badArgs = await mcpPost(
      api,
      {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "get_metrics", arguments: { extra: 1 } },
      },
      { "x-test-user": "user_a" },
    );
    expect(((await badArgs.json()) as { error: { code: number } }).error.code).toBe(-32602);
  });
});
