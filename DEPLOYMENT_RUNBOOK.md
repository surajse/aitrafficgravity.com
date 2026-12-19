# Deployment runbook (future hosted phases)

## Stage 0: local-only

- Install from a clean checkout with the pinned package manager.
- Run fixture tests and local audit.
- No provider credentials or production account access required.

## Stage 1: static documentation/marketing site

- Confirm the current Hostinger Business plan permits the intended static deployment and domain setup; this account-specific entitlement is unknown.
- Build static assets in CI and preview locally.
- Use a staging subdomain only after the owner explicitly approves DNS changes. No DNS changes are authorized by this document.
- Check HTTPS, redirects, sitemap, robots and accessibility.

## Stage 2: Worker API prototype

- Create a separate Cloudflare development project/account or sandbox only after the owner explicitly approves connecting it.
- Validate `wrangler.jsonc` against the installed Wrangler schema.
- Pin a current `compatibility_date`; test dependencies under workerd/Vitest plugin.
- Create D1 schema migrations from versioned files. Apply to local/dev first.
- Add spending alerts/limits and monitor plan limits before using paid plan.
- Never deploy this step to production just because the agent reaches it.

## Stage 3: staging

- Staging gets separate database, domain, credentials, data and secrets.
- Seed only synthetic data.
- Run migration, smoke, tenant-isolation, auth and export tests.
- Check rate limiting, rollback and error alerts.

## Production release gate

A named human reviewer must explicitly approve: version, target account/project, target domain, migration list, user impact, expected cost, rollback path and monitoring window. Approval is scoped to this one deployment. Production deploy and DNS write are separate approvals.

## Rollback

- Stop rollout if smoke test fails, data consistency is suspect, authz regression appears or error thresholds breach the approved release criteria.
- Revert to last known-good application version using provider-supported rollback.
- Database rollback is not assumed safe; prefer forward corrective migration where destructive rollback could lose data.
- Validate data integrity and exportability, then communicate incident status.

## Backups and recovery

- Define RPO/RTO as proposed targets only after measuring workload and provider behavior.
- Automate backups where supported, protect them separately, document retention.
- Conduct a restore drill before production release and periodically thereafter.
- A backup that has never been restored is unverified.
