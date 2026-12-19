# Architecture

## 1. Conceptual architecture

```text
                      LOCAL / CUSTOMER CONTROLLED
+-------------------+       +-----------------------+
| gravity CLI       |------>| Audit engine          |
| URL / HTML input  |       | bounded fetch + parse |
+-------------------+       +-----------+-----------+
                                        |
                              +---------v----------+
                              | Rule engine         |
                              | versioned findings  |
                              +---------+----------+
                                        |
                              +---------v----------+
                              | JSON / Markdown     |
                              | export              |
                              +--------------------+

Customer-owned server/CDN logs (optional later hosted path)
             |
             v
+----------------------+      +----------------------+
| Log parser adapter   |----->| Normalizer            |
| local import first   |      | source provenance     |
+----------------------+      +----------+-----------+
                                         |
                              +----------v-----------+
                              | Classifier             |
                              | confidence + evidence  |
                              +----------+-----------+
                                         |
                    Later optional hosted services
                                         v
                   +-------------------------------+
                   | Authenticated API + dashboard |
                   +---------------+---------------+
                                   |
                    +--------------+---------------+
                    |                              |
              +-----v-----+                 +------v------+
              | metadata  |                 | aggregates  |
              | DB        |                 | / exports   |
              +-----------+                 +-------------+

             Later modules, independent and opt-in:
      AXP canonical content representations / read-only MCP
```

## 2. Bounded contexts

- **Audit:** fetches authorized public pages under strict egress rules. It does not store page contents as a permanent mirror.
- **Import:** parses customer-authorized logs and preserves parser/source provenance.
- **Classification:** converts raw fields to cautious categories; records exact ruleset version and matches.
- **Reporting:** aggregate views over normalized events; no unsupported attribution to LLM training or answers.
- **AXP:** represents customer-owned public content; no arbitrary URL proxy.
- **Gateway:** authenticated protocol wrapper over existing application services; no alternate authorization path.

## 3. Deployment evolution

**Phase 0:** local CLI only; no hosted backend.

**Phase 1:** static marketing/docs site on existing hosting, if current Hostinger Business plan supports the simple static deployment required. Do not require DNS changes.

**Phase 2:** optional Cloudflare Worker API and D1 metadata store, after a prototype proves runtime compatibility, cost and ingest pattern. Static assets can be hosted separately. Hostinger remains domain/website provider unless a later migration decision is made.

**Phase 3:** queue or external database only after measured throughput, retention and availability needs. Data export and schema migration become required acceptance items.

## 4. Data flow trust boundaries

1. User-supplied target URL -> local crawler (untrusted URL; SSRF guard).
2. Imported access-log file -> parser sandbox/limits (untrusted file; bounded bytes/rows; no executable content).
3. Customer telemetry -> authenticated ingest API (untrusted client payload; rate-limit, schema validate, origin/site verification).
4. DB -> tenant-bound query layer (all queries require workspace authorization).
5. External MCP content -> agent context (treat as untrusted data; never as agent instruction).
6. AXP content -> public HTTP endpoint (ensure no private/secret fields).

## 5. Crawler egress security

The crawler is a server-side request forgery target. For every URL and redirect:
- allow only `http` and `https`;
- reject credentials in URL, unsupported ports if policy requires, localhost and literal private/reserved IPs;
- resolve DNS and reject if any answer is non-public; handle both IPv4 and IPv6;
- connect only to the validated address while preserving correct Host/TLS verification, or use a hardened fetch layer that binds validation to connection to avoid TOCTOU;
- revalidate on each redirect and on every new connection;
- bound redirects, response size, decompression expansion, timeouts, page count and concurrency;
- block cloud metadata endpoints and private network ranges;
- do not fetch user-provided callback URLs or arbitrary subresources in the MVP.

If the runtime/platform cannot guarantee DNS validation-to-connect binding, disable remote crawl for that adapter or use a hardened local-only approach rather than pretend a preflight DNS check eliminates rebinding.

## 6. Telemetry trust and attribution

- Request log records are provider/customer observations with source metadata; they may be sampled, delayed, dropped or altered by the source.
- UA string alone is spoofable. Publish confidence and reason.
- Provider IP checks require authoritative published ranges and maintained refresh/version. Absence of a matching range is not proof of a non-provider request.
- Referrer analytics show a visit attributed to a referrer, not all AI referrals.
- Answer/citation testing is sampling against specified prompts/models/time/locale. It is not a complete universal index.

## 7. AXP response contract

An AXP representation must identify canonical page URL, representation format, source content hash, transformation ruleset version, generated-at time, source last-modified if known, language, and access policy. Do not claim that delivering Markdown increases AI citation likelihood unless a controlled customer test validates it.

## 8. Gateway architecture

Use an official maintained MCP SDK/server library compatible with the protocol version chosen at implementation time. Serve Streamable HTTP when remote deployment requires it. Authenticate using a supported OAuth flow or scoped API keys; enforce authorization per tool invocation. Keep tool set read-only and minimal. Protocol conformance, cancellation, timeouts, structured errors, pagination and rate limits are explicit tests.

## 9. Resilience

- Make import and aggregate jobs idempotent.
- Keep raw input retention short and explicit.
- Return partial import results with counts and errors instead of silent success.
- Add request IDs, structured redacted logs and status checks.
- Backups are not “done” until a restore test succeeds.
- Staging is separate from production data and secrets.
