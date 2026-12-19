import { describe, expect, it } from "vitest";
import type { ImportBatch } from "@aitrafficgravity/schemas";
import type { MembershipRecord, Principal } from "../src/authz.js";
import { createApiApp } from "../src/index.js";
import { SiteAndImportService, type ApiDataStore, type ManagedSiteRecord } from "../src/service.js";

const SHA256_SAMPLE = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function createTestHarness(verifyResult: () => boolean) {
  const sites = new Map<string, ManagedSiteRecord>();
  const batches = new Map<string, ImportBatch>();
  const memberships = new Map<string, MembershipRecord>([
    ["ws_a:owner_a", { workspaceId: "ws_a", userId: "owner_a", role: "owner" }],
    ["ws_a:viewer_a", { workspaceId: "ws_a", userId: "viewer_a", role: "viewer" }],
    ["ws_b:owner_b", { workspaceId: "ws_b", userId: "owner_b", role: "owner" }],
  ]);

  const store: ApiDataStore = {
    findSiteById(siteId) {
      return Promise.resolve(sites.get(siteId) ?? null);
    },
    findMembership(workspaceId, userId) {
      return Promise.resolve(memberships.get(`${workspaceId}:${userId}`) ?? null);
    },
    createSite(site) {
      sites.set(site.id, site);
      return Promise.resolve();
    },
    updateSiteVerification(siteId, status) {
      const existing = sites.get(siteId);
      if (existing !== undefined) {
        sites.set(siteId, { ...existing, verificationStatus: status });
      }
      return Promise.resolve();
    },
    findBatchById(batchId) {
      return Promise.resolve(batches.get(batchId) ?? null);
    },
    findBatchByIdempotencyKey(siteId, sourceKind, fileSha256, parserVersion) {
      for (const b of batches.values()) {
        if (
          b.siteId === siteId &&
          b.sourceKind === sourceKind &&
          b.fileSha256 === fileSha256 &&
          b.parserVersion === parserVersion
        ) {
          return Promise.resolve(b);
        }
      }
      return Promise.resolve(null);
    },
    createImportBatch(batch) {
      batches.set(batch.id, batch);
      return Promise.resolve();
    },
    updateImportBatch(batch) {
      batches.set(batch.id, batch);
      return Promise.resolve();
    },
  };

  let clock = 1_797_681_600_000;
  const service = new SiteAndImportService({
    store,
    ownershipVerifier: {
      verifyDnsTxt: () => Promise.resolve(verifyResult()),
    },
    now: () => {
      clock += 1000;
      return new Date(clock);
    },
  });

  const api = createApiApp({
    service,
    resolvePrincipal: (req): Promise<Principal | null> => {
      const user = req.headers.get("x-test-user");
      return Promise.resolve(user !== null ? { userId: user } : null);
    },
  });

  return { api };
}

describe("site verification and import API (workerd runtime)", () => {
  it("fails closed with 401 when unauthenticated", async () => {
    const { api } = createTestHarness(() => true);
    const routes: Array<{ method: string; path: string; body?: string }> = [
      { method: "POST", path: "/api/v1/sites", body: "{}" },
      { method: "POST", path: "/api/v1/sites/site_1/verification" },
      { method: "POST", path: "/api/v1/import-batches", body: "{}" },
      { method: "POST", path: "/api/v1/import-batches/batch_1/complete", body: "{}" },
    ];
    for (const route of routes) {
      const res = await api.fetch(
        new Request(`http://local.test${route.path}`, {
          method: route.method,
          headers: { "Content-Type": "application/json" },
          ...(route.body !== undefined ? { body: route.body } : {}),
        }),
      );
      expect(res.status).toBe(401);
    }
  });

  it("enforces ownership verification, cross-tenant isolation, RBAC, and idempotency", async () => {
    let dnsVerified = false;
    const { api } = createTestHarness(() => dnsVerified);

    // Viewer cannot register a site.
    const viewerReg = await api.fetch(
      new Request("http://local.test/api/v1/sites", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-user": "viewer_a" },
        body: JSON.stringify({
          workspaceId: "ws_a",
          canonicalHost: "example.com",
          displayName: "Example",
        }),
      }),
    );
    expect(viewerReg.status).toBe(403);

    // Owner registers site -> pending.
    const regRes = await api.fetch(
      new Request("http://local.test/api/v1/sites", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-user": "owner_a" },
        body: JSON.stringify({
          workspaceId: "ws_a",
          canonicalHost: "example.com",
          displayName: "Example",
        }),
      }),
    );
    expect(regRes.status).toBe(201);
    const regJson = (await regRes.json()) as { data: ManagedSiteRecord };
    const siteId = regJson.data.id;
    expect(regJson.data.verificationStatus).toBe("pending");
    expect(regJson.data.verificationToken.startsWith("atg-verify-")).toBe(true);

    // Unverified site rejects import batch creation with 422.
    const unverifiedImport = await api.fetch(
      new Request("http://local.test/api/v1/import-batches", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-user": "owner_a" },
        body: JSON.stringify({
          siteId,
          sourceKind: "nginx_combined",
          sourceSchemaVersion: "nginx-ngx_http_log_module-combined-1",
          parserVersion: "nginx-combined-1.0.0",
          fileSha256: SHA256_SAMPLE,
          timezoneAssumption: "UTC",
        }),
      }),
    );
    expect(unverifiedImport.status).toBe(422);

    // Cross-tenant user gets 404 on verification.
    const crossVerify = await api.fetch(
      new Request(`http://local.test/api/v1/sites/${siteId}/verification`, {
        method: "POST",
        headers: { "x-test-user": "owner_b" },
      }),
    );
    expect(crossVerify.status).toBe(404);

    // Verification fails when DNS TXT missing, then passes when present.
    const failVerify = await api.fetch(
      new Request(`http://local.test/api/v1/sites/${siteId}/verification`, {
        method: "POST",
        headers: { "x-test-user": "owner_a" },
      }),
    );
    expect(failVerify.status).toBe(200);
    expect(
      ((await failVerify.json()) as { data: { verificationStatus: string } }).data
        .verificationStatus,
    ).toBe("failed");

    dnsVerified = true;
    const passVerify = await api.fetch(
      new Request(`http://local.test/api/v1/sites/${siteId}/verification`, {
        method: "POST",
        headers: { "x-test-user": "owner_a" },
      }),
    );
    expect(passVerify.status).toBe(200);
    expect(
      ((await passVerify.json()) as { data: { verificationStatus: string } }).data
        .verificationStatus,
    ).toBe("verified");

    // Verified site accepts import batch creation.
    const batchPayload = JSON.stringify({
      siteId,
      sourceKind: "nginx_combined",
      sourceSchemaVersion: "nginx-ngx_http_log_module-combined-1",
      parserVersion: "nginx-combined-1.0.0",
      fileSha256: SHA256_SAMPLE,
      timezoneAssumption: "UTC",
    });
    const createBatch = await api.fetch(
      new Request("http://local.test/api/v1/import-batches", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-user": "owner_a" },
        body: batchPayload,
      }),
    );
    expect(createBatch.status).toBe(201);
    const created = (await createBatch.json()) as { data: ImportBatch };
    expect(created.data.rawContentRetained).toBe(false);
    expect(created.data.status).toBe("pending");

    // Duplicate idempotency tuple returns 409 conflict.
    const dupBatch = await api.fetch(
      new Request("http://local.test/api/v1/import-batches", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-user": "owner_a" },
        body: batchPayload,
      }),
    );
    expect(dupBatch.status).toBe(409);

    // Cross-tenant user gets 404 when trying to complete batch.
    const crossComplete = await api.fetch(
      new Request(`http://local.test/api/v1/import-batches/${created.data.id}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-user": "owner_b" },
        body: JSON.stringify({
          rowsSeen: 10,
          rowsAccepted: 8,
          rowsRejected: 2,
          status: "completed",
        }),
      }),
    );
    expect(crossComplete.status).toBe(404);

    // Owner completes batch cleanly.
    const completeRes = await api.fetch(
      new Request(`http://local.test/api/v1/import-batches/${created.data.id}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-user": "owner_a" },
        body: JSON.stringify({
          rowsSeen: 10,
          rowsAccepted: 8,
          rowsRejected: 2,
          status: "completed",
        }),
      }),
    );
    expect(completeRes.status).toBe(200);
    const completed = (await completeRes.json()) as { data: ImportBatch };
    expect(completed.data.status).toBe("completed");
    expect(completed.data.rowsAccepted).toBe(8);
  });
});
