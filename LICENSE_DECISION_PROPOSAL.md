# License Decision Proposal

> **Status: PENDING HUMAN APPROVAL — NOT LEGAL ADVICE.**  
> No `LICENSE` file has been created and no `"license"` field has been set in `package.json` (`ADR-007`). This document summarizes trade-offs for the project owner (and an appropriate adult/legal adviser if needed) to make an informed decision before creating a public repository or publishing packages.

## Context

- AITrafficGravity is planned as an open-source, developer-first local CLI and telemetry import tool, with optional future hosted SaaS capabilities (dashboard, collaboration, retention, support).
- Current workspace uses private `@aitrafficgravity/*` packages with zero runtime dependencies (only devDependencies: `typescript`, `@types/node`, `eslint`, `@eslint/js`, `typescript-eslint`, `prettier`).
- See `LICENSE_AND_GOVERNANCE.md` and `DECISIONS.md` (`ADR-007`).

## Options Compared

| Option | Type | Key Advantages | Key Trade-offs | Fit for AITrafficGravity |
| --- | --- | --- | --- | --- |
| **Apache-2.0** (candidate) | Permissive + express patent grant | Widely trusted by developers and enterprises; express patent license/retaliation clause; allows commercial hosting and forks; clear notice preservation rules. | Slightly longer license text (`NOTICE` handling); third parties can commercially host unmodified/modified code without contributing back. | **Strong candidate** for CLI/core if broad adoption and patent clarity are priorities. |
| **MIT** | Permissive | Very short and familiar; minimal friction for contributors and adopters. | No express patent grant or patent retaliation clause. | Reasonable alternative, but weaker patent posture than Apache-2.0. |
| **MPL-2.0** | Weak (file-level) copyleft | Requires sharing modifications to existing MPL-licensed files while allowing separate proprietary/hosted modules in the same product. | More friction for some corporate legal reviews than MIT/Apache-2.0; requires clear file-level boundary management. | Viable if file-level reciprocity is desired without full AGPL scope. |
| **AGPL-3.0** | Strong (network) copyleft | Discourages closed-source hosted forks offering the code directly as a competing SaaS without releasing modifications. | Higher adoption friction for enterprise users and agencies; complicates embedding CLI/schemas in proprietary toolchains; dual-licensing typically requires a CLA. | Poor fit for a widely adopted developer CLI/schema package unless strong SaaS protection outweighs adoption friction. |

## Additional Governance Questions to Decide Together

1. **Contributor Agreement (DCO vs. CLA):**
   - **DCO (Developer Certificate of Origin)** is lightweight and sufficient if the project stays Apache-2.0/MIT without relicensing plans.
   - **CLA** adds contributor friction and legal overhead; consider only if relicensing or dual-licensing is genuinely required.
2. **Trademark Policy:**
   - Open-source code licenses generally do **not** grant trademark rights to the `AITrafficGravity` name or `aitrafficgravity.com` brand. Define basic trademark rules before public release.
3. **Open-Core Boundaries:**
   - Per `LICENSE_AND_GOVERNANCE.md`, keep the CLI genuinely useful rather than artificially crippled. Document clearly which future modules (if any) are open-source vs. hosted-only/proprietary.
4. **Dependency License Audit:**
   - Run a dependency license check across `pnpm-lock.yaml` before publishing any release (no copyleft incompatibility review has been executed yet).
5. **Legal Entity / Copyright Holder:**
   - Confirm exact copyright holder name and age/legal-signing eligibility before publishing a `LICENSE` file or entering agreements.

## Recommendation (Non-Binding)

Evaluate **Apache-2.0** with **no CLA initially** (or lightweight DCO) for the public CLI and shared schemas/parsers, keeping trademark rights separate and documenting any future hosted-only components transparently.

## Required Human Action Before Implementing

1. Review options above (with legal counsel as appropriate).
2. Confirm exact license identifier and copyright holder string.
3. Approve adding `LICENSE` (and `NOTICE` if Apache-2.0) and setting `"license"` in workspace `package.json` files as a separate task.
