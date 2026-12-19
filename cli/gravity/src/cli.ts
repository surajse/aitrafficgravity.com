import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, extname } from "node:path";
import { parseArgs } from "node:util";
import { formatAuditReportJson, formatAuditReportMarkdown } from "@aitrafficgravity/core";
import {
  SUPPORTED_LOG_SOURCE_KINDS,
  buildLogImportPreview,
  formatLogImportJson,
  formatLogImportMarkdown,
  formatLogImportNdjson,
  type LogImportPreviewReport,
  type SupportedLogSourceKind,
} from "@aitrafficgravity/log-import";
import { AUDIT_CONFIG_LIMITS, type AuditConfig, type AuditReport } from "@aitrafficgravity/schemas";
import {
  AuditCliError,
  CLI_VERSION,
  runLocalFixtureAudit,
  runPublicUrlAudit,
  type PublicAuditDeps,
} from "./runner.js";

export type OutputFormat = "json" | "markdown" | "both";
export type ImportExportFormat = "json" | "markdown" | "ndjson";

const MAX_LOG_FILE_BYTES_DEFAULT = 50 * 1024 * 1024;
const MAX_LOG_FILE_BYTES_HARD_CAP = 50 * 1024 * 1024;

export interface CliIo {
  readonly stdout: (chunk: string) => void;
  readonly stderr: (chunk: string) => void;
  readonly publicAuditDeps?: PublicAuditDeps;
  readonly now?: () => Date;
}

const ROOT_HELP = `AITrafficGravity CLI (v${CLI_VERSION})

Usage:
  gravity audit <url> [options]
  gravity audit --fixture <path> [options]
  gravity import --file <path> --format-in <format> [options]
  gravity --help
  gravity --version

Commands:
  audit          Run a bounded, read-only audit against a public URL or local HTML fixture.
  import         Parse and classify an authorized local access-log file offline (no raw retention).

Examples:
  gravity audit --help
  gravity audit --fixture tests/fixtures/html/baseline.html --format json
  gravity audit https://example.com --max-pages 10 --format both --output reports/example
  gravity import --file tests/fixtures/logs/nginx-combined.log --format-in nginx_combined --export markdown

Note:
  Audit findings and log observations reflect only what was observed locally. They do not
  prove AI model ingestion, training, answer inclusion, or citation. User-Agent matches are
  unverified self-declared claims. robots.txt is not a security boundary.
`;

const IMPORT_HELP = `gravity import — Parse and classify a local access-log file offline

Usage:
  gravity import --file <path> --format-in <format> [options]

Options:
  --file <path>            Path to a local access-log file (required)
  --format-in <format>     Input format: nginx_combined | cloudflare_http_jsonl (required)
  --export <fmt>           Output format: json | markdown | ndjson (default: markdown)
  --output <path>          Write export output to file instead of stdout
  --batch-id <id>          Opaque batch identifier (default: batch_local_import)
  --max-lines <n>          Maximum non-blank lines to parse
  --max-line-length <n>    Maximum character length per line
  --max-file-bytes <n>     Maximum file size in bytes (max: ${MAX_LOG_FILE_BYTES_HARD_CAP})
  -h, --help               Show this help message

Examples:
  gravity import --file tests/fixtures/logs/nginx-combined.log --format-in nginx_combined --export json
  gravity import --file tests/fixtures/logs/cloudflare-http.jsonl --format-in cloudflare_http_jsonl --export ndjson --output out/events.ndjson

Privacy note:
  Client IPs, remote users, query strings, fragments, cookies, and authorization headers are
  dropped during parsing. Raw log lines are never retained (rawContentRetained: false).
`;

const AUDIT_HELP = `gravity audit — Run a bounded, read-only website or fixture audit

Usage:
  gravity audit <url> [options]
  gravity audit --fixture <path> [options]

Options:
  --fixture <path>         Audit a local HTML file offline (no network calls)
  --base-url <url>         Synthetic base URL for resolving relative links in fixture mode
  --format <fmt>           Output format: json | markdown | both (default: markdown)
  --output <path>          Write report to file (for "both", writes <base>.json and <base>.md)
  --max-pages <n>          Maximum pages to crawl (${AUDIT_CONFIG_LIMITS.maxPages.min}-${AUDIT_CONFIG_LIMITS.maxPages.max}, default: ${AUDIT_CONFIG_LIMITS.maxPages.default})
  --max-depth <n>          Maximum link depth (${AUDIT_CONFIG_LIMITS.maxDepth.min}-${AUDIT_CONFIG_LIMITS.maxDepth.max}, default: ${AUDIT_CONFIG_LIMITS.maxDepth.default})
  --timeout-ms <n>         Request timeout in ms (${AUDIT_CONFIG_LIMITS.timeoutMs.min}-${AUDIT_CONFIG_LIMITS.timeoutMs.max}, default: ${AUDIT_CONFIG_LIMITS.timeoutMs.default})
  --max-bytes <n>          Max bytes per response (${AUDIT_CONFIG_LIMITS.maxBytesPerResponse.min}-${AUDIT_CONFIG_LIMITS.maxBytesPerResponse.max}, default: ${AUDIT_CONFIG_LIMITS.maxBytesPerResponse.default})
  --max-redirects <n>      Max redirect hops (${AUDIT_CONFIG_LIMITS.maxRedirects.min}-${AUDIT_CONFIG_LIMITS.maxRedirects.max}, default: ${AUDIT_CONFIG_LIMITS.maxRedirects.default})
  --same-origin-only       Restrict crawl to target origin (default: true; negate with --no-same-origin-only)
  --respect-robots         Honor robots.txt preferences (default: true; negate with --no-respect-robots)
  --user-agent <string>    Custom User-Agent header (no provider impersonation)
  -h, --help               Show this help message

Examples:
  gravity audit --fixture tests/fixtures/html/baseline.html --format markdown
  gravity audit --fixture tests/fixtures/html/malformed.html --format json --output out/report.json
  gravity audit https://example.com --max-pages 5 --max-depth 1 --format json
`;

function parseStrictIntOption(name: string, value: string | undefined): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!/^-?[0-9]+$/.test(value.trim())) {
    throw new AuditCliError(`Option --${name} must be an integer (received "${value}").`, 2);
  }
  return Number.parseInt(value.trim(), 10);
}

function parseFormat(raw: string | undefined): OutputFormat {
  if (raw === undefined || raw === "markdown") {
    return "markdown";
  }
  if (raw === "json" || raw === "both") {
    return raw;
  }
  throw new AuditCliError(`Invalid --format "${raw}". Expected one of: json, markdown, both.`, 2);
}

function stripReportExtension(outputPath: string): string {
  const ext = extname(outputPath).toLowerCase();
  if (ext === ".json" || ext === ".md" || ext === ".markdown") {
    return outputPath.slice(0, -ext.length);
  }
  return outputPath;
}

async function emitReport(
  report: AuditReport,
  format: OutputFormat,
  outputPath: string | undefined,
  io: CliIo,
): Promise<void> {
  if (outputPath === undefined) {
    if (format === "json") {
      io.stdout(formatAuditReportJson(report));
      return;
    }
    if (format === "markdown") {
      io.stdout(formatAuditReportMarkdown(report));
      return;
    }
    io.stdout(`${formatAuditReportMarkdown(report)}\n---\n\n${formatAuditReportJson(report)}`);
    return;
  }

  await mkdir(dirname(outputPath), { recursive: true });
  if (format === "json") {
    await writeFile(outputPath, formatAuditReportJson(report), "utf8");
    return;
  }
  if (format === "markdown") {
    await writeFile(outputPath, formatAuditReportMarkdown(report), "utf8");
    return;
  }
  const base = stripReportExtension(outputPath);
  await writeFile(`${base}.json`, formatAuditReportJson(report), "utf8");
  await writeFile(`${base}.md`, formatAuditReportMarkdown(report), "utf8");
}

function defaultIo(): CliIo {
  return {
    stdout: (chunk) => {
      process.stdout.write(chunk);
    },
    stderr: (chunk) => {
      process.stderr.write(chunk);
    },
  };
}

function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

function parseSourceKind(raw: string | undefined): SupportedLogSourceKind {
  if (raw === "nginx_combined" || raw === "cloudflare_http_jsonl") {
    return raw;
  }
  throw new AuditCliError(
    `Invalid or missing --format-in "${raw ?? ""}". Expected one of: ${SUPPORTED_LOG_SOURCE_KINDS.join(", ")}.`,
    2,
  );
}

function parseImportExportFormat(raw: string | undefined): ImportExportFormat {
  if (raw === undefined || raw === "markdown") {
    return "markdown";
  }
  if (raw === "json" || raw === "ndjson") {
    return raw;
  }
  throw new AuditCliError(`Invalid --export "${raw}". Expected one of: json, markdown, ndjson.`, 2);
}

async function emitImportReport(
  report: LogImportPreviewReport,
  exportFormat: ImportExportFormat,
  outputPath: string | undefined,
  io: CliIo,
): Promise<void> {
  const content =
    exportFormat === "json"
      ? formatLogImportJson(report)
      : exportFormat === "ndjson"
        ? formatLogImportNdjson(report.observations)
        : formatLogImportMarkdown(report);

  if (outputPath === undefined) {
    io.stdout(content);
    return;
  }
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, content, "utf8");
}

async function runImportCommand(importArgs: readonly string[], io: CliIo): Promise<number> {
  if (importArgs.includes("--help") || importArgs.includes("-h")) {
    io.stdout(IMPORT_HELP);
    return 0;
  }

  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: [...importArgs],
      allowPositionals: false,
      strict: true,
      options: {
        file: { type: "string" },
        "format-in": { type: "string" },
        export: { type: "string" },
        output: { type: "string" },
        "batch-id": { type: "string" },
        "max-lines": { type: "string" },
        "max-line-length": { type: "string" },
        "max-file-bytes": { type: "string" },
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid arguments.";
    io.stderr(`Argument error: ${message}\nRun "gravity import --help" for usage.\n`);
    return 2;
  }

  try {
    const values = parsed.values;
    const filePath = typeof values["file"] === "string" ? values["file"] : undefined;
    if (filePath === undefined || filePath.trim().length === 0) {
      throw new AuditCliError('Missing required "--file <path>" option.', 2);
    }
    const sourceKind = parseSourceKind(
      typeof values["format-in"] === "string" ? values["format-in"] : undefined,
    );
    const exportFormat = parseImportExportFormat(
      typeof values["export"] === "string" ? values["export"] : undefined,
    );
    const outputPath = typeof values["output"] === "string" ? values["output"] : undefined;
    const batchId =
      typeof values["batch-id"] === "string" ? values["batch-id"] : "batch_local_import";
    const maxLines = parseStrictIntOption(
      "max-lines",
      typeof values["max-lines"] === "string" ? values["max-lines"] : undefined,
    );
    const maxLineLength = parseStrictIntOption(
      "max-line-length",
      typeof values["max-line-length"] === "string" ? values["max-line-length"] : undefined,
    );
    const maxFileBytes =
      parseStrictIntOption(
        "max-file-bytes",
        typeof values["max-file-bytes"] === "string" ? values["max-file-bytes"] : undefined,
      ) ?? MAX_LOG_FILE_BYTES_DEFAULT;

    if (maxFileBytes < 1 || maxFileBytes > MAX_LOG_FILE_BYTES_HARD_CAP) {
      throw new AuditCliError(
        `Option --max-file-bytes must be between 1 and ${MAX_LOG_FILE_BYTES_HARD_CAP}.`,
        2,
      );
    }

    let fileSize: number;
    try {
      const info = await stat(filePath);
      if (!info.isFile()) {
        throw new AuditCliError(`Log path is not a regular file: ${filePath}`, 1);
      }
      fileSize = info.size;
    } catch (err) {
      if (err instanceof AuditCliError) {
        throw err;
      }
      throw new AuditCliError(`Cannot read log file: ${filePath}`, 1);
    }

    if (fileSize > maxFileBytes) {
      throw new AuditCliError(
        `Log file (${fileSize} bytes) exceeds max-file-bytes (${maxFileBytes} bytes).`,
        1,
      );
    }

    const now = io.now ?? (() => new Date());
    const startedAt = now().toISOString();
    const rawContent = await readFile(filePath, "utf8");
    const completedAt = now().toISOString();

    const report = buildLogImportPreview(rawContent, {
      sourceKind,
      batchId,
      startedAt,
      completedAt,
      ...(maxLines !== undefined ? { maxLines } : {}),
      ...(maxLineLength !== undefined ? { maxLineLength } : {}),
      computeSha256: sha256Hex,
    });

    await emitImportReport(report, exportFormat, outputPath, io);
    return report.batch.status === "failed" ? 1 : 0;
  } catch (err) {
    if (err instanceof AuditCliError) {
      io.stderr(`Error: ${err.message}\n`);
      return err.exitCode;
    }
    const message = err instanceof Error ? err.message : "Unexpected error.";
    io.stderr(`Error: ${message}\n`);
    return 1;
  }
}

/**
 * Executes the Gravity Audit CLI with injectable I/O and audit dependencies
 * for deterministic offline testing. Returns a POSIX exit code.
 */
export async function runCli(argv: readonly string[], io: CliIo = defaultIo()): Promise<number> {
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h") {
    io.stdout(ROOT_HELP);
    return 0;
  }
  if (argv[0] === "--version" || argv[0] === "-v") {
    io.stdout(`${CLI_VERSION}\n`);
    return 0;
  }

  const command = argv[0];
  if (command === "import") {
    return runImportCommand(argv.slice(1), io);
  }
  if (command !== "audit") {
    io.stderr(`Unknown command "${command}". Run "gravity --help" for usage.\n`);
    return 2;
  }

  const auditArgs = argv.slice(1);
  if (auditArgs.includes("--help") || auditArgs.includes("-h")) {
    io.stdout(AUDIT_HELP);
    return 0;
  }

  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: [...auditArgs],
      allowPositionals: true,
      allowNegative: true,
      strict: true,
      options: {
        fixture: { type: "string" },
        "base-url": { type: "string" },
        format: { type: "string" },
        output: { type: "string" },
        "max-pages": { type: "string" },
        "max-depth": { type: "string" },
        "timeout-ms": { type: "string" },
        "max-bytes": { type: "string" },
        "max-redirects": { type: "string" },
        "same-origin-only": { type: "boolean" },
        "respect-robots": { type: "boolean" },
        "user-agent": { type: "string" },
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid arguments.";
    io.stderr(`Argument error: ${message}\nRun "gravity audit --help" for usage.\n`);
    return 2;
  }

  try {
    const values = parsed.values;
    const format = parseFormat(typeof values["format"] === "string" ? values["format"] : undefined);
    const fixturePath = typeof values["fixture"] === "string" ? values["fixture"] : undefined;
    const baseUrl = typeof values["base-url"] === "string" ? values["base-url"] : undefined;
    const outputPath = typeof values["output"] === "string" ? values["output"] : undefined;
    const targetUrl = parsed.positionals[0];

    if (fixturePath !== undefined && targetUrl !== undefined) {
      throw new AuditCliError("Specify either <url> or --fixture <path>, not both.", 2);
    }
    if (fixturePath === undefined && targetUrl === undefined) {
      throw new AuditCliError(
        'Missing target. Provide a public HTTP(S) <url> or "--fixture <path>".',
        2,
      );
    }
    if (parsed.positionals.length > 1) {
      throw new AuditCliError("Only one target URL may be audited per invocation.", 2);
    }

    const maxPages = parseStrictIntOption(
      "max-pages",
      typeof values["max-pages"] === "string" ? values["max-pages"] : undefined,
    );
    const maxDepth = parseStrictIntOption(
      "max-depth",
      typeof values["max-depth"] === "string" ? values["max-depth"] : undefined,
    );
    const timeoutMs = parseStrictIntOption(
      "timeout-ms",
      typeof values["timeout-ms"] === "string" ? values["timeout-ms"] : undefined,
    );
    const maxBytes = parseStrictIntOption(
      "max-bytes",
      typeof values["max-bytes"] === "string" ? values["max-bytes"] : undefined,
    );
    const maxRedirects = parseStrictIntOption(
      "max-redirects",
      typeof values["max-redirects"] === "string" ? values["max-redirects"] : undefined,
    );

    const rawConfig: Partial<AuditConfig> = {
      ...(maxPages !== undefined ? { maxPages } : {}),
      ...(maxDepth !== undefined ? { maxDepth } : {}),
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      ...(maxBytes !== undefined ? { maxBytesPerResponse: maxBytes } : {}),
      ...(maxRedirects !== undefined ? { maxRedirects } : {}),
      ...(typeof values["same-origin-only"] === "boolean"
        ? { sameOriginOnly: values["same-origin-only"] }
        : {}),
      ...(typeof values["respect-robots"] === "boolean"
        ? { respectRobots: values["respect-robots"] }
        : {}),
      ...(typeof values["user-agent"] === "string" ? { userAgent: values["user-agent"] } : {}),
    };

    const report =
      fixturePath !== undefined
        ? await runLocalFixtureAudit(fixturePath, rawConfig, {
            ...(baseUrl !== undefined ? { baseUrl } : {}),
            ...(io.now !== undefined ? { now: io.now } : {}),
          })
        : await runPublicUrlAudit(targetUrl ?? "", rawConfig, {
            ...(io.publicAuditDeps ?? {}),
            ...(io.now !== undefined && io.publicAuditDeps?.now === undefined
              ? { now: io.now }
              : {}),
          });

    await emitReport(report, format, outputPath, io);
    return report.status === "failed" ? 1 : 0;
  } catch (err) {
    if (err instanceof AuditCliError) {
      io.stderr(`Error: ${err.message}\n`);
      return err.exitCode;
    }
    const message = err instanceof Error ? err.message : "Unexpected error.";
    io.stderr(`Error: ${message}\n`);
    return 1;
  }
}
