import { describe, expect, it } from "vitest";
import { TELEMETRY_SCHEMA_VERSION, type RequestObservation } from "@aitrafficgravity/schemas";
import { UA_RULESET_VERSION } from "@aitrafficgravity/core";
import app, { API_SERVICE_NAME, API_VERSION, MAX_CLASSIFY_BODY_BYTES } from "../src/index.js";

const SAMPLE_SHA256 = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function makeObservation(overrides: Partial<RequestObservation> = {}): RequestObservation {
  return {
    schemaVersion: TELEMETRY_SCHEMA_VERSION,
    id: "obs_workerd_001",
    siteId: null,
    importBatchId: "batch_workerd_001",
    evidenceCategory: "crawler_request",
    observedAt: "2026-12-19T12:00:00.000Z",
    method: "GET",
    normalizedPath: "/docs",
    statusCode: 200,
    userAgentClaim: "Mozilla/5.0; compatible; GPTBot/1.4; +https://openai.com/gptbot",
    refererHost: null,
    bytesSent: 512,
    classification: "unknown",
    confidence: "none",
    evidenceType: "unknown",
    rulesetVersion: "unclassified-0.0.0",
    matchedSignals: [],
    limitations: ["Awaiting classification."],
    sourceRecordFingerprint: SAMPLE_SHA256,
    ...overrides,
  };
}

describe("apps/api Hono Worker (workerd runtime)", () => {
  it("returns minimal health payload with X-Request-Id", async () => {
    const res = await app.fetch(new Request("http://local.test/health"));
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Request-Id")).toMatch(/^[A-Za-z0-9._:-]{1,64}$/);
    expect(await res.json()).toEqual({
      ok: true,
      service: API_SERVICE_NAME,
      version: API_VERSION,
    });
  });

  it("echoes valid X-Request-Id and replaces invalid header values", async () => {
    const valid = await app.fetch(
      new Request("http://local.test/health", {
        headers: { "X-Request-Id": "req_safe_123" },
      }),
    );
    expect(valid.headers.get("X-Request-Id")).toBe("req_safe_123");

    const invalid = await app.fetch(
      new Request("http://local.test/health", {
        headers: { "X-Request-Id": "bad id with spaces;drop" },
      }),
    );
    expect(invalid.headers.get("X-Request-Id")).not.toBe("bad id with spaces;drop");
    expect(invalid.headers.get("X-Request-Id")?.length).toBeGreaterThan(8);
  });

  it("classifies valid observations inside workerd using shared schemas and core rules", async () => {
    const res = await app.fetch(
      new Request("http://local.test/api/v1/classify-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ observations: [makeObservation()] }),
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      schema_version: string;
      ruleset_version: string;
      data: RequestObservation[];
      request_id: string;
    };
    expect(body.schema_version).toBe(TELEMETRY_SCHEMA_VERSION);
    expect(body.ruleset_version).toBe(UA_RULESET_VERSION);
    expect(body.data.length).toBe(1);
    expect(body.data[0]?.classification).toBe("known_ua_pattern_unverified");
    expect(body.data[0]?.confidence).toBe("low");
    expect(body.data[0]?.evidenceType).toBe("user_agent_string");
    expect(body.request_id.length).toBeGreaterThan(0);
  });

  it("rejects malformed JSON, ADR-003 spoofed claims, unknown keys, and empty arrays with 400", async () => {
    const badPayloads = [
      "{not json",
      JSON.stringify({ observations: [] }),
      JSON.stringify({
        observations: [
          makeObservation({
            evidenceType: "user_agent_string",
            classification: "verified_provider_network",
            confidence: "high",
          }),
        ],
      }),
      JSON.stringify({
        observations: [{ ...makeObservation(), ip: "192.0.2.1" }],
      }),
    ];

    for (const payload of badPayloads) {
      const res = await app.fetch(
        new Request("http://local.test/api/v1/classify-preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
        }),
      );
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: string; request_id: string };
      expect(body.error).toBe("invalid_request");
      expect(body.request_id.length).toBeGreaterThan(0);
    }
  });

  it("rejects oversized request bodies with 413", async () => {
    const oversized = JSON.stringify({ pad: "x".repeat(MAX_CLASSIFY_BODY_BYTES + 100) });
    const res = await app.fetch(
      new Request("http://local.test/api/v1/classify-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: oversized,
      }),
    );
    expect(res.status).toBe(413);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("payload_too_large");
  });
});
