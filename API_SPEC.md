# API specification (design draft)

This file is a contract proposal, not a statement that the endpoints exist. Final OpenAPI must be generated/validated from the implemented code and versioned with schema changes.

## Conventions

- Prefix `/api/v1`.
- JSON UTF-8; request/response schemas versioned.
- Auth required for every hosted endpoint except health and explicitly public AXP pages.
- Use opaque IDs; reject unknown fields where practical; set body and pagination limits.
- Return `request_id` for support and redacted logs.
- Use cursor pagination; do not accept arbitrary SQL, arbitrary URLs for server-side fetch, or arbitrary paths.

## Proposed endpoints

| Method | Route | Purpose | Phase |
|---|---|---|---|
| GET | `/health` | Process health only; no secret/config disclosure | hosted API |
| POST | `/api/v1/sites` | Register a site after owner verification | hosted dashboard |
| POST | `/api/v1/sites/{site_id}/verification` | Start/confirm ownership proof | hosted dashboard |
| POST | `/api/v1/import-batches` | Create metadata for authorized log import | telemetry |
| POST | `/api/v1/import-batches/{id}/complete` | Submit parser counts/checksum/summary | telemetry |
| GET | `/api/v1/sites/{site_id}/observations` | Filter normalized observations | telemetry |
| GET | `/api/v1/sites/{site_id}/metrics` | Return grouped counts with evidence dimensions | dashboard |
| GET | `/api/v1/sites/{site_id}/audits/{audit_id}` | Read audit findings | dashboard |
| GET | `/api/v1/sites/{site_id}/exports` | Export data under retention/auth rules | dashboard |
| GET | `/axp/{site_key}/{path}` | Public representation if explicitly enabled | AXP future |
| POST | `/mcp` | Streamable HTTP MCP transport | MCP future |

## Example observation response

```json
{
  "schema_version": "1.0",
  "data": [{
    "id": "obs_opaque",
    "observed_at": "2026-12-19T00:00:00Z",
    "classification": "known_ua_pattern_unverified",
    "confidence": "low",
    "evidence_type": "user_agent_string",
    "user_agent_claim": "example crawler UA",
    "ruleset_version": "ua-rules-2026-12-01",
    "limitations": ["User-Agent is self-declared and can be spoofed."]
  }],
  "page": {"next_cursor": null},
  "request_id": "req_opaque"
}
```

## Error taxonomy

- `400 invalid_request`: schema or query invalid.
- `401 unauthenticated`: no valid principal.
- `403 forbidden`: principal lacks site permission.
- `404 not_found`: resource not visible to principal.
- `409 conflict`: import/idempotency conflict.
- `413 payload_too_large`: request/file exceeds cap.
- `422 invalid_source`: source log format cannot be safely interpreted.
- `429 rate_limited`: retry according to `Retry-After`.
- `500 internal_error`: generic error with request ID; no stack/secret leakage.

## Authorization notes

Every operation resolves the authenticated principal and required membership before loading data. A random valid site ID is not authorization. Public AXP routes use explicit public-site configuration and a separate read path. MCP tools invoke the same service layer, never a bypass route.

## Idempotency / retries

Import creation and completion accept an idempotency key scoped to principal/site. Webhooks (future billing) must verify signatures, timestamps, replay window and event uniqueness. Retries must not duplicate observations or subscription state.

## OpenAPI implementation rule

Antigravity must produce `openapi.yaml` from the selected framework/schema source, validate it in CI, and add contract tests. Do not present this Markdown route table as an executable OpenAPI document.
