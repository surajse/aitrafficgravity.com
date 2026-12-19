# Continue prompt template

The user says: `continue`.

1. Read `AGENTS.md`, `CONTINUE_WORKFLOW.md`, `PROJECT_STATE.md`, `CONTINUE.md`, `TASKS.md`, `BUGS.md`, current Git status and previous test evidence.
2. Select the single highest-priority unblocked `READY` task with all dependencies `DONE`.
3. Write an internal task-specific prompt that includes exact objective, in-scope files, prohibited side effects, relevant docs, acceptance criteria, tests and stop condition.
4. Execute exactly that task. Do not implement subsequent tasks.
5. Run all relevant formatter/linter/typecheck/unit/integration/E2E/security/build checks. Fix failures without hiding or weakening tests.
6. Update task/bug/project/continue state truthfully. Check the diff for secrets and unintended scope.
7. Stop and return the structured report and ready-to-run prompt for the next task.

If any required step would deploy, publish, modify DNS, delete data, charge/refund, send a message, change provider permissions, rotate secrets or spend money, stop before that action and request separate explicit approval naming the exact environment and consequence. The word `continue` does not authorize it.
