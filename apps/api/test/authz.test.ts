import { describe, expect, it } from "vitest";
import {
  authorizeSiteAccess,
  type MembershipRecord,
  type SiteRecord,
  type TenantRepository,
} from "../src/authz.js";

function createInMemoryRepo(
  sites: SiteRecord[],
  memberships: MembershipRecord[],
): TenantRepository {
  const siteMap = new Map(sites.map((s) => [s.id, s]));
  const membershipMap = new Map(memberships.map((m) => [`${m.workspaceId}:${m.userId}`, m]));
  return {
    findSiteById(siteId) {
      return Promise.resolve(siteMap.get(siteId) ?? null);
    },
    findMembership(workspaceId, userId) {
      return Promise.resolve(membershipMap.get(`${workspaceId}:${userId}`) ?? null);
    },
  };
}

const repo = createInMemoryRepo(
  [
    { id: "site_a1", workspaceId: "ws_a", status: "active" },
    { id: "site_b1", workspaceId: "ws_b", status: "active" },
    { id: "site_deleted", workspaceId: "ws_a", status: "deleted" },
  ],
  [
    { workspaceId: "ws_a", userId: "user_owner", role: "owner" },
    { workspaceId: "ws_a", userId: "user_admin", role: "admin" },
    { workspaceId: "ws_a", userId: "user_analyst", role: "analyst" },
    { workspaceId: "ws_a", userId: "user_viewer", role: "viewer" },
    { workspaceId: "ws_b", userId: "user_tenant_b", role: "owner" },
  ],
);

describe("authorizeSiteAccess (tenant isolation & RBAC)", () => {
  it("denies unauthenticated requests with 401", async () => {
    const decision = await authorizeSiteAccess(null, "site_a1", "site:read", repo);
    expect(decision.ok).toBe(false);
    if (!decision.ok) {
      expect(decision.status).toBe(401);
      expect(decision.code).toBe("unauthenticated");
    }
  });

  it("denies cross-tenant access and deleted/missing sites with 404 (no existence leak)", async () => {
    const crossTenant = await authorizeSiteAccess(
      { userId: "user_owner" },
      "site_b1",
      "site:read",
      repo,
    );
    expect(crossTenant).toEqual({
      ok: false,
      status: 404,
      code: "not_found",
      message: "Site not found.",
    });

    const missing = await authorizeSiteAccess(
      { userId: "user_owner" },
      "site_does_not_exist",
      "site:read",
      repo,
    );
    expect(missing).toEqual(crossTenant);

    const deleted = await authorizeSiteAccess(
      { userId: "user_owner" },
      "site_deleted",
      "site:read",
      repo,
    );
    expect(deleted).toEqual(crossTenant);
  });

  it("enforces least-privilege role matrix inside a workspace", async () => {
    expect(
      (await authorizeSiteAccess({ userId: "user_viewer" }, "site_a1", "site:read", repo)).ok,
    ).toBe(true);
    expect(
      (await authorizeSiteAccess({ userId: "user_viewer" }, "site_a1", "export:read", repo)).ok,
    ).toBe(true);

    const viewerImport = await authorizeSiteAccess(
      { userId: "user_viewer" },
      "site_a1",
      "import:create",
      repo,
    );
    expect(viewerImport.ok).toBe(false);
    if (!viewerImport.ok) {
      expect(viewerImport.status).toBe(403);
    }

    expect(
      (await authorizeSiteAccess({ userId: "user_analyst" }, "site_a1", "import:create", repo)).ok,
    ).toBe(true);
    expect(
      (await authorizeSiteAccess({ userId: "user_analyst" }, "site_a1", "site:write", repo)).ok,
    ).toBe(false);

    expect(
      (await authorizeSiteAccess({ userId: "user_admin" }, "site_a1", "site:write", repo)).ok,
    ).toBe(true);
    expect(
      (await authorizeSiteAccess({ userId: "user_admin" }, "site_a1", "membership:manage", repo))
        .ok,
    ).toBe(false);

    expect(
      (await authorizeSiteAccess({ userId: "user_owner" }, "site_a1", "membership:manage", repo))
        .ok,
    ).toBe(true);
  });
});
