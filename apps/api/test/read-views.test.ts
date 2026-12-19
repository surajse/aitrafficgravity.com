import { describe, expect, it } from "vitest";
import {
  TELEMETRY_SCHEMA_VERSION,
  UA_UNVERIFIED_LIMITATION,
  type ImportBatch,
  type RequestObservation,
} from "@aitrafficgravity/schemas";
import type { MembershipRecord, Principal } from "../src/authz.js";
import { renderReadOnlyDashboardHtml } from "../src/dashboard-view.js";
import { createApiApp } from "../src/index.js";
import {
  SiteAndImportService,
  type ApiDataStore,
  type ManagedSiteRecord,
  type SiteMetricsSummary,
  type StoredAuditRecord,
} from "../src/service.js";

const SHA256_SAMPLE = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function makeObs(id: string, overrides: Partial<RequestObservation> = {}): RequestObservation {
  return {
    schemaVersion: TELEMETRY_SCHEMA_VERSION,
    id,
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
    ...overrides,
  };
}

function createHarness() {
  const sites = new Map<string, ManagedSiteRecord>([
    [
      "site_a",
      {
        id: "site_a",
        workspaceId: "ws_a",
        canonicalHost: "example.com",
        displayName: "Example A",
        status: "active",
        verificationStatus: "verified",
        verificationToken: "atg-verify-a",
        retentionDays: 30,
        createdAt: "2026-12-19T10:00:00Z",
      },
    ],
  ]);
  const memberships = new Map<string, MembershipRecord>([
    ["ws_a:viewer_a", { workspaceId: "ws_a", userId: "viewer_a", role: "viewer" }],
    ["ws_b:owner_b", { workspaceId: "ws_b", userId: "owner_b", role: "owner" }],
  ]);
  const batches = new Map<string, ImportBatch>();
  const observations: RequestObservation[] = [
    makeObs("obs_1"),
    makeObs("obs_2", {
      evidenceCategory: "human_referral",
      classification: "human_or_unknown",
      confidence: "medium",
      evidenceType: "http_referer",
      refererHost: "example.org",
      userAgentClaim: "ExampleBrowser/1.0",
    }),
    makeObs("obs_3", {
      normalizedPath: "/<script>alert(1)</script>",
      userAgentClaim: '<img src=x onerror="alert(2)">',
    }),
  ];
  const audits = new Map<string, StoredAuditRecord>();

  const store: ApiDataStore = {
    findSiteById: (id) => Promise.resolve(sites.get(id) ?? null),
    findMembership: (ws, u) => Promise.resolve(memberships.get(`${ws}:${u}`) ?? null),
    createSite: (s) => {
      sites.set(s.id, s);
      return Promise.resolve();
    },
    updateSiteVerification: () => Promise.resolve(),
    findBatchById: (id) => Promise.resolve(batches.get(id) ?? null),
    findBatchByIdempotencyKey: () => Promise.resolve(null),
    createImportBatch: (b) => {
      batches.set(b.id, b);
      return Promise.resolve();
    },
    updateImportBatch: (b) => {
      batches.set(b.id, b);
      return Promise.resolve();
    },
    listObservationsBySite: (siteId) =>
      Promise.resolve(observations.filter((o) => o.siteId === siteId)),
    countSampledAnswerObservationsBySite: () => Promise.resolve(2),
    findAuditById: (siteId, auditId) => {
      const rec = audits.get(auditId);
      return Promise.resolve(rec && rec.siteId === siteId ? rec : null);
    },
  };

  const service = new SiteAndImportService({
    store,
    ownershipVerifier: { verifyDnsTxt: () => Promise.resolve(true) },
  });

  const api = createApiApp({
    service,
    resolvePrincipal: (req): Promise<Principal | null> => {
      const u = req.headers.get("x-test-user");
      return Promise.resolve(u !== null ? { userId: u } : null);
    },
  });

  return { api, observations };
}

describe("dashboard read-only views and exports (workerd runtime)", () => {
  it("enforces 401 unauthenticated and 404 cross-tenant across all read/export endpoints", async () => {
    const { api } = createHarness();
    const paths = [
      "/api/v1/sites/site_a/observations",
      "/api/v1/sites/site_a/metrics",
      "/api/v1/sites/site_a/audits/audit_1",
      "/api/v1/sites/site_a/exports?format=json",
    ];
    for (const p of paths) {
      const unauth = await api.fetch(new Request(`http://local.test${p}`));
      expect(unauth.status).toBe(401);

      const cross = await api.fetch(
        new Request(`http://local.test${p}`, { headers: { "x-test-user": "owner_b" } }),
      );
      expect(cross.status).toBe(404);
    }
  });

  it("paginates observations, separates metrics categories, exports JSON/NDJSON, and escapes hostile HTML", async () => {
    const { api, observations } = createHarness();

    const page1 = await api.fetch(
      new Request("http://local.test/api/v1/sites/site_a/observations?limit=2", {
        headers: { "x-test-user": "viewer_a" },
      }),
    );
    expect(page1.status).toBe(200);
    const page1Body = (await page1.json()) as {
      data: RequestObservation[];
      page: { next_cursor: string | null };
    };
    expect(page1Body.data.length).toBe(2);
    expect(page1Body.page.next_cursor).toBe("2");
    expect(page1Body.data[0]?.evidenceType).toBe("user_agent_string");

    const metricsRes = await api.fetch(
      new Request("http://local.test/api/v1/sites/site_a/metrics", {
        headers: { "x-test-user": "viewer_a" },
      }),
    );
    expect(metricsRes.status).toBe(200);
    const metrics = ((await metricsRes.json()) as { data: SiteMetricsSummary }).data;
    expect(metrics.crawlerRequests.total).toBe(2);
    expect(metrics.humanReferrals.total).toBe(1);
    expect(metrics.sampledAnswerObservations.total).toBe(2);

    const ndjsonRes = await api.fetch(
      new Request("http://local.test/api/v1/sites/site_a/exports?format=ndjson", {
        headers: { "x-test-user": "viewer_a" },
      }),
    );
    expect(ndjsonRes.status).toBe(200);
    expect((await ndjsonRes.text()).trim().split("\n").length).toBe(3);

    const jsonExport = await api.fetch(
      new Request("http://local.test/api/v1/sites/site_a/exports?format=json", {
        headers: { "x-test-user": "viewer_a" },
      }),
    );
    expect(jsonExport.status).toBe(200);
    expect(await jsonExport.text()).toContain('"rawContentRetained": false');

    const html = renderReadOnlyDashboardHtml(metrics, observations);
    expect(html).toContain('id="crawler-requests"');
    expect(html).toContain('id="human-referrals"');
    expect(html).toContain('id="sampled-answers"');
    expect(html).toContain("Unverified (UA claim)");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).not.toContain("<img src=x onerror=");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
});
