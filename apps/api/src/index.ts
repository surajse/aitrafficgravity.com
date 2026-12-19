import { Hono } from "hono";
import { UA_RULESET_VERSION, classifyRequestObservation } from "@aitrafficgravity/core";
import {
  RequestClassificationSchema,
  RequestObservationSchema,
  TELEMETRY_SCHEMA_VERSION,
} from "@aitrafficgravity/schemas";
import { z } from "zod";
import type { Principal } from "./authz.js";
import { handleMcpPostRequest, type McpRateLimiter } from "./mcp.js";
import type { SiteAndImportService } from "./service.js";

export const API_SERVICE_NAME = "aitrafficgravity-api" as const;
export const API_VERSION = "0.0.0" as const;
export const MAX_CLASSIFY_BODY_BYTES = 262_144; // 256 KiB bounded body limit
export const MAX_OBSERVATIONS_PER_REQUEST = 100;

const ClassifyPreviewRequestSchema = z
  .object({
    observations: z.array(RequestObservationSchema).min(1).max(MAX_OBSERVATIONS_PER_REQUEST),
  })
  .strict();

export interface ApiAppDeps {
  readonly service?: SiteAndImportService;
  /**
   * Resolves the authenticated principal for hosted routes.
   * Defaults to returning `null` (fail closed with 401) until an Auth provider is wired.
   */
  readonly resolvePrincipal?: (req: Request) => Promise<Principal | null>;
  /**
   * Explicit allowlist of permitted browser Origin headers for POST /mcp.
   * Requests carrying any Origin not in this list are rejected with 403 Forbidden.
   */
  readonly mcpAllowedOrigins?: readonly string[];
  readonly mcpRateLimiter?: McpRateLimiter;
}

function getRequestId(req: Request): string {
  const incoming = req.headers.get("x-request-id");
  if (incoming !== null && /^[A-Za-z0-9._:-]{1,64}$/.test(incoming)) {
    return incoming;
  }
  return crypto.randomUUID();
}

async function readBoundedText(
  req: Request,
  maxBytes: number,
): Promise<{ ok: true; text: string } | { ok: false }> {
  const contentLengthHeader = req.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { ok: false };
    }
  }
  if (req.body === null) {
    return { ok: true, text: "" };
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const result = await reader.read();
    if (result.done) {
      break;
    }
    const chunk = result.value;
    total += chunk.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return { ok: false };
    }
    chunks.push(chunk);
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder("utf-8", { fatal: false }).decode(merged) };
}

async function readBoundedJson(
  req: Request,
): Promise<
  { ok: true; data: unknown } | { ok: false; status: 400 | 413; error: string; message: string }
> {
  const bodyRead = await readBoundedText(req, MAX_CLASSIFY_BODY_BYTES);
  if (!bodyRead.ok) {
    return {
      ok: false,
      status: 413,
      error: "payload_too_large",
      message: `Request body exceeds ${MAX_CLASSIFY_BODY_BYTES} bytes.`,
    };
  }
  try {
    return { ok: true, data: JSON.parse(bodyRead.text) as unknown };
  } catch {
    return {
      ok: false,
      status: 400,
      error: "invalid_request",
      message: "Request body must be valid JSON.",
    };
  }
}

export function createApiApp(deps: ApiAppDeps = {}): Hono {
  const resolvePrincipal = deps.resolvePrincipal ?? (() => Promise.resolve(null));
  const instance = new Hono();

  instance.use("*", async (c, next) => {
    const requestId = getRequestId(c.req.raw);
    c.header("X-Request-Id", requestId);
    await next();
  });

  instance.onError((_err, c) => {
    const requestId = getRequestId(c.req.raw);
    c.header("X-Request-Id", requestId);
    return c.json(
      {
        error: "internal_error",
        message: "An unexpected error occurred.",
        request_id: requestId,
      },
      500,
    );
  });

  instance.get("/health", (c) => {
    return c.json({
      ok: true,
      service: API_SERVICE_NAME,
      version: API_VERSION,
    });
  });

  instance.post("/api/v1/classify-preview", async (c) => {
    const requestId = getRequestId(c.req.raw);
    c.header("X-Request-Id", requestId);

    const jsonRead = await readBoundedJson(c.req.raw);
    if (!jsonRead.ok) {
      return c.json(
        { error: jsonRead.error, message: jsonRead.message, request_id: requestId },
        jsonRead.status,
      );
    }

    const parsed = ClassifyPreviewRequestSchema.safeParse(jsonRead.data);
    if (!parsed.success) {
      return c.json(
        {
          error: "invalid_request",
          message: "Request body failed schema validation.",
          request_id: requestId,
        },
        400,
      );
    }

    const classified = parsed.data.observations.map((obs) => classifyRequestObservation(obs));
    return c.json({
      schema_version: TELEMETRY_SCHEMA_VERSION,
      ruleset_version: UA_RULESET_VERSION,
      data: classified,
      request_id: requestId,
    });
  });

  instance.post("/api/v1/sites", async (c) => {
    const requestId = getRequestId(c.req.raw);
    const principal = await resolvePrincipal(c.req.raw);
    if (principal === null) {
      return c.json(
        { error: "unauthenticated", message: "Authentication required.", request_id: requestId },
        401,
      );
    }
    if (deps.service === undefined) {
      return c.json(
        { error: "internal_error", message: "Site service not configured.", request_id: requestId },
        500,
      );
    }
    const jsonRead = await readBoundedJson(c.req.raw);
    if (!jsonRead.ok) {
      return c.json(
        { error: jsonRead.error, message: jsonRead.message, request_id: requestId },
        jsonRead.status,
      );
    }
    const result = await deps.service.registerSite(principal, jsonRead.data);
    if (!result.ok) {
      return c.json(
        { error: result.code, message: result.message, request_id: requestId },
        result.status,
      );
    }
    return c.json({ data: result.data, request_id: requestId }, result.status);
  });

  instance.post("/api/v1/sites/:siteId/verification", async (c) => {
    const requestId = getRequestId(c.req.raw);
    const principal = await resolvePrincipal(c.req.raw);
    if (principal === null) {
      return c.json(
        { error: "unauthenticated", message: "Authentication required.", request_id: requestId },
        401,
      );
    }
    if (deps.service === undefined) {
      return c.json(
        { error: "internal_error", message: "Site service not configured.", request_id: requestId },
        500,
      );
    }
    const result = await deps.service.verifySite(principal, c.req.param("siteId"));
    if (!result.ok) {
      return c.json(
        { error: result.code, message: result.message, request_id: requestId },
        result.status,
      );
    }
    return c.json({ data: result.data, request_id: requestId }, result.status);
  });

  instance.post("/api/v1/import-batches", async (c) => {
    const requestId = getRequestId(c.req.raw);
    const principal = await resolvePrincipal(c.req.raw);
    if (principal === null) {
      return c.json(
        { error: "unauthenticated", message: "Authentication required.", request_id: requestId },
        401,
      );
    }
    if (deps.service === undefined) {
      return c.json(
        {
          error: "internal_error",
          message: "Import service not configured.",
          request_id: requestId,
        },
        500,
      );
    }
    const jsonRead = await readBoundedJson(c.req.raw);
    if (!jsonRead.ok) {
      return c.json(
        { error: jsonRead.error, message: jsonRead.message, request_id: requestId },
        jsonRead.status,
      );
    }
    const result = await deps.service.createImportBatch(principal, jsonRead.data);
    if (!result.ok) {
      return c.json(
        { error: result.code, message: result.message, request_id: requestId },
        result.status,
      );
    }
    return c.json({ data: result.data, request_id: requestId }, result.status);
  });

  instance.post("/api/v1/import-batches/:batchId/complete", async (c) => {
    const requestId = getRequestId(c.req.raw);
    const principal = await resolvePrincipal(c.req.raw);
    if (principal === null) {
      return c.json(
        { error: "unauthenticated", message: "Authentication required.", request_id: requestId },
        401,
      );
    }
    if (deps.service === undefined) {
      return c.json(
        {
          error: "internal_error",
          message: "Import service not configured.",
          request_id: requestId,
        },
        500,
      );
    }
    const jsonRead = await readBoundedJson(c.req.raw);
    if (!jsonRead.ok) {
      return c.json(
        { error: jsonRead.error, message: jsonRead.message, request_id: requestId },
        jsonRead.status,
      );
    }
    const result = await deps.service.completeImportBatch(
      principal,
      c.req.param("batchId"),
      jsonRead.data,
    );
    if (!result.ok) {
      return c.json(
        { error: result.code, message: result.message, request_id: requestId },
        result.status,
      );
    }
    return c.json({ data: result.data, request_id: requestId }, result.status);
  });

  instance.get("/api/v1/sites/:siteId/observations", async (c) => {
    const requestId = getRequestId(c.req.raw);
    const principal = await resolvePrincipal(c.req.raw);
    if (principal === null) {
      return c.json(
        { error: "unauthenticated", message: "Authentication required.", request_id: requestId },
        401,
      );
    }
    if (deps.service === undefined) {
      return c.json(
        { error: "internal_error", message: "Site service not configured.", request_id: requestId },
        500,
      );
    }

    const rawLimit = c.req.query("limit");
    const limit = rawLimit !== undefined ? Number.parseInt(rawLimit, 10) : 25;
    const rawCursor = c.req.query("cursor");
    const offset = rawCursor !== undefined ? Number.parseInt(rawCursor, 10) : 0;
    if (!Number.isInteger(limit) || limit < 1 || !Number.isInteger(offset) || offset < 0) {
      return c.json(
        {
          error: "invalid_request",
          message: "Invalid pagination parameters.",
          request_id: requestId,
        },
        400,
      );
    }

    const rawClass = c.req.query("classification");
    let classification: ReturnType<typeof RequestClassificationSchema.parse> | undefined;
    if (rawClass !== undefined) {
      const parsedClass = RequestClassificationSchema.safeParse(rawClass);
      if (!parsedClass.success) {
        return c.json(
          {
            error: "invalid_request",
            message: "Invalid classification filter.",
            request_id: requestId,
          },
          400,
        );
      }
      classification = parsedClass.data;
    }

    const rawCat = c.req.query("evidenceCategory");
    let evidenceCategory: "crawler_request" | "human_referral" | undefined;
    if (rawCat !== undefined) {
      if (rawCat !== "crawler_request" && rawCat !== "human_referral") {
        return c.json(
          {
            error: "invalid_request",
            message: "Invalid evidenceCategory filter.",
            request_id: requestId,
          },
          400,
        );
      }
      evidenceCategory = rawCat;
    }

    const result = await deps.service.listObservations(principal, c.req.param("siteId"), {
      limit,
      offset,
      ...(classification !== undefined ? { classification } : {}),
      ...(evidenceCategory !== undefined ? { evidenceCategory } : {}),
    });
    if (!result.ok) {
      return c.json(
        { error: result.code, message: result.message, request_id: requestId },
        result.status,
      );
    }
    return c.json({
      schema_version: result.data.schemaVersion,
      data: result.data.observations,
      page: { next_cursor: result.data.nextCursor },
      request_id: requestId,
    });
  });

  instance.get("/api/v1/sites/:siteId/metrics", async (c) => {
    const requestId = getRequestId(c.req.raw);
    const principal = await resolvePrincipal(c.req.raw);
    if (principal === null) {
      return c.json(
        { error: "unauthenticated", message: "Authentication required.", request_id: requestId },
        401,
      );
    }
    if (deps.service === undefined) {
      return c.json(
        { error: "internal_error", message: "Site service not configured.", request_id: requestId },
        500,
      );
    }
    const result = await deps.service.getMetrics(principal, c.req.param("siteId"));
    if (!result.ok) {
      return c.json(
        { error: result.code, message: result.message, request_id: requestId },
        result.status,
      );
    }
    return c.json({ data: result.data, request_id: requestId }, result.status);
  });

  instance.get("/api/v1/sites/:siteId/audits/:auditId", async (c) => {
    const requestId = getRequestId(c.req.raw);
    const principal = await resolvePrincipal(c.req.raw);
    if (principal === null) {
      return c.json(
        { error: "unauthenticated", message: "Authentication required.", request_id: requestId },
        401,
      );
    }
    if (deps.service === undefined) {
      return c.json(
        { error: "internal_error", message: "Site service not configured.", request_id: requestId },
        500,
      );
    }
    const result = await deps.service.getAudit(
      principal,
      c.req.param("siteId"),
      c.req.param("auditId"),
    );
    if (!result.ok) {
      return c.json(
        { error: result.code, message: result.message, request_id: requestId },
        result.status,
      );
    }
    return c.json({ data: result.data, request_id: requestId }, result.status);
  });

  instance.get("/api/v1/sites/:siteId/exports", async (c) => {
    const requestId = getRequestId(c.req.raw);
    const principal = await resolvePrincipal(c.req.raw);
    if (principal === null) {
      return c.json(
        { error: "unauthenticated", message: "Authentication required.", request_id: requestId },
        401,
      );
    }
    if (deps.service === undefined) {
      return c.json(
        { error: "internal_error", message: "Site service not configured.", request_id: requestId },
        500,
      );
    }
    const rawFormat = c.req.query("format") ?? "json";
    if (rawFormat !== "json" && rawFormat !== "ndjson") {
      return c.json(
        {
          error: "invalid_request",
          message: "Invalid export format. Expected json or ndjson.",
          request_id: requestId,
        },
        400,
      );
    }
    const result = await deps.service.exportSiteData(principal, c.req.param("siteId"), rawFormat);
    if (!result.ok) {
      return c.json(
        { error: result.code, message: result.message, request_id: requestId },
        result.status,
      );
    }
    return new Response(result.data.body, {
      status: 200,
      headers: {
        "Content-Type": result.data.contentType,
        "X-Request-Id": requestId,
      },
    });
  });

  instance.post("/mcp", async (c) => {
    const requestId = getRequestId(c.req.raw);
    const jsonRead = await readBoundedJson(c.req.raw);
    if (!jsonRead.ok) {
      return c.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: jsonRead.message },
        },
        jsonRead.status,
      );
    }

    const principal = await resolvePrincipal(c.req.raw);
    const result = await handleMcpPostRequest(jsonRead.data, {
      origin: c.req.raw.headers.get("origin"),
      allowedOrigins: deps.mcpAllowedOrigins ?? [],
      principal,
      service: deps.service,
      ...(deps.mcpRateLimiter !== undefined ? { rateLimiter: deps.mcpRateLimiter } : {}),
    });

    if (result.headers !== undefined) {
      for (const [k, v] of Object.entries(result.headers)) {
        c.header(k, v);
      }
    }
    c.header("X-Request-Id", requestId);
    return c.json(result.body, result.status);
  });

  return instance;
}

export const app = createApiApp();

export default app;
