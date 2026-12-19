# License and open-source governance

## License recommendation to evaluate

**Apache-2.0** is a reasonable default candidate for a permissive developer tool because it includes an express patent grant. This is a recommendation, not legal advice or a decision already made. Before selecting, review dependency licenses, contributor copyright/CLA policy, trademark policy and any hosted-service distinction with an appropriate adult/legal adviser.

## Governance baseline

- Public roadmap with scoped milestones and decision records.
- CONTRIBUTING guide with tests, formatting, security disclosure and docs expectations.
- Code of Conduct and security policy (`SECURITY.md`) with a private vulnerability-report channel.
- Maintainers review permission/supply-chain changes.
- Release tags are signed where feasible; published packages are built from reviewed commits.
- No user secrets, production logs, personal data or private customer fixtures in the repo.
- Community contributions must include provenance/license for test fixtures and documentation.

## Open-core caution

Do not make the CLI artificially weak to force SaaS conversion. Monetize hosting, team workflows, operational convenience, retention, collaboration and support only after validating demand. Publish which features are open, hosted-only and why. Maintain export and self-host migration paths.

## Human approvals

The founder/account owner approves license, public repository creation, trademark/domain publication, paid services, provider account permissions, release publication and any change that creates legal or financial obligations.
