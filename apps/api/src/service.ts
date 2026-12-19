import {
  CRAWLER_EVIDENCE_LIMITATION,
  ImportBatchSchema,
  LogSourceKindSchema,
  OpaqueIdSchema,
  RefererHostSchema,
  Sha256HexSchema,
  TELEMETRY_SCHEMA_VERSION,
  UA_UNVERIFIED_LIMITATION,
  type AuditReport,
  type ImportBatch,
  type RequestClassification,
  type RequestObservation,
} from "@aitrafficgravity/schemas";
import { z } from "zod";
import {
  authorizeSiteAccess,
  roleHasPermission,
  type Principal,
  type SiteRecord,
  type TenantRepository,
} from "./authz.js";

export interface ManagedSiteRecord extends SiteRecord {
  readonly canonicalHost: string;
  readonly displayName: string;
  readonly verificationStatus: "pending" | "verified" | "failed";
  readonly verificationToken: string;
  readonly retentionDays: number;
  readonly createdAt: string;
}

export interface StoredAuditRecord {
  readonly id: string;
  readonly siteId: string;
  readonly report: AuditReport;
}

export interface ObservationQuery {
  readonly limit: number;
  readonly offset: number;
  readonly classification?: RequestClassification;
  readonly evidenceCategory?: "crawler_request" | "human_referral";
}

export interface SiteMetricsSummary {
  readonly schemaVersion: typeof TELEMETRY_SCHEMA_VERSION;
  readonly siteId: string;
  readonly crawlerRequests: {
    readonly total: number;
    readonly byClassification: Record<RequestClassification, number>;
  };
  readonly humanReferrals: {
    readonly total: number;
  };
  readonly sampledAnswerObservations: {
    readonly total: number;
  };
  readonly limitations: readonly string[];
}

export interface ApiDataStore extends TenantRepository {
  findSiteById(siteId: string): Promise<ManagedSiteRecord | null>;
  createSite(site: ManagedSiteRecord): Promise<void>;
  updateSiteVerification(siteId: string, status: "verified" | "failed"): Promise<void>;
  findBatchById(batchId: string): Promise<ImportBatch | null>;
  findBatchByIdempotencyKey(
    siteId: string,
    sourceKind: string,
    fileSha256: string,
    parserVersion: string,
  ): Promise<ImportBatch | null>;
  createImportBatch(batch: ImportBatch): Promise<void>;
  updateImportBatch(batch: ImportBatch): Promise<void>;
  listObservationsBySite?(siteId: string): Promise<RequestObservation[]>;
  countSampledAnswerObservationsBySite?(siteId: string): Promise<number>;
  findAuditById?(siteId: string, auditId: string): Promise<StoredAuditRecord | null>;
  listSitesForUser?(userId: string): Promise<ManagedSiteRecord[]>;
}

/**
 * Injectable ownership verification adapter (no arbitrary outbound URL fetch).
 */
export interface OwnershipVerifier {
  verifyDnsTxt(canonicalHost: string, expectedToken: string): Promise<boolean>;
}

export type ServiceErrorCode =
  "invalid_request" | "unauthenticated" | "forbidden" | "not_found" | "conflict" | "invalid_source";

export type ServiceResult<T> =
  | { readonly ok: true; readonly status: 200 | 201; readonly data: T }
  | {
      readonly ok: false;
      readonly status: 400 | 401 | 403 | 404 | 409 | 422;
      readonly code: ServiceErrorCode;
      readonly message: string;
    };

export const RegisterSiteInputSchema = z
  .object({
    workspaceId: OpaqueIdSchema,
    canonicalHost: RefererHostSchema,
    displayName: z.string().min(1).max(128),
    retentionDays: z.number().int().min(1).max(365).default(30),
  })
  .strict();

export const CreateImportBatchInputSchema = z
  .object({
    siteId: OpaqueIdSchema,
    sourceKind: LogSourceKindSchema,
    sourceSchemaVersion: z.string().min(1).max(64),
    parserVersion: z.string().min(1).max(64),
    fileSha256: Sha256HexSchema,
    timezoneAssumption: z.string().min(1).max(64),
  })
  .strict();

export const CompleteImportBatchInputSchema = z
  .object({
    rowsSeen: z.number().int().min(0),
    rowsAccepted: z.number().int().min(0),
    rowsRejected: z.number().int().min(0),
    status: z.enum(["completed", "partial", "failed"]),
  })
  .strict();

export interface SiteAndImportServiceDeps {
  readonly store: ApiDataStore;
  readonly ownershipVerifier: OwnershipVerifier;
  readonly now?: () => Date;
}

export class SiteAndImportService {
  private readonly store: ApiDataStore;
  private readonly ownershipVerifier: OwnershipVerifier;
  private readonly now: () => Date;

  constructor(deps: SiteAndImportServiceDeps) {
    this.store = deps.store;
    this.ownershipVerifier = deps.ownershipVerifier;
    this.now = deps.now ?? (() => new Date());
  }

  async registerSite(
    principal: Principal | null,
    rawInput: unknown,
  ): Promise<ServiceResult<ManagedSiteRecord>> {
    if (principal === null || principal.userId.trim().length === 0) {
      return {
        ok: false,
        status: 401,
        code: "unauthenticated",
        message: "Authentication required.",
      };
    }

    const parsed = RegisterSiteInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        ok: false,
        status: 400,
        code: "invalid_request",
        message: "Site registration payload failed validation.",
      };
    }

    const membership = await this.store.findMembership(parsed.data.workspaceId, principal.userId);
    if (membership === null) {
      return {
        ok: false,
        status: 404,
        code: "not_found",
        message: "Workspace not found.",
      };
    }
    if (!roleHasPermission(membership.role, "site:write")) {
      return {
        ok: false,
        status: 403,
        code: "forbidden",
        message: "Insufficient role permission to register a site.",
      };
    }

    const site: ManagedSiteRecord = {
      id: `site_${crypto.randomUUID()}`,
      workspaceId: parsed.data.workspaceId,
      canonicalHost: parsed.data.canonicalHost,
      displayName: parsed.data.displayName,
      status: "active",
      verificationStatus: "pending",
      verificationToken: `atg-verify-${crypto.randomUUID()}`,
      retentionDays: parsed.data.retentionDays,
      createdAt: this.now().toISOString(),
    };

    await this.store.createSite(site);
    return { ok: true, status: 201, data: site };
  }

  async verifySite(
    principal: Principal | null,
    siteId: string,
  ): Promise<ServiceResult<{ siteId: string; verificationStatus: "verified" | "failed" }>> {
    const authz = await authorizeSiteAccess(principal, siteId, "site:write", this.store);
    if (!authz.ok) {
      return { ok: false, status: authz.status, code: authz.code, message: authz.message };
    }

    const site = await this.store.findSiteById(siteId);
    if (site === null || site.status === "deleted") {
      return { ok: false, status: 404, code: "not_found", message: "Site not found." };
    }

    const verified = await this.ownershipVerifier.verifyDnsTxt(
      site.canonicalHost,
      site.verificationToken,
    );
    const nextStatus: "verified" | "failed" = verified ? "verified" : "failed";
    await this.store.updateSiteVerification(site.id, nextStatus);

    return {
      ok: true,
      status: 200,
      data: { siteId: site.id, verificationStatus: nextStatus },
    };
  }

  async createImportBatch(
    principal: Principal | null,
    rawInput: unknown,
  ): Promise<ServiceResult<ImportBatch>> {
    if (principal === null || principal.userId.trim().length === 0) {
      return {
        ok: false,
        status: 401,
        code: "unauthenticated",
        message: "Authentication required.",
      };
    }

    const parsed = CreateImportBatchInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        ok: false,
        status: 400,
        code: "invalid_request",
        message: "Import batch payload failed validation.",
      };
    }

    const authz = await authorizeSiteAccess(
      principal,
      parsed.data.siteId,
      "import:create",
      this.store,
    );
    if (!authz.ok) {
      return { ok: false, status: authz.status, code: authz.code, message: authz.message };
    }

    const site = await this.store.findSiteById(parsed.data.siteId);
    if (site === null || site.status === "deleted") {
      return { ok: false, status: 404, code: "not_found", message: "Site not found." };
    }
    if (site.verificationStatus !== "verified") {
      return {
        ok: false,
        status: 422,
        code: "invalid_source",
        message: "Site ownership must be verified before creating import batches.",
      };
    }

    const existing = await this.store.findBatchByIdempotencyKey(
      site.id,
      parsed.data.sourceKind,
      parsed.data.fileSha256,
      parsed.data.parserVersion,
    );
    if (existing !== null) {
      return {
        ok: false,
        status: 409,
        code: "conflict",
        message: "An import batch with this idempotency tuple already exists.",
      };
    }

    const batch = ImportBatchSchema.parse({
      schemaVersion: TELEMETRY_SCHEMA_VERSION,
      id: `batch_${crypto.randomUUID()}`,
      siteId: site.id,
      sourceKind: parsed.data.sourceKind,
      sourceSchemaVersion: parsed.data.sourceSchemaVersion,
      parserVersion: parsed.data.parserVersion,
      fileSha256: parsed.data.fileSha256,
      startedAt: this.now().toISOString(),
      completedAt: null,
      rowsSeen: 0,
      rowsAccepted: 0,
      rowsRejected: 0,
      timezoneAssumption: parsed.data.timezoneAssumption,
      rawContentRetained: false,
      status: "pending",
    });

    await this.store.createImportBatch(batch);
    return { ok: true, status: 201, data: batch };
  }

  async completeImportBatch(
    principal: Principal | null,
    batchId: string,
    rawInput: unknown,
  ): Promise<ServiceResult<ImportBatch>> {
    if (principal === null || principal.userId.trim().length === 0) {
      return {
        ok: false,
        status: 401,
        code: "unauthenticated",
        message: "Authentication required.",
      };
    }

    const parsed = CompleteImportBatchInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        ok: false,
        status: 400,
        code: "invalid_request",
        message: "Import batch completion payload failed validation.",
      };
    }

    const existing = await this.store.findBatchById(batchId);
    if (existing === null || existing.siteId === null) {
      return { ok: false, status: 404, code: "not_found", message: "Import batch not found." };
    }

    const authz = await authorizeSiteAccess(
      principal,
      existing.siteId,
      "import:create",
      this.store,
    );
    if (!authz.ok) {
      return { ok: false, status: authz.status, code: authz.code, message: authz.message };
    }

    if (existing.status !== "pending") {
      return {
        ok: false,
        status: 409,
        code: "conflict",
        message: "Import batch has already been finalized.",
      };
    }

    const validated = ImportBatchSchema.safeParse({
      ...existing,
      completedAt: this.now().toISOString(),
      rowsSeen: parsed.data.rowsSeen,
      rowsAccepted: parsed.data.rowsAccepted,
      rowsRejected: parsed.data.rowsRejected,
      status: parsed.data.status,
      rawContentRetained: false,
    });
    if (!validated.success) {
      return {
        ok: false,
        status: 400,
        code: "invalid_request",
        message: "Completion counts or timestamps failed ImportBatchSchema validation.",
      };
    }

    await this.store.updateImportBatch(validated.data);
    return { ok: true, status: 200, data: validated.data };
  }

  async listObservations(
    principal: Principal | null,
    siteId: string,
    query: ObservationQuery,
  ): Promise<
    ServiceResult<{
      schemaVersion: typeof TELEMETRY_SCHEMA_VERSION;
      observations: RequestObservation[];
      nextCursor: string | null;
    }>
  > {
    const authz = await authorizeSiteAccess(principal, siteId, "site:read", this.store);
    if (!authz.ok) {
      return { ok: false, status: authz.status, code: authz.code, message: authz.message };
    }

    const boundedLimit = Math.min(Math.max(1, query.limit), 100);
    const boundedOffset = Math.max(0, query.offset);
    const all = (await this.store.listObservationsBySite?.(siteId)) ?? [];
    const filtered = all.filter((obs) => {
      if (query.classification !== undefined && obs.classification !== query.classification) {
        return false;
      }
      if (query.evidenceCategory !== undefined && obs.evidenceCategory !== query.evidenceCategory) {
        return false;
      }
      return true;
    });

    const slice = filtered.slice(boundedOffset, boundedOffset + boundedLimit);
    const nextOffset = boundedOffset + slice.length;
    return {
      ok: true,
      status: 200,
      data: {
        schemaVersion: TELEMETRY_SCHEMA_VERSION,
        observations: slice,
        nextCursor: nextOffset < filtered.length ? String(nextOffset) : null,
      },
    };
  }

  async getMetrics(
    principal: Principal | null,
    siteId: string,
  ): Promise<ServiceResult<SiteMetricsSummary>> {
    const authz = await authorizeSiteAccess(principal, siteId, "site:read", this.store);
    if (!authz.ok) {
      return { ok: false, status: authz.status, code: authz.code, message: authz.message };
    }

    const all = (await this.store.listObservationsBySite?.(siteId)) ?? [];
    const byClassification: Record<RequestClassification, number> = {
      known_ua_pattern_unverified: 0,
      verified_provider_network: 0,
      generic_bot: 0,
      human_or_unknown: 0,
      unknown: 0,
    };
    let crawlerTotal = 0;
    let referralTotal = 0;

    for (const obs of all) {
      if (obs.evidenceCategory === "crawler_request") {
        crawlerTotal += 1;
        byClassification[obs.classification] += 1;
      } else {
        referralTotal += 1;
      }
    }

    const sampledAnswerTotal =
      (await this.store.countSampledAnswerObservationsBySite?.(siteId)) ?? 0;

    return {
      ok: true,
      status: 200,
      data: {
        schemaVersion: TELEMETRY_SCHEMA_VERSION,
        siteId,
        crawlerRequests: {
          total: crawlerTotal,
          byClassification,
        },
        humanReferrals: {
          total: referralTotal,
        },
        sampledAnswerObservations: {
          total: sampledAnswerTotal,
        },
        limitations: [
          UA_UNVERIFIED_LIMITATION,
          CRAWLER_EVIDENCE_LIMITATION,
          "Evidence categories (crawler requests, human referrals, sampled answer observations) are kept strictly separate (ADR-004).",
        ],
      },
    };
  }

  async getAudit(
    principal: Principal | null,
    siteId: string,
    auditId: string,
  ): Promise<ServiceResult<StoredAuditRecord>> {
    const authz = await authorizeSiteAccess(principal, siteId, "site:read", this.store);
    if (!authz.ok) {
      return { ok: false, status: authz.status, code: authz.code, message: authz.message };
    }

    const found = (await this.store.findAuditById?.(siteId, auditId)) ?? null;
    if (found === null || found.siteId !== siteId) {
      return { ok: false, status: 404, code: "not_found", message: "Audit not found." };
    }
    return { ok: true, status: 200, data: found };
  }

  async exportSiteData(
    principal: Principal | null,
    siteId: string,
    format: "json" | "ndjson",
  ): Promise<ServiceResult<{ contentType: string; body: string }>> {
    const authz = await authorizeSiteAccess(principal, siteId, "export:read", this.store);
    if (!authz.ok) {
      return { ok: false, status: authz.status, code: authz.code, message: authz.message };
    }

    const observations = (await this.store.listObservationsBySite?.(siteId)) ?? [];
    if (format === "ndjson") {
      return {
        ok: true,
        status: 200,
        data: {
          contentType: "application/x-ndjson; charset=utf-8",
          body:
            observations.length === 0
              ? ""
              : `${observations.map((obs) => JSON.stringify(obs)).join("\n")}\n`,
        },
      };
    }

    return {
      ok: true,
      status: 200,
      data: {
        contentType: "application/json; charset=utf-8",
        body: `${JSON.stringify(
          {
            schemaVersion: TELEMETRY_SCHEMA_VERSION,
            siteId,
            rawContentRetained: false,
            limitations: [UA_UNVERIFIED_LIMITATION, CRAWLER_EVIDENCE_LIMITATION],
            observations,
          },
          null,
          2,
        )}\n`,
      },
    };
  }

  async listSites(
    principal: Principal | null,
    pagination: { readonly limit?: number; readonly offset?: number } = {},
  ): Promise<
    ServiceResult<{
      sites: Array<{
        id: string;
        workspaceId: string;
        canonicalHost: string;
        displayName: string;
        verificationStatus: "pending" | "verified" | "failed";
        retentionDays: number;
      }>;
      nextCursor: string | null;
    }>
  > {
    if (principal === null || principal.userId.trim().length === 0) {
      return {
        ok: false,
        status: 401,
        code: "unauthenticated",
        message: "Authentication required.",
      };
    }

    const limit = Math.min(Math.max(1, pagination.limit ?? 25), 100);
    const offset = Math.max(0, pagination.offset ?? 0);
    const all = (await this.store.listSitesForUser?.(principal.userId)) ?? [];
    const active = all.filter((site) => site.status !== "deleted");
    const slice = active.slice(offset, offset + limit).map((site) => ({
      id: site.id,
      workspaceId: site.workspaceId,
      canonicalHost: site.canonicalHost,
      displayName: site.displayName,
      verificationStatus: site.verificationStatus,
      retentionDays: site.retentionDays,
    }));
    const nextOffset = offset + slice.length;
    return {
      ok: true,
      status: 200,
      data: {
        sites: slice,
        nextCursor: nextOffset < active.length ? String(nextOffset) : null,
      },
    };
  }
}
