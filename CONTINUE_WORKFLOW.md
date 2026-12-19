# Antigravity “continue” workflow

## Contract

When the user sends only **`continue`**, the agent must inspect durable repository state and execute exactly one next unblocked, non-destructive task. It must create a detailed internal task prompt for itself, execute it, run relevant checks, update state and pause with the next task prompt. The agent must not require the user to invent the next technical step.

## Startup reads (every turn, not only first turn)

1. `AGENTS.md` and workspace rules.
2. `PROJECT_STATE.md`, `CONTINUE.md`, `TASKS.md`, `BUGS.md`.
3. `git status --short --branch`, current branch, recent commits and diff.
4. Package scripts and lockfile; determine actual repository state rather than assuming a previous answer was executed.
5. Most recent test/lint/typecheck/build outputs, if recorded. Re-run checks for changed code before continuing.

## Task selection algorithm

- Select the first `READY` task whose dependencies are `DONE` and whose scope is bounded.
- Read its acceptance criteria and linked design decisions.
- Generate a task-specific engineering prompt: context, target files, constraints, implementation plan, tests, risks, exact done criteria.
- Do only that task. Do not opportunistically start unrelated features or rewrite architecture.
- If requirements conflict, security assumptions are unclear, or no safe next task exists, mark `BLOCKED`, explain the conflict and ask one focused question or request an explicit decision.

## Execution loop

1. Inspect relevant code and tests; reproduce existing failure before patching.
2. Write/extend a test first where feasible.
3. Make the smallest coherent code change.
4. Run formatter, linter, typecheck, relevant unit/integration/E2E tests, build, and security/dependency checks applicable to the change.
5. If a test fails, do not hide, skip, weaken, delete or mark it flaky without evidence. Diagnose and fix; rerun the full relevant regression set.
6. Review `git diff` for secrets, unsafe commands, generated noise, accidental data collection and unrelated changes.
7. Update docs/API/schema/migrations/tests in the same task.
8. Update `TASKS.md`, `BUGS.md`, `PROJECT_STATE.md`, `CONTINUE.md` with actual outcomes.
9. Commit only if the repository has a clear commit policy and no user changes would be swept in. Never commit secrets. A commit is not a release.
10. Pause. Do not start the next task in the same `continue` turn.

## Bug lifecycle

Each bug record includes ID, severity (`P0` to `P3`), environment, exact reproduction, expected/actual behavior, logs without secrets, root cause status, fix commit, regression test and verification date. `P0`/`P1` security/data-loss/authz defects block release. Unresolved defects remain visible. An agent cannot claim “all bugs fixed”; it may claim only the recorded test suite passed in the recorded environment.

## Stop / approval gates

The agent must stop **before** any of these actions and request a separate, explicit, scoped approval:
- production deployment, DNS/domain changes, public releases or publishing a repository;
- destructive migrations, resets, deletion or irreversible data transformations;
- live payments, refunds, billing settings, purchases or account-level financial actions;
- sending real emails/messages or contacting third parties;
- changing provider permissions, secrets, OAuth scopes, team members or account ownership;
- enabling public access, changing privacy/retention defaults, or spending beyond the approved budget.

Typing `continue` is **not** blanket approval for these operations. A tool's confirmation dialog is not a substitute for the human explicitly understanding the action and target environment.

## Failure and recovery

- If a command crashes, record command, exit code, redacted output and repository state; do not assume completion.
- If context is stale, trust files/Git/test output over memory or old chat turns.
- If an uncommitted user change exists, do not overwrite/rebase/stash it without permission.
- If a task is blocked by a provider account, do not invent credentials or switch to a paid service. Document the blocker and create a mock only for unit tests, labelled as a mock.
- If an integration test uses a mock, also define the real integration test required before release.
- If task graph is empty, report all known work done and propose a new backlog only; do not invent a release claim.
- If tests are flaky, reproduce, report frequency and isolate cause. Do not reduce test strictness as a shortcut.

## Required pause report

```text
TASK: <ID + title>
RESULT: DONE | BLOCKED | FAILED
CHANGED: <files>
TESTS: <commands, pass/fail, environment>
BUGS: <IDs created/closed or none>
RISKS / UNVERIFIED: <explicit list>
GIT: <branch + status + commit if made>
NEXT TASK: <ID + title>
NEXT PROMPT: <ready-to-run prompt for the next single task>
APPROVAL NEEDED: <none or exact action + target + consequences>
```

Do not say “continue to deploy” as the next step unless deployment is approved as a distinct task and the approval gate is satisfied.
