import {
  CRAWLER_EVIDENCE_LIMITATION,
  RequestObservationSchema,
  UA_UNVERIFIED_LIMITATION,
  type ConfidenceLevel,
  type EvidenceType,
  type RequestClassification,
  type RequestObservation,
} from "@aitrafficgravity/schemas";

export const UA_RULESET_VERSION = "ua-rules-1.0.0" as const;

export const UA_SPOOF_LIMITATION =
  "Token matching cannot detect spoofed or copied User-Agent headers and may produce false positives.";

export const UA_UNKNOWN_LIMITATION =
  "User-Agent was missing or did not match any known pattern in this ruleset and is retained as unknown.";

export type DeclaredCrawlerRole =
  | "model_training"
  | "search_indexing"
  | "user_initiated_fetch"
  | "ads_compliance"
  | "general_fetch";

export interface UaPatternRule {
  readonly id: string;
  readonly token: string;
  readonly providerLabel: string;
  readonly declaredRole: DeclaredCrawlerRole;
  readonly sourceUrl: string;
  readonly verifiedDate: string;
}

/**
 * Verified UA token catalog (checked 2026-12-19).
 *
 * IMPORTANT:
 * - `Google-Extended` is intentionally EXCLUDED because Google documents it strictly as a
 *   robots.txt product token, NOT an HTTP User-Agent string.
 * - Matches against this catalog are NEVER verified provider identity (ADR-003). Network-level
 *   verification (e.g. published IP ranges / forward-confirmed rDNS) is not implemented here.
 */
export const UA_PATTERN_CATALOG: readonly UaPatternRule[] = [
  {
    id: "openai.oai-searchbot",
    token: "oai-searchbot",
    providerLabel: "OpenAI",
    declaredRole: "search_indexing",
    sourceUrl: "https://developers.openai.com/api/docs/bots",
    verifiedDate: "2026-12-19",
  },
  {
    id: "openai.gptbot",
    token: "gptbot",
    providerLabel: "OpenAI",
    declaredRole: "model_training",
    sourceUrl: "https://developers.openai.com/api/docs/bots",
    verifiedDate: "2026-12-19",
  },
  {
    id: "openai.chatgpt-user",
    token: "chatgpt-user",
    providerLabel: "OpenAI",
    declaredRole: "user_initiated_fetch",
    sourceUrl: "https://developers.openai.com/api/docs/bots",
    verifiedDate: "2026-12-19",
  },
  {
    id: "openai.oai-adsbot",
    token: "oai-adsbot",
    providerLabel: "OpenAI",
    declaredRole: "ads_compliance",
    sourceUrl: "https://developers.openai.com/api/docs/bots",
    verifiedDate: "2026-12-19",
  },
  {
    id: "anthropic.claude-searchbot",
    token: "claude-searchbot",
    providerLabel: "Anthropic",
    declaredRole: "search_indexing",
    sourceUrl: "https://support.anthropic.com",
    verifiedDate: "2026-12-19",
  },
  {
    id: "anthropic.claudebot",
    token: "claudebot",
    providerLabel: "Anthropic",
    declaredRole: "model_training",
    sourceUrl: "https://support.anthropic.com",
    verifiedDate: "2026-12-19",
  },
  {
    id: "anthropic.claude-user",
    token: "claude-user",
    providerLabel: "Anthropic",
    declaredRole: "user_initiated_fetch",
    sourceUrl: "https://support.anthropic.com",
    verifiedDate: "2026-12-19",
  },
  {
    id: "google.googleother",
    token: "googleother",
    providerLabel: "Google",
    declaredRole: "general_fetch",
    sourceUrl: "https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers",
    verifiedDate: "2026-12-19",
  },
  {
    id: "google.googlebot",
    token: "googlebot",
    providerLabel: "Google",
    declaredRole: "search_indexing",
    sourceUrl: "https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers",
    verifiedDate: "2026-12-19",
  },
];

const GENERIC_BOT_TOKENS: readonly string[] = [
  "bot",
  "crawler",
  "spider",
  "slurp",
  "archiver",
  "scraper",
];

function isAsciiAlnum(code: number): boolean {
  return (code >= 0x30 && code <= 0x39) || (code >= 0x61 && code <= 0x7a);
}

/**
 * Linear, ReDoS-free case-insensitive token match requiring non-alphanumeric boundaries
 * around the matched token so e.g. "NotGPTBot" does not match "gptbot".
 */
function matchesTokenWithBoundary(lowerUa: string, token: string): boolean {
  let startIndex = 0;
  while (startIndex <= lowerUa.length - token.length) {
    const idx = lowerUa.indexOf(token, startIndex);
    if (idx === -1) {
      return false;
    }
    const beforeOk = idx === 0 || !isAsciiAlnum(lowerUa.charCodeAt(idx - 1));
    const afterPos = idx + token.length;
    const afterOk = afterPos >= lowerUa.length || !isAsciiAlnum(lowerUa.charCodeAt(afterPos));
    if (beforeOk && afterOk) {
      return true;
    }
    startIndex = idx + 1;
  }
  return false;
}

export interface UaClassificationResult {
  classification: RequestClassification;
  confidence: ConfidenceLevel;
  evidenceType: EvidenceType;
  rulesetVersion: string;
  matchedSignals: string[];
  limitations: string[];
}

/**
 * Classifies a self-declared HTTP User-Agent string strictly as unverified evidence (ADR-003).
 * Never emits `verified_provider_network` or `high` confidence.
 */
export function classifyUserAgent(userAgentClaim: string | null): UaClassificationResult {
  if (userAgentClaim === null) {
    return {
      classification: "unknown",
      confidence: "none",
      evidenceType: "unknown",
      rulesetVersion: UA_RULESET_VERSION,
      matchedSignals: [],
      limitations: [UA_UNKNOWN_LIMITATION, CRAWLER_EVIDENCE_LIMITATION],
    };
  }

  const normalized = userAgentClaim.trim().toLowerCase();
  if (normalized.length === 0) {
    return {
      classification: "unknown",
      confidence: "none",
      evidenceType: "unknown",
      rulesetVersion: UA_RULESET_VERSION,
      matchedSignals: [],
      limitations: [UA_UNKNOWN_LIMITATION, CRAWLER_EVIDENCE_LIMITATION],
    };
  }

  const matchedRules: UaPatternRule[] = [];
  for (const rule of UA_PATTERN_CATALOG) {
    if (matchesTokenWithBoundary(normalized, rule.token)) {
      matchedRules.push(rule);
    }
  }

  if (matchedRules.length > 0) {
    const signals = matchedRules.map((rule) => `ua_pattern:${rule.id}:role=${rule.declaredRole}`);
    const limitations = [
      UA_UNVERIFIED_LIMITATION,
      UA_SPOOF_LIMITATION,
      CRAWLER_EVIDENCE_LIMITATION,
    ];
    if (matchedRules.length > 1) {
      limitations.push(
        "Multiple known crawler tokens appeared in the same User-Agent string; treat attribution as ambiguous.",
      );
    }
    return {
      classification: "known_ua_pattern_unverified",
      confidence: "low",
      evidenceType: "user_agent_string",
      rulesetVersion: UA_RULESET_VERSION,
      matchedSignals: signals.slice(0, 20),
      limitations,
    };
  }

  const matchedGeneric: string[] = [];
  for (const token of GENERIC_BOT_TOKENS) {
    if (normalized.includes(token)) {
      matchedGeneric.push(`generic_ua_token:${token}`);
    }
  }

  if (matchedGeneric.length > 0) {
    return {
      classification: "generic_bot",
      confidence: "low",
      evidenceType: "user_agent_string",
      rulesetVersion: UA_RULESET_VERSION,
      matchedSignals: matchedGeneric.slice(0, 20),
      limitations: [UA_UNVERIFIED_LIMITATION, UA_SPOOF_LIMITATION, CRAWLER_EVIDENCE_LIMITATION],
    };
  }

  return {
    classification: "unknown",
    confidence: "none",
    evidenceType: "unknown",
    rulesetVersion: UA_RULESET_VERSION,
    matchedSignals: [],
    limitations: [UA_UNKNOWN_LIMITATION, CRAWLER_EVIDENCE_LIMITATION],
  };
}

/**
 * Pure helper that classifies a parsed RequestObservation using UA-only rules and validates
 * the resulting observation against RequestObservationSchema (fail closed).
 */
export function classifyRequestObservation(observation: RequestObservation): RequestObservation {
  const result = classifyUserAgent(observation.userAgentClaim);
  return RequestObservationSchema.parse({
    ...observation,
    classification: result.classification,
    confidence: result.confidence,
    evidenceType: result.evidenceType,
    rulesetVersion: result.rulesetVersion,
    matchedSignals: result.matchedSignals,
    limitations: result.limitations,
  });
}
