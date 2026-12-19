import type { RequestObservation } from "@aitrafficgravity/schemas";
import type { SiteMetricsSummary } from "./service.js";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderObservationRows(observations: readonly RequestObservation[]): string {
  if (observations.length === 0) {
    return '<tr><td colspan="6">No observations recorded in this category.</td></tr>';
  }
  return observations
    .map((obs) => {
      const uaText = obs.userAgentClaim ?? "—";
      const badge =
        obs.evidenceType === "user_agent_string"
          ? "Unverified (UA claim)"
          : escapeHtml(obs.evidenceType);
      return [
        "<tr>",
        `<td>${escapeHtml(obs.observedAt)}</td>`,
        `<td><code>${escapeHtml(obs.normalizedPath)}</code></td>`,
        `<td>${escapeHtml(obs.classification)}</td>`,
        `<td>${escapeHtml(obs.confidence)}</td>`,
        `<td>${badge}</td>`,
        `<td>${escapeHtml(uaText)} <small>(ruleset: ${escapeHtml(obs.rulesetVersion)})</small></td>`,
        "</tr>",
      ].join("");
    })
    .join("\n");
}

/**
 * Renders a semantic, zero-dependency, read-only HTML dashboard snapshot
 * with strict HTML escaping (XSS-safe) and three distinct evidence sections (ADR-004).
 */
export function renderReadOnlyDashboardHtml(
  metrics: SiteMetricsSummary,
  observations: readonly RequestObservation[],
): string {
  const crawlerObs = observations.filter((o) => o.evidenceCategory === "crawler_request");
  const referralObs = observations.filter((o) => o.evidenceCategory === "human_referral");
  const limitationsHtml = metrics.limitations
    .map((line) => `<li>${escapeHtml(line)}</li>`)
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>AITrafficGravity — Read-Only Evidence View (${escapeHtml(metrics.siteId)})</title>
  <style>
    body { font-family: system-ui, sans-serif; line-height: 1.5; max-width: 72rem; margin: 2rem auto; padding: 0 1rem; color: #111; }
    nav a { margin-right: 1rem; }
    nav a:focus { outline: 2px solid #111; outline-offset: 2px; }
    table { width: 100%; border-collapse: collapse; margin: 1rem 0 2rem; font-size: 0.92rem; }
    th, td { border: 1px solid #ccc; padding: 0.5rem; text-align: left; vertical-align: top; }
    th { background: #f5f5f5; }
    .notice { border-left: 4px solid #333; background: #f8f8f8; padding: 0.75rem 1rem; margin: 1rem 0; }
  </style>
</head>
<body>
  <header>
    <h1>AITrafficGravity — Evidence Provenance Dashboard</h1>
    <p>Site: <code>${escapeHtml(metrics.siteId)}</code> (read-only snapshot; no single &ldquo;AI visibility score&rdquo;)</p>
    <nav aria-label="Evidence categories">
      <a href="#crawler-requests">Crawler Requests (${metrics.crawlerRequests.total})</a>
      <a href="#human-referrals">Human Referrals (${metrics.humanReferrals.total})</a>
      <a href="#sampled-answers">Sampled Answer Observations (${metrics.sampledAnswerObservations.total})</a>
    </nav>
  </header>

  <main>
    <aside class="notice" aria-label="Evidence limitations">
      <h2>Limitations</h2>
      <ul>
        ${limitationsHtml}
      </ul>
    </aside>

    <section id="crawler-requests" aria-labelledby="crawler-heading">
      <h2 id="crawler-heading">Crawler Requests (${metrics.crawlerRequests.total})</h2>
      <table>
        <thead>
          <tr>
            <th>Observed (UTC)</th>
            <th>Path</th>
            <th>Classification</th>
            <th>Confidence</th>
            <th>Evidence</th>
            <th>User-Agent Claim</th>
          </tr>
        </thead>
        <tbody>
          ${renderObservationRows(crawlerObs)}
        </tbody>
      </table>
    </section>

    <section id="human-referrals" aria-labelledby="referral-heading">
      <h2 id="referral-heading">Human Referrals (${metrics.humanReferrals.total})</h2>
      <table>
        <thead>
          <tr>
            <th>Observed (UTC)</th>
            <th>Path</th>
            <th>Classification</th>
            <th>Confidence</th>
            <th>Evidence</th>
            <th>User-Agent Claim</th>
          </tr>
        </thead>
        <tbody>
          ${renderObservationRows(referralObs)}
        </tbody>
      </table>
    </section>

    <section id="sampled-answers" aria-labelledby="answers-heading">
      <h2 id="answers-heading">Sampled Answer Observations (${metrics.sampledAnswerObservations.total})</h2>
      <p>Sampled answer observations are stored and reported separately from HTTP request logs.</p>
    </section>
  </main>
</body>
</html>
`;
}
