import { OpaqueIdSchema } from "@aitrafficgravity/schemas";
import { z } from "zod";
import type { Principal } from "./authz.js";
import type { SiteAndImportService } from "./service.js";

export const MCP_PROTOCOL_VERSION = "2026-07-28" as const;
export const MCP_SERVER_NAME = "aitrafficgravity-mcp" as const;
export const MCP_SERVER_VERSION = "0.0.0" as const;

const ListSitesArgsSchema = z
  .object({
    limit: z.number().int().min(1).max(100).optional(),
    offset: z.number().int().min(0).optional(),
  })
  .strict();

const GetMetricsArgsSchema = z
  .object({
    siteId: OpaqueIdSchema,
  })
  .strict();

const GetAuditArgsSchema = z
  .object({
    siteId: OpaqueIdSchema,
    auditId: OpaqueIdSchema,
  })
  .strict();

const ExportReportArgsSchema = z
  .object({
    siteId: OpaqueIdSchema,
    format: z.enum(["json", "ndjson"]).default("json"),
  })
  .strict();

const JsonRpcRequestSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string().min(1).max(128),
  params: z.unknown().optional(),
});

export const READ_ONLY_MCP_TOOLS = [
  {
    name: "list_sites",
    description:
      "List sites accessible to the authenticated principal (read-only, paginated). Does not expose other tenants' sites.",
    annotations: { readOnlyHint: true, destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 100 },
        offset: { type: "integer", minimum: 0 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_metrics",
    description:
      "Return grouped site metrics separated into crawler requests, human referrals, and sampled answer observations (read-only). User-Agent matches are unverified claims and crawler requests do not prove model training, ingestion, or citation.",
    annotations: { readOnlyHint: true, destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: {
        siteId: { type: "string" },
      },
      required: ["siteId"],
      additionalProperties: false,
    },
  },
  {
    name: "get_audit",
    description:
      "Read a specific site audit report and findings (read-only). Findings reflect only what was observed on that bounded scan and do not prove AI model ingestion or citation.",
    annotations: { readOnlyHint: true, destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: {
        siteId: { type: "string" },
        auditId: { type: "string" },
      },
      required: ["siteId", "auditId"],
      additionalProperties: false,
    },
  },
  {
    name: "export_report",
    description:
      "Export minimized site observations as JSON or NDJSON with rawContentRetained=false (read-only). User-Agent matches remain unverified claims.",
    annotations: { readOnlyHint: true, destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: {
        siteId: { type: "string" },
        format: { type: "string", enum: ["json", "ndjson"] },
      },
      required: ["siteId"],
      additionalProperties: false,
    },
  },
] as const;

export type McpRateLimiter = (principal: Principal) => boolean | Promise<boolean>;

export interface McpHandlerResult {
  readonly status: 200 | 400 | 401 | 403 | 429;
  readonly body: unknown;
  readonly headers?: Readonly<Record<string, string>>;
}

function jsonRpcResult(id: string | number | null, result: unknown): McpHandlerResult {
  return {
    status: 200,
    body: { jsonrpc: "2.0", id, result },
  };
}

function jsonRpcError(
  id: string | number | null,
  code: number,
  message: string,
  status: 200 | 400 = 200,
): McpHandlerResult {
  return {
    status,
    body: { jsonrpc: "2.0", id, error: { code, message } },
  };
}

const FORBIDDEN_ARG_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function hasForbiddenArgKey(value: unknown): boolean {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some(hasForbiddenArgKey);
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_ARG_KEYS.has(key)) {
      return true;
    }
    if (hasForbiddenArgKey(obj[key])) {
      return true;
    }
  }
  return false;
}

export function isOriginAllowed(origin: string | null, allowedOrigins: readonly string[]): boolean {
  if (origin === null) {
    // Non-browser CLI/agent clients typically omit Origin.
    return true;
  }
  return allowedOrigins.includes(origin);
}

/**
 * Handles stateless MCP Streamable HTTP POST requests (spec 2026-07-28).
 * Enforces Origin validation (403), authentication (401), optional rate limiting (429),
 * strict Zod argument validation (-32602), and read-only service-layer authorization.
 */
export async function handleMcpPostRequest(
  rawJson: unknown,
  options: {
    readonly origin: string | null;
    readonly allowedOrigins: readonly string[];
    readonly principal: Principal | null;
    readonly service: SiteAndImportService | undefined;
    readonly rateLimiter?: McpRateLimiter;
  },
): Promise<McpHandlerResult> {
  if (!isOriginAllowed(options.origin, options.allowedOrigins)) {
    return {
      status: 403,
      body: {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32003, message: "Origin not allowed." },
      },
    };
  }

  if (options.principal === null || options.principal.userId.trim().length === 0) {
    return {
      status: 401,
      body: {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32001, message: "Authentication required." },
      },
    };
  }

  if (options.rateLimiter !== undefined) {
    const allowed = await options.rateLimiter(options.principal);
    if (!allowed) {
      return {
        status: 429,
        headers: { "Retry-After": "60" },
        body: {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32005, message: "Rate limit exceeded." },
        },
      };
    }
  }

  const parsedReq = JsonRpcRequestSchema.safeParse(rawJson);
  if (!parsedReq.success) {
    return jsonRpcError(null, -32600, "Invalid JSON-RPC 2.0 request.", 400);
  }

  const id = parsedReq.data.id ?? null;
  const method = parsedReq.data.method;

  if (method === "initialize") {
    return jsonRpcResult(id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      serverInfo: {
        name: MCP_SERVER_NAME,
        version: MCP_SERVER_VERSION,
      },
      capabilities: {
        tools: { listChanged: false },
      },
    });
  }

  if (method === "tools/list") {
    return jsonRpcResult(id, { tools: READ_ONLY_MCP_TOOLS });
  }

  if (method !== "tools/call") {
    return jsonRpcError(id, -32601, `Unknown method "${method}".`);
  }

  if (options.service === undefined) {
    return jsonRpcError(id, -32603, "Service layer not configured.");
  }

  if (hasForbiddenArgKey(parsedReq.data.params)) {
    return jsonRpcError(id, -32602, "Forbidden property name in tool arguments.");
  }

  const callParams = z
    .object({
      name: z.string().min(1).max(64),
      arguments: z.record(z.string(), z.unknown()).default({}),
    })
    .safeParse(parsedReq.data.params);

  if (!callParams.success) {
    return jsonRpcError(id, -32602, "Invalid tools/call parameters.");
  }

  const toolName = callParams.data.name;
  const rawArgs = callParams.data.arguments;

  if (toolName === "list_sites") {
    const args = ListSitesArgsSchema.safeParse(rawArgs);
    if (!args.success) {
      return jsonRpcError(id, -32602, "Invalid arguments for list_sites.");
    }
    const res = await options.service.listSites(options.principal, {
      ...(args.data.limit !== undefined ? { limit: args.data.limit } : {}),
      ...(args.data.offset !== undefined ? { offset: args.data.offset } : {}),
    });
    if (!res.ok) {
      return jsonRpcResult(id, {
        isError: true,
        content: [
          { type: "text", text: JSON.stringify({ error: res.code, message: res.message }) },
        ],
      });
    }
    return jsonRpcResult(id, {
      content: [{ type: "text", text: JSON.stringify(res.data) }],
    });
  }

  if (toolName === "get_metrics") {
    const args = GetMetricsArgsSchema.safeParse(rawArgs);
    if (!args.success) {
      return jsonRpcError(id, -32602, "Invalid arguments for get_metrics.");
    }
    const res = await options.service.getMetrics(options.principal, args.data.siteId);
    if (!res.ok) {
      return jsonRpcResult(id, {
        isError: true,
        content: [
          { type: "text", text: JSON.stringify({ error: res.code, message: res.message }) },
        ],
      });
    }
    return jsonRpcResult(id, {
      content: [{ type: "text", text: JSON.stringify(res.data) }],
    });
  }

  if (toolName === "get_audit") {
    const args = GetAuditArgsSchema.safeParse(rawArgs);
    if (!args.success) {
      return jsonRpcError(id, -32602, "Invalid arguments for get_audit.");
    }
    const res = await options.service.getAudit(
      options.principal,
      args.data.siteId,
      args.data.auditId,
    );
    if (!res.ok) {
      return jsonRpcResult(id, {
        isError: true,
        content: [
          { type: "text", text: JSON.stringify({ error: res.code, message: res.message }) },
        ],
      });
    }
    return jsonRpcResult(id, {
      content: [{ type: "text", text: JSON.stringify(res.data) }],
    });
  }

  if (toolName === "export_report") {
    const args = ExportReportArgsSchema.safeParse(rawArgs);
    if (!args.success) {
      return jsonRpcError(id, -32602, "Invalid arguments for export_report.");
    }
    const res = await options.service.exportSiteData(
      options.principal,
      args.data.siteId,
      args.data.format,
    );
    if (!res.ok) {
      return jsonRpcResult(id, {
        isError: true,
        content: [
          { type: "text", text: JSON.stringify({ error: res.code, message: res.message }) },
        ],
      });
    }
    return jsonRpcResult(id, {
      content: [{ type: "text", text: res.data.body }],
    });
  }

  return jsonRpcError(id, -32601, `Unknown tool "${toolName}".`);
}
