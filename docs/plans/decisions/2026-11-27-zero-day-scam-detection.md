# Decision: automatic zero-day scam detection and validation

Date: 2026-11-27. Report only — nothing was changed in the DNS service. The owner's first-version direction was added later the same day.

**In short:** build nxd's own evidence pipeline. A user report, a newly registered domain or an outside threat feed may start a check, but none of them may block a domain by itself. The system opens the candidate in an isolated browser, collects evidence, compares it with known Finnish brands and login flows, and blocks only when fixed rules and an independent model agree on strong evidence. This meets the funding application's need without letting a competitor block another company by sending reports. For the first version, the owner chose Devin API cloud sessions as the isolated scanner. Mini is only the controller. Devin collects evidence but does not decide alone, and it has no git or DNS write access. Publishing is manual at first; the owner remains the final gate before any block. Automatic publishing is decided separately after accuracy, cost and reliability are measured.

Terms used below:

- **Zero-day scam site:** a scam or phishing site that is too new to be on public blocklists.
- **Candidate:** a domain or URL that may be dangerous. A candidate is not blocked yet.
- **Evidence:** facts collected from the site itself, for example a copied login page, a password form, a lookalike address, or a redirect chain.
- **Brand pack:** curated data about organizations that scammers copy: real domains, names, login pages, pictures and what the real organization never asks for.
- **Isolated browser:** a browser in a separate environment with no access to nxd secrets, customer data or the home network.

## Question

How should nxd automatically detect and validate zero-day scam sites without human effort, while making sure that reports cannot be abused to block competitors?

## Current state

**Blocking today is list-based, not detection-based:**

- `lists-update` runs four times a day (`server/cron/nxd:9`). It downloads the catalog in `core/lists/sources.ts:31-83`. The threat category currently combines Hagezi TIF, Hagezi Fake, DNSBunker CTI and the local `nxd-threat` file (`core/lists/sources.ts:48-83`).
- The local Finnish threat file has a format header but no entries (`core/lists/custom/nxd-threat.txt:1-4`). It is a place for hand-picked Finnish scam domains, not an automated feed.
- The blocklist generator reads the downloaded list files, normalizes and merges them into category masks (`core/lists/blocklist.ts:108-167`). The generated bundle is verified and installed atomically (`core/cdb/bundle.ts:1-12`).
- dnsdist applies own allow rules, then own deny rules, then profile-relevant blocklist categories (`core/cdb/decide.ts:76-105`). In the live Lua port, a threat-category block sets the threat flag and writes a threat-log line (`server/dnsdist/dnsdist.conf:582-640`).
- The `why` command already compares the live answer with the bundle decision and reports the matching categories (`core/checks/domain.ts:69-83`, `commands/checks/why.ts:29-65`). This is useful for later appeal and transparency work.

**Reporting today is manual:**

- The public page tells users to email scam addresses. It says every report is checked by hand before anything is blocked (`server/public/public-page.template.html:677-678`; Finnish text `:730-731`).
- The roadmap's report-a-domain idea already requires spam protection, rate limits, a review queue and no automatic block (`docs/plans/roadmap.md:231-232`). The B2B Phase 2 text keeps the same rule: storage → review queue → blocklist export, never auto-block (`docs/plans/roadmap.md:275`).
- There is no report database, no review UI and no scanner in the repo. API v1 is account self-service first (`docs/plans/api-v1.md:36-46`); the report pipeline is explicitly after API v1 (`docs/plans/roadmap.md:229-232`).

**The current data path can publish blocks, but not automated threat rows yet:**

- The SQLite store has accounts, users, profiles, limits, debug expiries, own domains, list status and SafeSearch rows. It has no threat-candidate or validated-threat table (`core/store/db.ts:61-113`).
- A normal store write republishes only `users.cdb` and `config.cdb` (`core/store/publish.ts:261-279`). `blocklist.cdb` is rebuilt after list downloads (`core/lists/fetch.ts:325-330`). Automated threat entries therefore need a new store table and a blocklist generator input; they should not be written into the repo-owned `core/lists/custom/nxd-threat.txt` on the server.
- The target architecture already separates the control plane from read-only DNS nodes (`docs/plans/decisions/2026-11-20-target-architecture.md:11-14`). Remote nodes are planned to pull the bundle (`docs/plans/roadmap.md:252`). A validated threat entry can use the same path.

**Privacy and runtime limits shape the design:**

- Full DNS query logging is off on purpose. Only daily counters and toggleable threat-hit lines exist (`docs/ki/conventions.md:93`). The B2B privacy model repeats that company admins must not see domains or per-person data (`docs/plans/roadmap.md:276-277`). Mining customer DNS queries for new scam candidates would be a privacy change and is not assumed here.
- Server TypeScript currently uses only `node:` built-ins at run time (`docs/ki/conventions.md:28`). A real browser scanner needs a browser and runtime dependencies, so it must be a separate service, not part of the DNS query path.
- The API design already has a narrow root boundary through `api-ctl.ts` (`docs/plans/api-v1.md:20-34`). A future report/write action should use the same narrow boundary instead of giving the scanner or API direct root access.

**Relevant outside services exist, but none is a ready answer:**

- `phish.fi` already accepts phishing emails, text-message screenshots and links, opens links in an isolated browser and sends abuse reports. Its API documentation is for submitting raw emails, not simple domain lookups. Its public threat statistics are aggregate data and say a listed domain is not a verdict. Its legal page says nothing leaves the service before an approval step, currently done by a human.
- urlscan.io has an API that scans a URL and returns structured results, a DOM snapshot and a screenshot. This can replace some scanner plumbing, but it does not by itself know which Finnish organization is being copied, and scan visibility, quotas and commercial terms need a separate check.
- PhishDestroy publishes a large live feed under CC-BY-4.0. It is useful evidence, but it is global and broad. It is not specific to Finnish banking scams.
- HaGeZi's newly registered domain lists are large, resource-heavy and warn about false positives and missing correction processes. They are candidate sources, not blocklists for nxd's default profile.
- Research systems such as Phishpedia show that visual comparison against brand references can identify phishing pages, but that is research evidence, not a production service nxd can simply adopt.

## Options

### 1. Keep as is: outside lists plus hand-checked reports

- Cost: almost none. The current list pipeline and email reports already exist.
- Risk: zero-day scams reach users before public lists catch them. Manual checking does not scale and depends on the owner's time. The funding application cannot honestly claim automatic detection and validation.
- Makes easier: operations stay simple. There is no scanner attack surface and no automated false positive risk.

### 2. Use outside detection as the verdict

Use ready feeds and scanning services as the main decision source. For example, import PhishDestroy or a commercial phishing feed, scan reported URLs with urlscan.io, and copy results into `nxd-threat` when they look malicious. Ask `phish.fi` whether its validated results can be shared as a feed.

- Cost: low to medium. Less code than building a scanner. Possible subscription or partnership cost. License checks are required for every feed.
- Risk: nxd inherits the outside service's false positives, blind spots and availability. Finnish banking scams may still be missed. Public feeds are broad and can be poisoned or abused. If `phish.fi` keeps human approval, the system is not automatic end-to-end. This also weakens the R&D story because the core detection work belongs to someone else.
- Makes easier: a quick pilot and a comparison baseline. Outside results are still useful as one evidence input even if they are not the verdict.

### 3. Build nxd's evidence pipeline (recommended)

Build a pipeline with four parts:

1. **Candidate intake.** Reports from users, customer lookalike watches, certificate-transparency/domain-age candidate sources and outside threat feeds all create candidates. A report is only a trigger. Reporter identity, reporter reputation and report count never decide the verdict.
2. **Isolated evidence collection.** A scanner outside the DNS nodes and outside the home network opens the candidate in a clean browser. It records the final URL, redirects, screenshot, visible text, forms, password or payment fields, TLS certificate, DNS/IP/network data and outside reputation results. It never uses real credentials and never submits form data. Query strings and fragments that may carry personal or one-time tokens are removed or redacted before scanning and before storage. It never touches customer DNS history.
3. **Validation.** Fixed rules compare the evidence with a curated Finnish brand pack. A separate vision/language model gives a structured second opinion. Blocking requires both the fixed evidence rules and the model to agree on strong evidence, for example: the page copies a bank or authority, asks for bank credentials or card data, and the domain is not an official domain for that organization. Weak or conflicting evidence becomes `watch` or `rejected`, not a block.
4. **Publishing and correction.** Validated rows live in a new SQLite threat table with evidence references, status, scope, first seen, last validated and expiry time. Global scam rows enter the threat category. Customer-specific lookalike rows stay customer-scoped and are not threat-logged unless the evidence shows a general scam. The blocklist generator reads active global rows as threat-category entries. Publishing still uses the verified atomic bundle. Entries expire unless revalidated. Every block has an evidence record and an appeal/recheck path.

The final normal path is automatic. No human is needed for each block in that final path. Humans still maintain the brand pack, audit samples, handle appeals and change the rules; this is configuration and quality control, not per-site validation.

- Cost: medium to high. New scanner service, evidence storage, brand pack, model integration, store schema, blocklist input, admin views and tests. The first prototype can be small, but production-quality validation is real work.
- Risk: scanner compromise, malicious-page cloaking, false positives, false negatives, model cost and model mistakes. These are controlled by isolation, evidence requirements, expiry, revalidation, appeal handling and by blocking only high-confidence cases. They are not removed completely.
- Makes easier: the funding application can describe a concrete automatic mechanism. nxd builds its own Finnish threat feed. Customer-specific lookalike-domain protection becomes possible. Reports become safe because they only start validation. Later API and admin work has a clear data model.

## The Devin API answer

Use Devin API cloud sessions as the first-version scanner. Do not let Devin make the final block decision alone, and do not give it git or DNS write access. The manual cost test uses Lite sessions capped at 3 ACU; the final mode remains open until cost and accuracy are measured.

What is verified:

- The API can create sessions with a prompt and a structured-output schema (`https://docs.devin.ai/api-reference/v3/sessions/post-organizations-sessions`).
- Structured output can be read back from the session (`https://docs.devin.ai/api-reference/v1/structured-output`).
- Devin sessions have a full desktop/browser environment and can interact with web pages (`https://docs.devin.ai/work-with-devin/computer-use`).

Limits that remain:

- Devin is a general software agent. A scanner needs a narrow, repeatable instrument. A general agent has more freedom than the task needs.
- One agent session per candidate is likely slow and costly at scale. Actual cost, latency and rate limits were not verified.
- The session runs in an outside cloud environment. That can be acceptable for a public scam page, but the pipeline must never send customer DNS history or secrets to it.
- Safety depends on prompt discipline. A fixed scanner with fixed output fields is easier to test, audit and reproduce.

The first version accepts these limits because the browser then runs outside mini and outside the home network. Devin must return fixed fields. Local nxd code checks those fields, and the owner reviews the resulting file before commit. The long-term production scanner choice stays open until cost, accuracy and reliability have been measured.

## Recommendation: option 3

Reason: it is the only option that meets both requirements at the same time. Detection can be automatic, and a report still cannot block anything by itself. The verdict comes from evidence collected from the candidate site, not from the reporter. Outside services remain useful as candidate sources and supporting evidence, but nxd keeps control of the block decision.

Recommended order:

1. **Build the first version small.** Mini is the controller: it queues candidates, calls the Devin API, stores results and writes the output file. No browser runs on mini.
2. **Use two scan lanes.** Lane 1 is the fast lane for user reports and strong lookalike candidates. Lane 2 is the background lane for filtered new domains and outside feed candidates. Both lanes use the same scanning method; only priority and candidate source differ.
3. **Define the evidence schema and brand pack.** Start with Finnish banks, authorities, Posti/OmaPosti-like delivery scams, Kela/OmaKela, tax authority and large telecom/payment brands. These imitation pages are the main target. Every official-domain claim needs evidence.
4. **Publish the first version through a reviewed file.** Add `core/lists/custom/nxd-scamwatch.txt` as a threat source (renamed during the manual-scan implementation from the earlier `nxd-automatic-threats.txt` working name). It contains only owner-approved domain entries and short date/source comments. Raw scan output, screenshots and long evidence stay outside the repo. The owner inspects the file, edits it when needed, commits, pushes and deploys.
5. **Measure before automation.** Measure wrong blocks, missed scams, scan time, scan cost and session reliability on Finnish scam pages and legitimate pages.
6. **Build the database publish path before automatic publishing.** Add the threat tables, validation states, expiry and blocklist generator input before strong cases can publish without the owner's manual commit.
7. **Only then connect wider intake.** Add the API report endpoint after API v1, and widen lookalike/NRD candidate sources after the validator has measured accuracy.
8. **Keep the privacy boundary.** Do not mine customer DNS queries. User reports are voluntary input. Customer-specific lookalike monitoring uses the customer's own domain because the customer asked for it.

What this needs from later roadmap items:

- **Item 7, API v1:** the report endpoint, authenticated customer reports, ownership checks, admin review/appeal views and narrow `api-ctl` write actions. The detector core should not wait for the Angular app; the store and publish path can be built earlier.
- **Item 8, VPS move:** scanner placement and scaling. The scanner must stay outside the DNS query path and outside DNS high-availability requirements. Bundle distribution already planned for remote nodes carries validated threat rows to every node.
- **B2B Phase 2:** the report-site pipeline changes shape from "manual review queue" to "evidence queue". The rule "never auto-block" should mean: a report never auto-blocks. A validated high-confidence detection may auto-block. This wording needs owner approval because the current roadmap text is stricter (`docs/plans/roadmap.md:232,275`).
- **Legal/privacy work:** report form privacy text, retention times for reporter data and evidence, customer contract text for automated blocking and an appeal process.

## Decided first version (owner, 2026-11-27)

- **Scanner split:** worker 1 is the fast lane for user reports and strong lookalike candidates. Worker 2 is the background lane for filtered new-domain and threat-feed candidates. Worker 2 runs all the time as a watcher, but scans only when its queue has a candidate and the scan budget allows it.
- **Cloud scanning:** Devin API cloud sessions open the pages in the cloud. Mini does not run the browser.
- **Session use:** the owner reports that two permanent free cloud sessions are available. The plan is one lane per session. The exact meaning and limits are still unverified.
- **Cost test:** the live API check showed that the dashboard's `free-for-teams` mode is not accepted by the public v3 API, and Fast failed with `billing_restricted` / `out_of_quota` while the organization had no quota. Owner approved Lite with a 3 ACU cap for manual scans as the cost test; the final mode remains open.
- **Write boundary:** Devin only returns scan results. It does not commit, push or change DNS. A local tool writes the result file.
- **Manual publish gate:** in the first version the owner inspects proposed entries and manually commits and pushes `nxd-scamwatch.txt`. This is the safety gate while accuracy is unknown. Implemented first slice (2026-11-27): `scan-domain <domain>` is a manual command on mini; it creates one disposable Devin Lite cloud-browser session capped at 3 ACU, records ACU and on-demand dollar usage, stores root-only evidence and a proposed entry under `/var/lib/nxd-scan/`, and never blocks, commits or changes DNS by itself. The two lane workers and candidate queues are not built yet.
- **Output content:** the repo file may contain short comments such as date, copied brand and evidence ID. Raw page text, screenshots and possibly sensitive URLs stay outside the repo.
- **Expected target:** bank-login imitations and OmaPosti/OmaKela-style pages are exactly the target class. The scanner can catch them when a candidate source finds the domain, the page is visible to the scanner and the evidence is strong enough. It will not catch every cloaked or unseen scam.
- **Automatic triggers:** worker 2 does not wait for user input. Its triggers are machine-readable events: newly registered lookalike domains, new certificates, outside threat-feed entries, customer domain watches and revalidation timers. In the first version a user report scans only the reported address.
- **Similarity watching:** after a scam is validated, a later version may search for related sites through the copied brand, server, certificate pattern, page copy or similar domain names. This expansion must start only after validation, so one false report cannot waste scan budget. A campaign watch lasts 7 days after the last confirmed hit; a new hit restarts the clock. Brand watching for banks, Posti, Kela, Yle and other often-copied Finnish organizations is permanent.

## Implementation continuation (approved plan, 2026-11-27)

Continuation split recorded 2026-11-27: 6a manual scan (this slice, done first); 6b background discovery and reporting, using certificate transparency, outside threat feeds and the Traficom RSS feed as candidate sources; 6c `scan-reports` plus a larger `core/scamwatch` brand-data module when scan volume justifies them; 6d automatic scan orchestration, database publishing and expiry. Preferred background direction: two Devin cloud sessions split into fast and background lanes, with GitHub Actions filtering kept only as a fallback if Devin limits or cost make that necessary; the real free-session and monthly-use limits must be verified before depending on them, and the final choice is confirmed after real scan volume, cost and accuracy are known. Background automation may report and propose entries but must not commit directly to the blocklist. The reviewed list was renamed from `nxd-automatic-threats.txt` to `nxd-scamwatch.txt`; automatic publishing may not start before the owner answers the remaining decision questions.

## Open questions for the owner

1. **Automatic block after validation:** open for the final system. First-version decision: **manual publish** — the owner inspects and commits. Later question: may strong validated evidence publish without that manual commit? Recommendation: **yes** — otherwise the system still depends on a human and does not meet the funding goal.
2. **Scanner placement:** first-version decision: **mini is only the controller, Devin cloud sessions run the browser**. Long-term production placement stays open until cost, accuracy and reliability are measured.
3. **AI use:** decided for the first version: **yes** — Devin API cloud sessions may process public page screenshots, visible page text and technical scan data. No customer DNS history or nxd secrets may be sent. The provider/data-processing check is still needed before customer production use.
4. **phish.fi contact:** unanswered. Should the owner ask the phish.fi maintainer whether cooperation or a validated feed is possible before nxd builds duplicate email-analysis machinery? Recommendation: **yes** — low cost, and it may reduce duplicate work. nxd should still keep its own block decision.
5. **Block expiry:** unanswered. Start with 7 days for automated entries, extended only by revalidation? Recommendation: **yes** — long enough for fast scams, short enough to limit stale false positives.

## Could not be verified

- Detection accuracy, false-positive rate, scan cost and scan volume. These need the prototype and a measured test set.
- How often scam pages hide content from scanners by location, network, browser type or repeated visits.
- Whether certificate-transparency and newly registered domain sources give enough useful Finnish lookalike candidates.
- Devin API cost, latency and practical rate limits for one session per candidate. The owner-reported two permanent free cloud sessions were not verified; exact concurrency, monthly time, API rate limits and terms need an account/API check.
- Whether urlscan.io's terms and scan visibility fit commercial use in nxd. The API shape was verified; the business terms were not.
- Whether phish.fi can or will share validated results, and under what license or contract. Its public API and public statistics do not currently provide a blocklist verdict feed.
- The exact browser sandbox stack. Playwright, a container, a separate VM and urlscan-style remote scanning were not compared in detail.
- The legal assessment of storing reporter data, screenshots and page content. This belongs in the legal checklist before the public form opens.
- Whether customers and regulators accept automated blocking without human approval. The appeal and correction process is required either way.

## Sources read this session

- Devin API — create session: https://docs.devin.ai/api-reference/v3/sessions/post-organizations-sessions
- Devin API — structured output: https://docs.devin.ai/api-reference/v1/structured-output
- Devin computer use: https://docs.devin.ai/work-with-devin/computer-use
- urlscan.io API overview: https://docs.urlscan.io/apis/urlscan-openapi
- phish.fi front page: https://phish.fi/
- phish.fi API documentation: https://phish.fi/docs/api
- phish.fi legal/privacy page: https://phish.fi/legal
- phish.fi public threat statistics API: https://phish.fi/api/public/threat-stats
- phish.fi pack format: https://phish.fi/docs/packs
- PhishDestroy live feed: https://phishdestroy.io/live/
- HaGeZi NRD repository: https://github.com/hagezi/nrd

## Roadmap follow-up

Done 2026-11-27: roadmap item 6 links this decision and records the first-version direction. Updated 2026-11-27: the manual `scan-domain` first slice is implemented with the reviewed file named `nxd-scamwatch.txt`; lane workers, database publishing, automatic publishing and expiry wait for the remaining owner answers.
