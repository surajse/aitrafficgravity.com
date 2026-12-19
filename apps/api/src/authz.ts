export type WorkspaceRole = "owner" | "admin" | "analyst" | "viewer";

export type Permission =
  "site:read" | "site:write" | "import:create" | "export:read" | "membership:manage";

export const ROLE_PERMISSIONS: Readonly<Record<WorkspaceRole, ReadonlySet<Permission>>> = {
  viewer: new Set<Permission>(["site:read", "export:read"]),
  analyst: new Set<Permission>(["site:read", "export:read", "import:create"]),
  admin: new Set<Permission>(["site:read", "export:read", "import:create", "site:write"]),
  owner: new Set<Permission>([
    "site:read",
    "export:read",
    "import:create",
    "site:write",
    "membership:manage",
  ]),
};

export interface Principal {
  readonly userId: string;
}

export interface SiteRecord {
  readonly id: string;
  readonly workspaceId: string;
  readonly status: "active" | "paused" | "deleted";
}

export interface MembershipRecord {
  readonly workspaceId: string;
  readonly userId: string;
  readonly role: WorkspaceRole;
}

/**
 * Storage-agnostic port for tenant authorization checks (ADR-006, ADR-032).
 * Implementations may use Cloudflare D1, SQLite, or Postgres.
 */
export interface TenantRepository {
  findSiteById(siteId: string): Promise<SiteRecord | null>;
  findMembership(workspaceId: string, userId: string): Promise<MembershipRecord | null>;
}

export type AuthzDecision =
  | {
      readonly ok: true;
      readonly workspaceId: string;
      readonly siteId: string;
      readonly role: WorkspaceRole;
    }
  | {
      readonly ok: false;
      readonly status: 401 | 403 | 404;
      readonly code: "unauthenticated" | "forbidden" | "not_found";
      readonly message: string;
    };

export function roleHasPermission(role: WorkspaceRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

/**
 * Resolves authorization server-side via principal -> site -> workspace -> membership.
 * Never accepts caller-supplied workspace_id as proof of access.
 * Returns 404 for both missing sites and non-member sites to prevent cross-tenant
 * existence leakage.
 */
export async function authorizeSiteAccess(
  principal: Principal | null,
  siteId: string,
  permission: Permission,
  repo: TenantRepository,
): Promise<AuthzDecision> {
  if (principal === null || principal.userId.trim().length === 0) {
    return {
      ok: false,
      status: 401,
      code: "unauthenticated",
      message: "Authentication required.",
    };
  }

  if (siteId.trim().length === 0) {
    return {
      ok: false,
      status: 404,
      code: "not_found",
      message: "Site not found.",
    };
  }

  const site = await repo.findSiteById(siteId);
  if (site === null || site.status === "deleted") {
    return {
      ok: false,
      status: 404,
      code: "not_found",
      message: "Site not found.",
    };
  }

  const membership = await repo.findMembership(site.workspaceId, principal.userId);
  if (membership === null) {
    // Deliberately return 404 so callers cannot enumerate other tenants' site IDs.
    return {
      ok: false,
      status: 404,
      code: "not_found",
      message: "Site not found.",
    };
  }

  if (!roleHasPermission(membership.role, permission)) {
    return {
      ok: false,
      status: 403,
      code: "forbidden",
      message: "Insufficient role permission for this action.",
    };
  }

  return {
    ok: true,
    workspaceId: site.workspaceId,
    siteId: site.id,
    role: membership.role,
  };
}
