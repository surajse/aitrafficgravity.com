#!/usr/bin/env node
import { runCli } from "./cli.js";

export { runCli } from "./cli.js";
export type { CliIo, OutputFormat } from "./cli.js";
export {
  AuditCliError,
  CLI_VERSION,
  runLocalFixtureAudit,
  runPublicUrlAudit,
  type PublicAuditDeps,
} from "./runner.js";

runCli(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err: unknown) => {
    const message = err instanceof Error ? err.message : "Unexpected fatal error.";
    process.stderr.write(`Fatal error: ${message}\n`);
    process.exitCode = 1;
  });
