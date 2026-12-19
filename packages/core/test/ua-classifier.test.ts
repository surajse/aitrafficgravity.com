import {
  CRAWLER_EVIDENCE_LIMITATION,
  TELEMETRY_SCHEMA_VERSION,
  UA_UNVERIFIED_LIMITATION,
  type RequestObservation,
} from "@aitrafficgravity/schemas";
import { describe, expect, it } from "vitest";
import {
  UA_PATTERN_CATALOG,
  UA_RULESET_VERSION,
  UA_SPOOF_LIMITATION,
  UA_UNKNOWN_LIMITATION,
  classifyRequestObservation,
  classifyUserAgent,
} from "../src/index.js";

const SAMPLE_SHA256 = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function createUnclassifiedObservation(userAgentClaim: string | null): RequestObservation {
  return {
    schemaVersion: TELEMETRY_SCHEMA_VERSION,
    id: "obs_ua_001",
    siteId: null,
    importBatchId: "batch_ua_001",
    evidenceCategory: "crawler_request",
    observedAt: "2026-12-19T10:00:00.000Z",
    method: "GET",
    normalizedPath: "/docs",
    statusCode: 200,
    userAgentClaim,
    refererHost: null,
    bytesSent: 1024,
    classification: "unknown",
    confidence: "none",
    evidenceType: "unknown",
    rulesetVersion: "unclassified-0.0.0",
    matchedSignals: [],
    limitations: [CRAWLER_EVIDENCE_LIMITATION],
    sourceRecordFingerprint: SAMPLE_SHA256,
  };
}

describe("classifyUserAgent (ADR-003)", () => {
  it("labels OpenAI, Anthropic, and Google UA patterns as unverified with distinct declared roles", () => {
    const cases: Array<{ ua: string; expectedSignal: string }> = [
      {
        ua: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.4; +https://openai.com/gptbot",
        expectedSignal: "ua_pattern:openai.gptbot:role=model_training",
      },
      {
        ua: "Mozilla/5.0; compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot",
        expectedSignal: "ua_pattern:openai.oai-searchbot:role=search_indexing",
      },
      {
        ua: "Mozilla/5.0; compatible; ChatGPT-User/1.0; +https://openai.com/bot",
        expectedSignal: "ua_pattern:openai.chatgpt-user:role=user_initiated_fetch",
      },
      {
        ua: "Mozilla/5.0; compatible; OAI-AdsBot/1.0; +https://openai.com/adsbot",
        expectedSignal: "ua_pattern:openai.oai-adsbot:role=ads_compliance",
      },
      {
        ua: "Mozilla/5.0 (compatible; ClaudeBot/1.0)",
        expectedSignal: "ua_pattern:anthropic.claudebot:role=model_training",
      },
      {
        ua: "Mozilla/5.0 (compatible; Claude-SearchBot/1.0)",
        expectedSignal: "ua_pattern:anthropic.claude-searchbot:role=search_indexing",
      },
      {
        ua: "Mozilla/5.0 (compatible; Claude-User/1.0)",
        expectedSignal: "ua_pattern:anthropic.claude-user:role=user_initiated_fetch",
      },
      {
        ua: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        expectedSignal: "ua_pattern:google.googlebot:role=search_indexing",
      },
      {
        ua: "Mozilla/5.0 (compatible; GoogleOther)",
        expectedSignal: "ua_pattern:google.googleother:role=general_fetch",
      },
    ];

    for (const tc of cases) {
      const result = classifyUserAgent(tc.ua);
      expect(result.classification).toBe("known_ua_pattern_unverified");
      expect(result.confidence).toBe("low");
      expect(result.evidenceType).toBe("user_agent_string");
      expect(result.rulesetVersion).toBe(UA_RULESET_VERSION);
      expect(result.matchedSignals).toEqual([tc.expectedSignal]);
      expect(result.limitations).toContain(UA_UNVERIFIED_LIMITATION);
      expect(result.limitations).toContain(UA_SPOOF_LIMITATION);
      expect(result.limitations).toContain(CRAWLER_EVIDENCE_LIMITATION);
    }
  });

  it("does not include Google-Extended as a UA matcher (robots.txt token only)", () => {
    expect(UA_PATTERN_CATALOG.some((rule) => rule.token.includes("google-extended"))).toBe(false);
    const result = classifyUserAgent("Google-Extended");
    expect(result.classification).toBe("unknown");
    expect(result.confidence).toBe("none");
    expect(result.evidenceType).toBe("unknown");
  });

  it("prevents glued prefix false matches and labels spoofed/generic bots as unverified generic_bot", () => {
    const cases = [
      "NotGPTBot/1.0",
      "SpoofedExampleSearchBot/1.0 (+https://example.net/not-official)",
      "GenericSyntheticBot/1.0 (+https://example.com/bot)",
      "ExampleCrawler/2.0",
    ];
    for (const ua of cases) {
      const result = classifyUserAgent(ua);
      expect(result.classification).toBe("generic_bot");
      expect(result.confidence).toBe("low");
      expect(result.evidenceType).toBe("user_agent_string");
      expect(result.limitations).toContain(UA_UNVERIFIED_LIMITATION);
      expect(result.limitations).toContain(UA_SPOOF_LIMITATION);
    }
  });

  it("flags ambiguous multi-token UA strings explicitly", () => {
    const result = classifyUserAgent("GPTBot/1.4 OAI-SearchBot/1.4");
    expect(result.classification).toBe("known_ua_pattern_unverified");
    expect(result.confidence).toBe("low");
    expect(result.matchedSignals.length).toBe(2);
    expect(result.limitations.some((line) => line.includes("ambiguous"))).toBe(true);
  });

  it("retains null, empty, whitespace, and unmatched UAs as unknown", () => {
    const cases: Array<string | null> = [
      null,
      "",
      "   ",
      "Mozilla/5.0 (compatible; ExampleBrowser/1.0)",
      "Mozilla/5.0 (compatible; UnknownClient/0.1)",
    ];
    for (const ua of cases) {
      const result = classifyUserAgent(ua);
      expect(result.classification).toBe("unknown");
      expect(result.confidence).toBe("none");
      expect(result.evidenceType).toBe("unknown");
      expect(result.matchedSignals).toEqual([]);
      expect(result.limitations).toContain(UA_UNKNOWN_LIMITATION);
      expect(result.limitations).toContain(CRAWLER_EVIDENCE_LIMITATION);
    }
  });

  it("classifies RequestObservation purely and deterministically without mutating input", () => {
    const input = createUnclassifiedObservation("GPTBot/1.4 (+https://openai.com/gptbot)");
    const first = classifyRequestObservation(input);
    const second = classifyRequestObservation(input);

    expect(second).toEqual(first);
    expect(input.classification).toBe("unknown");
    expect(input.confidence).toBe("none");
    expect(first.classification).toBe("known_ua_pattern_unverified");
    expect(first.confidence).toBe("low");
    expect(first.evidenceType).toBe("user_agent_string");
    expect(first.rulesetVersion).toBe(UA_RULESET_VERSION);
  });
});
