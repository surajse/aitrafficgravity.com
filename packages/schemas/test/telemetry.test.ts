import { describe, expect, it } from "vitest";
import {
  ANSWER_SAMPLE_LIMITATION,
  AnswerObservationSchema,
  CRAWLER_EVIDENCE_LIMITATION,
  ImportBatchSchema,
  NormalizedPathSchema,
  RefererHostSchema,
  RequestObservationSchema,
  TELEMETRY_SCHEMA_VERSION,
  TrafficEvidenceCategorySchema,
  UA_UNVERIFIED_LIMITATION,
  type ImportBatch,
  type RequestObservation,
} from "../src/index.js";

const SAMPLE_SHA256 = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function createValidImportBatch(): Record<string, unknown> {
  return {
    schemaVersion: TELEMETRY_SCHEMA_VERSION,
    id: "batch_001",
    sourceKind: "nginx_combined",
    sourceSchemaVersion: "nginx-combined-1",
    parserVersion: "0.0.0",
    fileSha256: SAMPLE_SHA256,
    startedAt: "2026-12-19T12:00:00Z",
    completedAt: "2026-12-19T12:00:02Z",
    rowsSeen: 10,
    rowsAccepted: 8,
    rowsRejected: 2,
    timezoneAssumption: "UTC",
    status: "completed",
  };
}

function createValidRequestObservation(): Record<string, unknown> {
  return {
    schemaVersion: TELEMETRY_SCHEMA_VERSION,
    id: "obs_001",
    importBatchId: "batch_001",
    evidenceCategory: "crawler_request",
    observedAt: "2026-12-19T12:00:01Z",
    method: "GET",
    normalizedPath: "/docs/getting-started",
    statusCode: 200,
    userAgentClaim: "ExampleBot/1.0 (+https://example.com/bot)",
    classification: "known_ua_pattern_unverified",
    confidence: "low",
    evidenceType: "user_agent_string",
    rulesetVersion: "ua-rules-0.0.0",
    matchedSignals: ["ua_token:ExampleBot"],
    limitations: [UA_UNVERIFIED_LIMITATION],
    sourceRecordFingerprint: SAMPLE_SHA256,
  };
}

describe("TrafficEvidenceCategorySchema (ADR-004)", () => {
  it("defines exactly three distinct evidence families", () => {
    expect(TrafficEvidenceCategorySchema.options).toEqual([
      "crawler_request",
      "human_referral",
      "sampled_answer_observation",
    ]);
  });
});

describe("NormalizedPathSchema and RefererHostSchema", () => {
  it("accepts clean normalized paths and rejects query strings, fragments, backslashes, or control chars", () => {
    expect(NormalizedPathSchema.safeParse("/").success).toBe(true);
    expect(NormalizedPathSchema.safeParse("/docs/api").success).toBe(true);
    expect(NormalizedPathSchema.safeParse("*").success).toBe(true);

    const rejected = [
      "docs/no-leading-slash",
      "/search?q=secret",
      "/docs#section",
      "/docs\\traversal",
      "/docs\nnewline",
      "",
    ];
    for (const candidate of rejected) {
      expect(NormalizedPathSchema.safeParse(candidate).success).toBe(false);
    }
  });

  it("accepts minimized lowercase DNS hostnames and rejects full URLs, ports, paths, or credentials", () => {
    expect(RefererHostSchema.safeParse("example.com").success).toBe(true);
    expect(RefererHostSchema.safeParse("sub.example.org").success).toBe(true);

    const rejected = [
      "Example.COM",
      "https://example.com",
      "example.com/path",
      "example.com?ref=1",
      "example.com#frag",
      "example.com:443",
      "user@example.com",
      "-bad.example.com",
      "bad-.example.com",
      "a".repeat(254),
      "bad host.com",
    ];
    for (const candidate of rejected) {
      expect(RefererHostSchema.safeParse(candidate).success).toBe(false);
    }
  });
});

describe("ImportBatchSchema", () => {
  it("parses valid completed and pending batches with minimized defaults", () => {
    const completed: ImportBatch = ImportBatchSchema.parse(createValidImportBatch());
    expect(completed.siteId).toBeNull();
    expect(completed.rawContentRetained).toBe(false);
    expect(ImportBatchSchema.parse(JSON.parse(JSON.stringify(completed)))).toEqual(completed);

    const pending = ImportBatchSchema.parse({
      ...createValidImportBatch(),
      completedAt: null,
      rowsSeen: 5,
      rowsAccepted: 2,
      rowsRejected: 1,
      status: "pending",
    });
    expect(pending.completedAt).toBeNull();
    expect(pending.status).toBe("pending");
  });

  it("rejects raw content retention, unknown fields, bad digests, reversed times, and inconsistent counts", () => {
    expect(
      ImportBatchSchema.safeParse({ ...createValidImportBatch(), rawContentRetained: true })
        .success,
    ).toBe(false);

    expect(
      ImportBatchSchema.safeParse({ ...createValidImportBatch(), rawLines: ["line"] }).success,
    ).toBe(false);

    expect(
      ImportBatchSchema.safeParse({ ...createValidImportBatch(), fileSha256: "NOT-HEX" }).success,
    ).toBe(false);

    expect(
      ImportBatchSchema.safeParse({
        ...createValidImportBatch(),
        startedAt: "2026-12-19T12:05:00Z",
        completedAt: "2026-12-19T12:00:00Z",
      }).success,
    ).toBe(false);

    expect(
      ImportBatchSchema.safeParse({
        ...createValidImportBatch(),
        status: "completed",
        completedAt: null,
      }).success,
    ).toBe(false);

    expect(
      ImportBatchSchema.safeParse({
        ...createValidImportBatch(),
        rowsSeen: 10,
        rowsAccepted: 7,
        rowsRejected: 4,
      }).success,
    ).toBe(false);

    expect(
      ImportBatchSchema.safeParse({
        ...createValidImportBatch(),
        rowsSeen: 10,
        rowsAccepted: 7,
        rowsRejected: 1,
        status: "completed",
      }).success,
    ).toBe(false);

    expect(
      ImportBatchSchema.safeParse({ ...createValidImportBatch(), schemaVersion: "2.0.0" }).success,
    ).toBe(false);
  });
});

describe("RequestObservationSchema", () => {
  it("parses valid unverified crawler observations, network-verified observations, and human referrals", () => {
    const uaObs: RequestObservation = RequestObservationSchema.parse(
      createValidRequestObservation(),
    );
    expect(uaObs.siteId).toBeNull();
    expect(uaObs.refererHost).toBeNull();
    expect(uaObs.bytesSent).toBeNull();
    expect(RequestObservationSchema.parse(JSON.parse(JSON.stringify(uaObs)))).toEqual(uaObs);

    const defaultLimitObs = RequestObservationSchema.parse({
      ...createValidRequestObservation(),
      limitations: undefined,
    });
    expect(defaultLimitObs.limitations).toEqual([CRAWLER_EVIDENCE_LIMITATION]);

    const verifiedIpObs = RequestObservationSchema.parse({
      ...createValidRequestObservation(),
      classification: "verified_provider_network",
      confidence: "high",
      evidenceType: "provider_ip_range",
    });
    expect(verifiedIpObs.classification).toBe("verified_provider_network");

    const verifiedRdnsObs = RequestObservationSchema.parse({
      ...createValidRequestObservation(),
      classification: "verified_provider_network",
      confidence: "high",
      evidenceType: "reverse_dns_and_forward_confirm",
    });
    expect(verifiedRdnsObs.evidenceType).toBe("reverse_dns_and_forward_confirm");

    const referralObs = RequestObservationSchema.parse({
      ...createValidRequestObservation(),
      evidenceCategory: "human_referral",
      classification: "human_or_unknown",
      confidence: "medium",
      evidenceType: "http_referer",
      refererHost: "example.org",
    });
    expect(referralObs.refererHost).toBe("example.org");
  });

  it("enforces ADR-003: user_agent_string cannot claim verified_provider_network or high confidence", () => {
    expect(
      RequestObservationSchema.safeParse({
        ...createValidRequestObservation(),
        evidenceType: "user_agent_string",
        classification: "verified_provider_network",
        confidence: "low",
      }).success,
    ).toBe(false);

    expect(
      RequestObservationSchema.safeParse({
        ...createValidRequestObservation(),
        evidenceType: "user_agent_string",
        classification: "known_ua_pattern_unverified",
        confidence: "high",
      }).success,
    ).toBe(false);

    expect(
      RequestObservationSchema.safeParse({
        ...createValidRequestObservation(),
        evidenceType: "unknown",
        classification: "verified_provider_network",
        confidence: "medium",
      }).success,
    ).toBe(false);

    expect(
      RequestObservationSchema.safeParse({
        ...createValidRequestObservation(),
        evidenceType: "unknown",
        classification: "unknown",
        confidence: "high",
      }).success,
    ).toBe(false);
  });

  it("enforces ADR-004 category separation", () => {
    expect(
      RequestObservationSchema.safeParse({
        ...createValidRequestObservation(),
        evidenceCategory: "sampled_answer_observation",
      }).success,
    ).toBe(false);

    expect(
      RequestObservationSchema.safeParse({
        ...createValidRequestObservation(),
        evidenceType: "manual_sample",
      }).success,
    ).toBe(false);

    expect(
      RequestObservationSchema.safeParse({
        ...createValidRequestObservation(),
        evidenceCategory: "crawler_request",
        evidenceType: "http_referer",
        refererHost: "example.org",
      }).success,
    ).toBe(false);

    expect(
      RequestObservationSchema.safeParse({
        ...createValidRequestObservation(),
        evidenceCategory: "human_referral",
        refererHost: null,
      }).success,
    ).toBe(false);
  });

  it("rejects IP, cookie, auth header, query string, body, and control characters", () => {
    const forbiddenKeys: Array<Record<string, unknown>> = [
      { ip: "192.0.2.1" },
      { clientIp: "192.0.2.1" },
      { cookie: "sid=synthetic" },
      { authorization: "Bearer synthetic" },
      { queryString: "token=synthetic" },
      { body: "raw" },
    ];
    for (const extra of forbiddenKeys) {
      expect(
        RequestObservationSchema.safeParse({ ...createValidRequestObservation(), ...extra })
          .success,
      ).toBe(false);
    }

    expect(
      RequestObservationSchema.safeParse({
        ...createValidRequestObservation(),
        normalizedPath: "/docs?token=synthetic",
      }).success,
    ).toBe(false);

    expect(
      RequestObservationSchema.safeParse({
        ...createValidRequestObservation(),
        userAgentClaim: "Bot\r\nInjected: 1",
      }).success,
    ).toBe(false);
  });
});

describe("AnswerObservationSchema (ADR-004)", () => {
  it("parses a valid sampled answer observation with defaults and rejects unknown keys or query URLs", () => {
    const parsed = AnswerObservationSchema.parse({
      schemaVersion: TELEMETRY_SCHEMA_VERSION,
      id: "ans_001",
      observedAt: "2026-12-19T12:10:00Z",
      providerProduct: "Example Answer Product",
      modelLabelAsReported: "example-model-label",
      promptTemplateId: "prompt_001",
      locale: "en-US",
      runMethod: "manual",
      resultHash: SAMPLE_SHA256,
      citationUrlPresent: true,
      evidenceUrl: "https://example.com/docs",
    });

    expect(parsed.evidenceCategory).toBe("sampled_answer_observation");
    expect(parsed.evidenceType).toBe("manual_sample");
    expect(parsed.limitations).toEqual([ANSWER_SAMPLE_LIMITATION]);

    expect(
      AnswerObservationSchema.safeParse({
        ...parsed,
        extraKey: "disallowed",
      }).success,
    ).toBe(false);

    expect(
      AnswerObservationSchema.safeParse({
        ...parsed,
        evidenceUrl: "https://example.com/docs?token=secret",
      }).success,
    ).toBe(false);
  });
});
