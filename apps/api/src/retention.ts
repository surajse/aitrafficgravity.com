export const RETENTION_MIN_DAYS = 1;
export const RETENTION_MAX_DAYS = 365;
export const DEFAULT_MAX_ROWS_PER_RUN = 1_000;
export const HARD_MAX_ROWS_PER_RUN = 10_000;

export interface RetentionPlanOptions {
  readonly siteId: string;
  readonly retentionDays: number;
  readonly now: Date;
  /** Defaults to `true` (dry-run). Deletion requires explicit opt-in and approval. */
  readonly dryRun?: boolean;
  readonly maxRowsPerRun?: number;
}

export interface RetentionPlan {
  readonly siteId: string;
  readonly retentionDays: number;
  readonly cutoffIso: string;
  readonly dryRun: boolean;
  readonly maxRowsPerRun: number;
}

export interface RetentionCleanupSummary {
  readonly siteId: string;
  readonly cutoffIso: string;
  readonly dryRun: boolean;
  readonly candidatesCount: number;
  readonly deletedCount: number;
  readonly batchLimitReached: boolean;
}

/**
 * Parameterized SQLite/D1 SQL queries for bounded, tenant-scoped retention cleanup.
 * Never logs or returns deleted observation content.
 */
export const RETENTION_COUNT_SQL = `
SELECT COUNT(*) AS count
FROM request_observations
WHERE site_id = ? AND observed_at < ?
`;

export const RETENTION_DELETE_BOUNDED_SQL = `
DELETE FROM request_observations
WHERE rowid IN (
  SELECT rowid
  FROM request_observations
  WHERE site_id = ? AND observed_at < ?
  ORDER BY observed_at ASC
  LIMIT ?
)
`;

export function computeRetentionCutoffIso(now: Date, retentionDays: number): string {
  const clampedDays = Math.min(
    Math.max(Math.floor(retentionDays), RETENTION_MIN_DAYS),
    RETENTION_MAX_DAYS,
  );
  const cutoffMs = now.getTime() - clampedDays * 86_400_000;
  return new Date(cutoffMs).toISOString();
}

export function planRetentionCleanup(options: RetentionPlanOptions): RetentionPlan {
  const clampedDays = Math.min(
    Math.max(Math.floor(options.retentionDays), RETENTION_MIN_DAYS),
    RETENTION_MAX_DAYS,
  );
  const requestedMax = options.maxRowsPerRun ?? DEFAULT_MAX_ROWS_PER_RUN;
  const maxRowsPerRun = Math.min(Math.max(Math.floor(requestedMax), 1), HARD_MAX_ROWS_PER_RUN);

  return {
    siteId: options.siteId,
    retentionDays: clampedDays,
    cutoffIso: computeRetentionCutoffIso(options.now, clampedDays),
    dryRun: options.dryRun ?? true,
    maxRowsPerRun,
  };
}
