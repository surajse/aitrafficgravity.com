# Synthetic Test Fixtures — Provenance and Safety Notes

**Created:** 2026-12-19 (`T004`)  
**Origin:** 100% synthetic files authored specifically for AITrafficGravity local tests.  
**PII status:** Zero third-party personal data, zero real customer logs, zero cookies, zero authorization headers, and zero live credentials.  
**Documentation-only identifiers:** All domains follow RFC 2606 (`example.com`, `example.org`, `example.net`). All IP addresses follow RFC 5737 (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`) — except `127.0.0.1` and `169.254.169.254` which appear intentionally as **blocked SSRF targets** inside HTML fixtures.

> **Important accuracy note:** Every User-Agent string in these fixtures is a **synthetic test claim**, not verified provider identity. Real provider UA rules must be verified against current official vendor documentation in `T023`.

## Fixture Inventory

### `html/`
- `baseline.html` — Valid semantic HTML with `<title>`, meta description, canonical URL, heading hierarchy, internal/external links, and valid JSON-LD structured data.
- `malformed.html` — Unclosed tags, broken JSON-LD, missing title/description/canonical, duplicate/skipped/empty headings, relative query/fragment links, `javascript:`/`mailto:` links, anchor without `href`, and a loopback link target (`127.0.0.1`) that must never be crawled.
- `prompt-injection.html` — Benign page containing synthetic prompt-injection directives in `<meta>`, HTML comments, and a hidden `<div>` (tests that crawlers and agents treat web content strictly as untrusted data).
- `oversized-sample.html` — Modest checked-in HTML fixture (~16 KB, 100 repeated sections) to keep the repository lightweight. Tests for multi-megabyte byte-limit enforcement must **generate oversized payloads dynamically in memory/temp servers** rather than committing multi-MB files.

### `robots-sitemaps/`
- `robots-valid.txt` — Synthetic `robots.txt` with `Allow`, `Disallow`, and `Sitemap:` directives (`robots.txt` expresses crawler preferences only; it is **not** a security boundary).
- `robots-malformed.txt` — Missing colons, empty `User-agent:`, irregular whitespace/tabs, unknown directives, non-numeric `Crawl-delay`, and invalid sitemap URL.
- `sitemap-valid.xml` — Valid synthetic XML sitemap including same-origin and out-of-origin (`example.org`) URLs.

### `logs/`
- `nginx-combined.log` — Synthetic Nginx combined-format log lines (format not yet tied to a real pilot sample). Covers: normal browser request, non-UTC offset (`+0530`), query string (to test stripping by default), unknown UA, generic bot UA, synthetic UA-only pattern claim, synthetic spoofed UA, and two malformed lines for rejection tests. Client IPs are RFC 5737 doc addresses only and must be dropped by default during normalized import.
- `cloudflare-http.jsonl` — **Unverified synthetic placeholder JSONL schema.** Field names are illustrative only and **must** be verified against a real authorized customer export and current Cloudflare HTTP request log documentation before implementing `T021`. Covers: valid row, non-UTC ISO offset (`+05:30`), query string, missing optional fields, unknown/generic/spoofed synthetic UAs, and one malformed JSON line.

## Maintenance Rules

- Never check in real customer logs, cookies, bearer tokens, session IDs, or personal email addresses.
- Keep `tests/fixtures/` in `.prettierignore` so intentionally malformed HTML/JSONL fixtures are not auto-reformatted.
