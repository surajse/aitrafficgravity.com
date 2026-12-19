# OpenAPI implementation notes

1. Use OpenAPI 3.1.0 or the currently supported version selected during implementation; verify generator and validator compatibility before adopting.
2. Keep request/response JSON Schemas in `packages/schemas` and use them for runtime validation and documentation where possible.
3. Use `operationId` values stable enough for SDK generation: `createSite`, `createImportBatch`, `completeImportBatch`, `listObservations`, `getSiteMetrics`, `getAuditRun`, `createExport`.
4. Model confidence and evidence as enums with extension strategy; unknown values must not crash older clients.
5. Document pagination, rate limits, retention, timezone, sampling and source provenance.
6. Do not expose `user_agent_claim` as verified identity. Include `confidence`, `evidence_type`, `ruleset_version` and `limitations` in every affected response.
7. Validate the spec in CI; diff it on every endpoint change; require docs and tests for breaking changes.
