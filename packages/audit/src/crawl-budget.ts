export interface CrawlBudgetLimits {
  readonly maxPages: number;
  readonly maxDepth: number;
}

export type CrawlBudgetRejectionReason =
  "already_visited" | "max_pages_exceeded" | "max_depth_exceeded" | "invalid_depth";

export type CrawlBudgetResult =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: CrawlBudgetRejectionReason };

/**
 * Deterministic crawl budget enforcing `maxPages`, `maxDepth`, and URL deduplication.
 */
export class CrawlBudget {
  readonly maxPages: number;
  readonly maxDepth: number;
  private readonly visited = new Set<string>();
  private consumed = 0;

  constructor(limits: CrawlBudgetLimits) {
    if (!Number.isInteger(limits.maxPages) || limits.maxPages < 1) {
      throw new RangeError("maxPages must be a positive integer.");
    }
    if (!Number.isInteger(limits.maxDepth) || limits.maxDepth < 0) {
      throw new RangeError("maxDepth must be a non-negative integer.");
    }
    this.maxPages = limits.maxPages;
    this.maxDepth = limits.maxDepth;
  }

  /**
   * Attempts to reserve budget for fetching `normalizedUrl` at `depth`.
   * Each unique URL consumes at most one page slot.
   */
  tryConsume(normalizedUrl: string, depth: number): CrawlBudgetResult {
    if (!Number.isInteger(depth) || depth < 0) {
      return { allowed: false, reason: "invalid_depth" };
    }
    if (depth > this.maxDepth) {
      return { allowed: false, reason: "max_depth_exceeded" };
    }
    if (this.visited.has(normalizedUrl)) {
      return { allowed: false, reason: "already_visited" };
    }
    if (this.consumed >= this.maxPages) {
      return { allowed: false, reason: "max_pages_exceeded" };
    }
    this.visited.add(normalizedUrl);
    this.consumed += 1;
    return { allowed: true };
  }

  hasVisited(normalizedUrl: string): boolean {
    return this.visited.has(normalizedUrl);
  }

  pagesConsumed(): number {
    return this.consumed;
  }

  remainingPages(): number {
    return Math.max(0, this.maxPages - this.consumed);
  }
}
