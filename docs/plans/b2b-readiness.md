# Plan: B2B readiness — selling nxd.fi to IT companies

Status: draft for owner review (2026-11-17). A roadmap, not a scheduled plan: each item becomes its own Planned task. The owner-set order (ts-core → pre-VPS backlog class A → API v1 → VPS move, work-log 2026-11-14) is unchanged; this plan slots B2B work around it.

## Goal

Turn the private DNS filtering service into a product Finnish IT support companies (MSPs) can resell to their customers: per-customer encrypted DNS (DoH/DoT) with ad/tracker/malware/scam blocking, no on-device agent. Prove demand with free pilots first; incorporate and sign contracts only when the first paying customer is close (owner's sequencing, TODO 2026-11-17).

## Already tracked elsewhere — do not duplicate

| TODO item | Where it lives |
|---|---|
| Full restore drill on an empty server | `docs/plans/pre-vps-backlog.md` class B #6; `docs/legal-checklist.md` §1 table |
| External outage monitoring / status page | work-log 2026-11-09 open items; `pre-vps-backlog.md` class B #8; `legal-checklist.md` §1 |
| NIS2 duties (Traficom register within 1 month, 24 h / 72 h / 1-month incident reports) | `docs/legal-checklist.md` §1 — full duty list and the "Puuttuu" gaps |
| Terms of use | `legal-checklist.md` §5 (consumer version; B2B needs its own) |
| DPA for business customers | `legal-checklist.md` §6; deferred to first business customer |
| Business basics (toiminimi/Y-tunnus, ALV 20 000 € threshold, bookkeeping, YEL) | `legal-checklist.md` §4 |
| Single VPS move, test server, tag-only deploys, per-host settings | `pre-vps-backlog.md` class B #1–5; work-log 2026-11-09 |
| "Report a domain" idea (form, spam protection, review queue, never auto-block) | work-log 2026-11-09 API-phase items; the public page has a "Report a scam site" mailto since 2026-11-09 |
| Account → User → Profile model and quotas | exists: `docs/ki/server/02-profiles-and-filtering.md`; `add-account`, `set-quota`, `rate-limit` in `docs/ki/server/05-monitoring-and-cli.md` |
| Admin-command audit trail | exists: `save-admin-log` journald archiver, `/var/lib/admin-audit/` status files, `files.log` (conventions.md → Repo checklist) |
| iOS install package | exists: `core/profiles/mobileconfig.ts` — signed `.mobileconfig` (ts-core S4d) |
| Per-user debug log, 15 min default, RAM-only | exists: `debug-user`/`debug-log` → `/run/nxd-debug/<user>.log` tmpfs, max 5000 lines, auto-expire (`docs/ki/server/05-monitoring-and-cli.md`) |

## Phase 0 — Demand test (now; owner actions only, no code)

- Talk to 3–5 Finnish IT-tukiyritys; offer a free, time-boxed pilot. Success means concrete "would pay after the pilot" answers, not compliments.
- Outreach draft: appendix below.
- In parallel, the already-tracked owner question goes to Kyberturvallisuuskeskus: does an invite-only pilot (or a small paid service) count as NIS2 "publicly available"? The answer gates Phase 1 onboarding, not the conversations.
- Open-source decision can wait until the pitch demands it (Open questions).

## Phase 1 — Pilot-ready (gates the first external user)

Order: VPS move → NIS2 answer → pilot terms → onboard pilot accounts manually via the existing CLI (`add-account`, `add-user`, `set-quota`, `rate-limit` — all present).

1. **VPS move** — tracked in `pre-vps-backlog.md` class B. Required before pilots: the home line has near-daily outages (`legal-checklist.md` §1 conclusion), which kills credibility with paying-candidate customers.
2. **NIS2 scope answer** — owner asks Kyberturvallisuuskeskus (tracked). If in scope: Traficom operator registration within 1 month of meeting the criteria.
3. **Pilot terms (one page)** — what the pilot is (free, best-effort, no SLA), what data is processed (account and profile metadata; no query logging — `conventions.md` → Threat model), how to end it. Cheap insurance even though the TODO's reasoning says an unpaid pilot creates no business activity; that reasoning is the owner's, not verified legal advice.
4. **Status/monitoring** — tracked (class B #8); pilot customers will ask "is it down?". Needed before or at the first pilot.

## Phase 2 — MSP features (after API v1 and the admin app)

Everything here needs `api/` and `clients/admin/` (`docs/plans/api-v1.md`; the admin app is "later" in that plan's v1 scope). The data model Account → User → Profile and the quota knobs already exist; the new work is roles, UI and automation.

1. **MSP hierarchy and roles** — the core model change. New: an MSP account that manages customer accounts or end users with restricted rights (e.g. end customer gets install view + own domains only; no quota or user management). The big design decision is sub-accounts vs. customer grouping inside one account — see Open questions. Touches `accounts.lua`/`users.lua` formats (conventions.md → Repo checklist: format change lands in every reader/writer), api-ctl ownership checks, app UI.
2. **Partner API** — account-level API keys with scopes on top of `api-ctl.ts`; enables automated customer/profile provisioning at MSP scale. Reuses the api-v1 phase-4 write actions and adds account creation (owner-CLI-only today).
3. **Audit log UI** — per-change history: who changed which rule/domain/quota and when. The existing admin-log covers commands and `files.log` covers file changes, but there is no per-rule queryable record — needs a structured change log written by the mutating commands plus a UI. Scope it after checking exactly what admin-log and files.log already capture.
4. **Debug log UI** — web view of the existing `debug-user`/`debug-log` stream (`/run/nxd-debug/<user>.log`, 15 min default, tmpfs, auto-expire, max 5000 lines) plus a "Salli tämä" button that turns a shown blocked domain into an allow rule via the existing `allow-domain` path and validation. The privacy model is already solved: user-initiated, time-boxed, RAM-only.
5. **MDM install packages** — iOS `.mobileconfig` exists. Add Windows (PowerShell script / Intune profile for DoH) and Android (guided private-DNS setup page). Deliverables: generators or copy-paste guides per platform.
6. **Report-site pipeline** — structured report storage → admin review queue → approved domains exported to a blocklist; never auto-block. Formalizes the work-log "report a domain" API idea and replaces the mailto flow; includes spam protection, rate limits and a privacy text for reporter data.

## Phase 3 — B2B infrastructure

1. **Second VPS (HA)** — the TODO requires two independent VPS in different datacenters. The hard part is not the servers but client failover: DoH/DoT endpoints are configured per device and clients do not reliably fail over between resolver addresses. Options: dual documented endpoints, health-checked DNS failover for the resolver hostname (has a DoH bootstrap problem), or active/passive with fast manual cutover plus monitoring. State is a second question: shared blocklists vs. per-server customer data. Needs its own decision report before any code — recommend post-launch unless pilots demand it.
2. **Pricing tiers** — map tiers onto the existing knobs: `set-quota` users/profiles per account, `rate-limit @<account>` pooled QPS, plus new knobs if needed (sub-accounts, stats retention). Reference defaults today: 5 users, 20 profiles, 150 qps pool per account (`docs/ki/server/02-profiles-and-filtering.md`).

## Phase 4 — Legal and commercial (timed by the first contract)

Owner's sequencing: nothing here before demand is proven; Oy when the first contract is close.

1. **Company** — owner's note: skip toiminimi, incorporate Oy when the sale is certain (online incorporation, no share capital needed now); claims a 4-month unemployment testing period applies — verify with TE-palvelut/Kela before planning around it. `legal-checklist.md` §4 has the toiminimi/ALV/bookkeeping/YEL baseline either way.
2. **NIS2 as a company** — operator registration plus the incident reporting process (24 h warning / 72 h update / 1-month final report). The "Puuttuu" column in `legal-checklist.md` §1 becomes real work: 1–2-page risk model, incident guide, alerting to a phone. SLA outage credits hang off this.
3. **B2B contracts** — terms of use (B2B variant of §5), SLA (the uptime figure must match delivered infrastructure: single VPS → modest target, HA → higher), DPA (GDPR art. 28 template per §6).
4. **Pricing packages** — final tiers on the Phase 3 knobs. Consumer-law items in §5 (14-day withdrawal etc.) do not apply to B2B, but confirm per contract.

## Open questions for the owner

1. **Open source?** — the TODO asks "avoin lähdekoodi?". Not needed for demand testing; decide at launch or when a prospect asks. Options: keep private / open-source the server code at launch / open-source now. Recommendation: if opened, publish the code but keep operational runbooks and security-sensitive docs private — a public repo is a trust asset for a security product, and self-hosting does not remove the value of the managed service (lists, updates, support). The unemployment-benefit reasoning in the TODO is the owner's; verify with TE-palvelut.
2. **MSP model** — sub-accounts under an MSP account, or one account with customer labels and per-customer rights? Determines the Phase 2 data-model change. Recommendation: sub-accounts (matches the existing Account → User → Profile recursion and keeps api-ctl ownership checks simple), but it is the biggest design decision and needs its own plan.
3. **HA timing** — is two-VPS required for the first paying customers, or post-launch? Recommendation: post-launch; single VPS + external monitoring + tested restore + a fast manual failover runbook covers early customers.
4. **Pilot terms** — one-page pilot agreement, or rely on the free-pilot reasoning alone? Recommendation: one page; cheap.
5. **Phase 2 order** — recommendation: partner API / provisioning and the admin-app foundation first (they unblock onboarding and daily use), the long tail (MDM guides, report pipeline) after.

## Appendix — pilot outreach draft (FI)

Draft to personalize before sending (recipient name, their customer count, which platforms they support). Check every product claim against what actually exists at send time — at pilot stage the install story is the iOS `.mobileconfig` download plus Android DoT name and browser DoH address in the install view; Windows guidance may still be pending.

```text
Aihe: Ilmainen DNS-suojauksen pilotti asiakkillenne

Hei [nimi],

Olen itsenäinen kehittäjä ja olen rakentanut nxd.fi-palvelun:
salattu DNS (DoH/DoT) mainos-, seuranta- ja huijaussivujen
suodatuksella. Asiakkaan laitteeseen ei asenneta agenttia —
riittää yksi DNS-asetus (iOS:iin latautuva .mobileconfig-profiili,
Androidille ja selaimille oma ohje/osoite).

Käytännössä asiakas saa:
- mainos- ja seurantatietojeneston valmiilla listoilla
- omat sallitut ja estetyt domainit asiakaskohtaisesti
- suojan, joka ei hidasta nettiä eikä näy laitteessa

Miksi teille: asiakas saa tietoturvaa ilman, että te
hygienioitte tai valvotte hänen laitteitaan — ja voitte tarjota
suojattua DNS:ää osana omaa palveluanne.

Pilotti: haluaisitteko kokeilla maksutta 1–2 kuukautta 1–3
oman asiakkaanne kanssa? Teemme profiilit ja asennuslinkit,
te keräätte käyttäjien palautteen. Palvelu on varhaiskehitysvaiheessa:
toimii, mutta ilman SLA:ta.

Jos kiinnostaa, sopiiko 15 minuutin puhelu tai tapaaminen?

Terveisin,
[oma nimesi]
nxd.fi
```
