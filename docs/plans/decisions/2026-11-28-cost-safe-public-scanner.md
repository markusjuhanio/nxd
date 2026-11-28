# Decision: cost-safe public scam scanning

Date: 2026-11-28. Report only — nothing was changed in the DNS service.

**In short:** do not give anonymous users instant paid scans. Make the public scanner cache-first and queue-first. A submitted URL is reduced to a canonical host, private tokens are removed, existing answers are reused, and only one unknown domain at a time may use the paid scan budget. Cheap local checks answer clear cases. Devin scans only unclear cases. A hard scan and ACU budget stops new scans when the money is gone; cached answers still work.

## Question

How can nxd offer a free no-login scam URL scanner without unlimited scan cost?

## Current state

- Scanning is private and manual. `scan-domain` is a root command that scans one domain and prints a review proposal; it does not block anything (`commands/checks/scan-domain.ts:1-4`, `:20-48`).
- Each scan creates one disposable Devin cloud session. The session is capped at 3 ACU (`core/checks/scam-scan.ts:145`, `:727-734`) and can wait up to 15 minutes (`core/checks/scam-scan.ts:146-147`).
- The scanner records `acus_consumed` and `on_demand_usage` in every artifact (`core/checks/scam-scan.ts:303-304`, `:775-784`). This is the right measurement base, but the dollar field is not always populated.
- The scanner uses Lite by default. `DEVIN_MODE` can select another accepted mode, and wrong values fail before the API call (`core/checks/scam-scan.ts:136-145`, `:717-724`).
- The scan prompt already treats page content as untrusted data, forbids logins, form submits, downloads, git use and writes, and asks for fixed structured output (`core/checks/scam-scan.ts:354-366`).
- Local fixed rules decide the verdict. Strong evidence is required before even a block proposal is written (`core/checks/scam-scan.ts:444-515`).
- Approved entries go to the reviewed `nxd-scamwatch.txt` threat list, not directly to DNS (`core/lists/sources.ts:81-84`; `docs/plans/roadmap.md:217-219`).
- The earlier decision already requires query strings and fragments that may carry tokens to be removed or redacted before scanning and storage (`docs/plans/decisions/2026-11-27-zero-day-scam-detection.md:76`).
- The roadmap already expects spam protection, rate limits, a review queue and no automatic block for public reports (`docs/plans/roadmap.md:231-234`).
- The owner measured about $0.08 for one scan. At that price, $10 pays for about 125 scans in a month, or about 4 scans per day. The exact billing truth is still unverified because local Lite artifacts often report `acus: 0` and no dollar cost.

## Options

### 1. Keep scanning private and manual

The owner runs scans only when needed. The small private prechecks can still be added: official-domain skip, NXDOMAIN skip and recent-scan reuse.

- Cost: lowest and fully controlled.
- Risk: the public service does not exist. People receiving scam messages get no immediate help, and scan volume stays too small to measure the real service.
- Makes easier: safe cost measurement and scanner-quality work before any public attack surface exists.

### 2. Open instant public scans with simple rate limits

Anyone can paste a URL and immediately start a scan. Per-IP rate limits try to control abuse.

- Cost: unpredictable. Bots can rotate IP addresses, create many domains and multiply paid scans. Per-IP limits alone cannot protect the budget.
- Risk: high financial abuse risk. Attackers can also use instant detailed output to test and improve scam pages.
- Makes easier: the user experience is simple and fast, but only until quota or money runs out.

### 3. Open a cache-first public submission queue with a hard budget (recommended)

The public form accepts a URL, but a submission is only a request for validation. The service answers from existing data when possible. Only unknown, unclear domains enter one global queue. A worker starts paid scans only when the budget allows it.

- Cost: bounded by the owner. At the owner-reported $0.08 per scan, a $10 monthly cap means about 125 first-time scans per month; repeated lookups are free.
- Risk: answers can be delayed, a clean result can become stale, and attackers can fill the queue. These risks are smaller than unbounded cost and are controlled by queue limits, priorities and expiry.
- Makes easier: a free public service can exist without login, scan results are shared by everyone, abuse damage has a hard ceiling, and the same queue later serves user reports, lookalike candidates and threat-feed candidates.

## Recommended model

1. **Canonicalize at intake.** Parse the pasted text as a URL or host. Drop userinfo, path, query and fragment. Lowercase the host and remove a trailing dot. Reject IP addresses and invalid names. Never store the original query string or fragment.
2. **Answer clear cases without paying.** If the host is already blocked, answer `blocked`. If it is an official brand domain or its real subdomain, answer that it is official. If unbound returns a clear NXDOMAIN, answer that the domain does not exist. Do not treat DNS failure, SERVFAIL, NOERROR/NODATA or a parse failure as proof either way.
3. **Use one shared result cache.** A later user asking about the same canonical host gets the saved result instead of a new scan. Cache positive results until their validation expiry. Cache clear legitimate results for a shorter time. Do not cache scan errors as clean results.
4. **Use one scan per domain per window.** If the same host is already queued or recently scanned, the new submission joins that existing entry. The same deduplication must also group obvious subdomain variants under their registrable domain where possible, so attackers cannot multiply scans with endless subdomains.
5. **Make the queue the only scan gate.** The queue deduplicates, orders and budget-checks candidates in one place. User reports and strong lookalike candidates come before background feed candidates. The number of independent reports may raise queue priority, but it never affects the verdict.
6. **Set hard budgets before opening.** Use both scans/day and ACU/month. Keep the existing 3 ACU per-scan cap. Stop starting new scans before the budget is empty. When the cap is hit, the public lookup service still answers cached results and accepts submissions for later.
7. **Measure real cost.** Keep recording ACU and dollar usage for every scan. Reconcile the artifacts with the Devin billing view before choosing a public budget. Do not treat Lite as free only because early artifacts reported zero ACU.
8. **Limit anonymous abuse.** Use sliding-window per-IP submission limits and a generic HTTP 429 answer. Keep lookup of cached results more generous than new-scan submissions. Keep rate-limit data in memory or for a short retention only. Add proof-of-work or another challenge later only if measurement shows real evasion.
9. **Keep public output small.** Show the input host, status, copied brand when there is one, scan date and an appeal link. Do not show redirect chains, infrastructure details, screenshots or scanner internals. Detailed evidence stays root-only.
10. **Keep the publish gate separate.** A public scan result is still evidence, not a block decision. The owner-reviewed `nxd-scamwatch.txt` flow remains the first publishing path. Automatic publishing remains a separate later decision.

## Recommendation

Choose option 3, but open it only after a private pilot has measured cost, accuracy and failure modes.

Reason: option 1 does not meet the public-protection goal, and option 2 cannot control cost. Option 3 is the only shape where a free no-login service can survive contact with bots: repeat answers cost nothing, duplicate submissions share one scan, and even a successful abuse campaign cannot spend more than the hard budget.

The three paused private prechecks still fit this design: official-domain skip and NXDOMAIN skip become cheap public prechecks, and recent-scan reuse becomes the shared cache.

## Open questions for the owner

1. **Monthly budget:** what hard monthly budget is acceptable for the public pilot? Recommendation: start at $10/month, with scans/day derived from measured cost and a safety margin.
2. **Lane split:** how much of that budget belongs to public user submissions and how much to background discovery? Recommendation: reserve at least half for user submissions during the pilot.
3. **Canonical key:** should deduplication use exact host, registrable domain, or both? Recommendation: scan the exact submitted host but enforce budget and duplicate limits at registrable-domain level too.
4. **Cache times:** how long should clean and unclear results be reused? Recommendation: validated scam entries until their expiry/revalidation, clean results for 24 hours, unclear results for a few hours, and scan errors not as clean results.
5. **Public status:** may the service show `queued` or `scanning` for a submitted host? Recommendation: yes, but only a coarse state, never queue position or scanner detail.
6. **Launch order:** should the public scanner be part of roadmap item 6 before API v1, or stay after API v1? Recommendation: build and measure the scanner core in item 6 first, but do not open the anonymous public endpoint before the API/security/privacy base exists.
7. **Legal/privacy text:** what retention and disclosure text is required for submitted hosts, report counts and short-lived rate-limit data? This needs the legal checklist before opening.

## Could not be verified

- The exact dollar price per ACU or per Lite scan. The owner's $0.08 measurement conflicts with artifacts that often report `acus: 0` and no dollar field; billing reconciliation is required.
- Whether the owner's Devin plan exposes server-side organization or user spending caps. Enterprise ACU-limit endpoints exist, but self-serve support was not verified.
- Numeric Devin API rate limits, concurrency limits or hidden monthly ceilings.
- Whether `max_acu_limit` is a guaranteed hard stop in every failure mode, although the API accepts the field and exposes usage-limit stop reasons.
- How often scam pages require the original query string or use cloaking. Stripping tokens is still required for privacy, but it can reduce detection accuracy.
- How to canonicalize every public suffix correctly without adding a dependency. `.fi` is simple, but the general public-suffix problem is not.
- Real abuse volume, scan demand, false-positive rate and useful scan hit rate.
- Legal requirements for storing submitted hosts, timestamps, rate-limit data and reporter contact details.

## Sources read this session

- Devin API — create session: https://docs.devin.ai/api-reference/v3/sessions/post-organizations-sessions
- Devin API — structured output: https://docs.devin.ai/api-reference/v1/structured-output
- Devin billing: https://docs.devin.ai/admin/billing
- Devin usage and billing limits: https://docs.devin.ai/admin/billing/usage
- Devin self-serve billing: https://docs.devin.ai/admin/billing/self-serve
- Devin API release notes: https://docs.devin.ai/api-reference/release-notes
- Devin automations: https://docs.devin.ai/product-guides/automations
- urlscan.io API rate limits: https://docs.urlscan.io/pages/api-rate-limits
- urlscan.io scan visibility: https://docs.urlscan.io/pages/visibility
- urlscan.io API best practices: https://docs.urlscan.io/pages/api-best-practices
- Google Safe Browsing lookup caching: https://developers.google.com/safe-browsing/reference/rpc/google.security.safebrowsing.v5
- OWASP bot management and anti-automation: https://cheatsheetseries.owasp.org/cheatsheets/Bot_Management_and_Anti-Automation_Cheat_Sheet.html
