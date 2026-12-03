# B31 — Audit fixes (2026-12-02) + open rows after B30 · HEAVY (SINGLE: Opus 5.5)

GO (Ken, 2026-12-03 00:12 MST: "if you need to redo Upstream code Downstream code or anything else let's just do it now so it's done"). The chat set STATE (`current_batch: B31`, `status: not-started`, B31 row `todo`). Was: HOLD until Ken says "run the list".
Source: Project chat audit 2026-12-02 (Project doc `claude/seo-app-v2-audit_2026-12-02_0230.md`). Repo state audited: `4c20ab11` (B30 done, tag `handbook-v3.18.0`).
Inputs: this file, `fork/reports/B30.md`, `fork/reports/field-round-b30-2026-12-01.md`, `fork/reports/field-apexhm.com-2026-12-01.md`, `fork/FORK.md`, `fork/MAINTENANCE.md`. WO-001 / WO-013 cause and evidence: Project doc `claude/seo-app-v2-apexhm-skipped-pages-root-cause_2026-12-02_2230.md` (chat, 2026-12-02).

## Rules

- HEAVY because of WO-012 and WO-013 (contract fields). WO-001 was built without a contract change. Every other WO stays deterministic and contract-free.
- STATE protocol: never ask Ken; documented default + revert phrase in `fork/reports/B31.md` § Decisions.
- B20 prevention: red test at the public entry point first (`fork/runs/b31/wo<NNN>-red.txt`) → class fix at one derivation point → guard. Each fix keeps its true case open.
- Unaffiliated sites: read only, normal pacing, no contact.
- Ken's scope rules decide every borderline call: only checks that affect Google rankings, SEO or GEO (2026-11-18); nothing up to interpretation, black or white (2026-11-26); a site check is plug and play, and a failure is found and fixed, not reported (2026-11-28).
- Session checks: `pnpm types:check`, `lint`, `test`, `format:check`, map suite (`pnpm exec vitest run --root fork/scripts lib/`) vs `fork/BASELINE.md`.
- Red logs: no home path in committed files (`sed -i "s#$HOME#~#g" fork/runs/b31/*.txt` before commit).
- Queue rows: the first run adds one `fork/queue.md` row per WO (single-space cells, inside the prettier-ignore block).

## Work orders (in this order)

### WO-B31-001 — a site under the page limit is read in full, every run

- Evidence: apexhm.com run `hb-ea597016` (B30 exit, Quick 50, site 38–39 pages) did not read `/funnels/jlodge-purchase-…` or `/funnels/jlodge-refinance-…` (both linked from the home page) and read `/funnels/jlodge-arm-…` instead. The B30 report names "crawl order variance in the upstream crawler" without a cause. SUPP-03, SUPP-06, P2-04, P5-09, P5-15 and P7-08 counts moved with the page set.
- Cause (found 2026-12-02 by the chat; stored audit rows via the local MCP `get_audit_pages`, live probes; not crawl order: 39 < 50, nothing capped):
  - The site renders its LeadPops funnel links by User-Agent. Smartphone UA → `<a href="https://apexhm.com/funnels/jlodge-…">`. Every other UA tested (`OpenSEO-Audit/1.0`, `Mozilla/5.0 (compatible; OpenSEO-Handbook/1.0; …)`, desktop Chrome, desktop Googlebot) → `<a href="#" data-fancybox-iframe="1" data-type="iframe" data-src="…/funnels/jlodge-…">` (header "FREE Tools" items: `data-src`, no `href`).
  - Varnish caches one copy per URL for up to 1 h (`cache-control: max-age=3600`, `x-cache: Mortgage HIT/MISS`) and sends `Vary: Accept-Encoding` only: every client gets the copy of whoever filled the cache.
  - Both crawlers follow `href` only, so a run reads a funnel page only when a page linking it was cached as the smartphone copy at crawl time. `hb-6e24de68` (2026-11-28): `/` smartphone copy (internal links 29 = 20 + 9 funnels; 9 funnels at depth 1), every other page desktop (20). `hb-ea597016` (2026-12-01): `/` desktop (20); `/adjustable-rate-mortgage/` smartphone (28 = 20 + 8 funnels incl. `arm`; funnels at depth 2). Live 2026-12-02, cache misses: smartphone `/` 29, desktop `/` 20, smartphone ARM 28, desktop ARM 20. Screaming Frog 2026-11-28 (same hour as `hb-6e24de68`): the same 9 funnels, every inlink from `/`.
  - `jlodge-arm` is linked only from `/adjustable-rate-mortgage/` (the B30 report's "all three linked from the live home page" was wrong). The site has 19 funnel pages (7 in the header menu on every page + 12 page CTAs: `/` purchase + refinance, `/buy/` purchase, `/refinance/` refinance, 15-year, 30-year, ARM, FHA, VA, USDA, jumbo, 203k, HARP, reverse); all 200, `noindex, nofollow`. Per run: 10 (`hb-6e24de68`) and 11 (`hb-ea597016`) funnels unread; 9 (the 15-year … reverse CTAs) read by no run.
  - Second gap, same site: robots.txt `Sitemap: https://apexhm.com/wp-sitemap.xml` answers 404; Yoast serves `/sitemap_index.xml` (5 child sitemaps, 55 `<loc>`). Handbook `sitemapCollector` reads only declared locations (`/sitemap.xml` only when none is declared), so the run said "No XML sitemap" (false; P3-19 "Sitemap: line does not resolve" is true) and never read 25 indexable, 200, self-canonical pages listed only there: `/test/`, `/thrive-test/`, `/homepage-2/`, `/sample-blog-post/`, `/landing-page-{1,2,3,4,5,7,8}/`, `/local-pros-in-{encinitas,la-jolla,solana-beach,del-mar,downtown-san-diego}/`, `/quick-quote/`, `/secure-application/`, `/about-jaxon-lodge/`, `/reviews/`, `/team-members-archive/`, `/testimonials/{hellen-lee,marcus-blifford,jason-petterson}/`, `/./blog/`.
  - Site on 2026-12-02: 73 HTML pages = 29 linked + 19 funnels + 25 sitemap-only. Read: `hb-6e24de68` 38, `hb-ea597016` 37, Screaming Frog 38.
- BUILT by the chat 2026-12-03 (red log `fork/runs/b31/wo001-red.txt`; types, lint, format, tests green: 462 files / 3 080). Ken's go covers the upstream files (logged in `fork/UPSTREAM-EDITS.md`). No contract change (1.13.0 kept), so the earlier plan (`DiscoveredBy` value `lightbox`, source marker `fallback`, minor bump + ADR) is dropped:
  - (a) Check a site: `engine/lightbox-targets.ts` reads `data-src` / `data-href` of every `<a>`; `crawl-fetch.ts` keeps them beside the snapshot (`PageExtra.lightboxTargets`); `site-crawl.ts` `crawlTargets` discovers the same-host ones as `raw`. Never added to `snapshot.links`: inlink counts, orphan and link checks unchanged. Guard: `site-crawl.test.ts` "lightbox link targets".
  - (a2) Site Audit (basic crawl, upstream): `page-analyzer.ts` returns same-origin `lightboxTargets` (cap 100); `siteAuditWorkflowPersist.ts` queues them like links (same robots / page filters), not stored as links. Guard: `siteAuditWorkflowLightbox.test.ts`.
  - (b) `sitemapCollector`: when the declared locations hold no sitemap, `/sitemap.xml`, `/sitemap_index.xml`, `/wp-sitemap.xml` are tried in turn; the first with a sitemap wins and misses before it are not recorded; when none works every location tried is listed (P3-12 evidence). P3-12 "No XML sitemap" then opens only when all fail; P3-19 fix names the working URL (`support.ts` `sitemapLineFix`); sitemap evidence cites the first readable file (`readableSitemap`). XML helpers moved to `collectors/sitemap-xml.ts` (line limit). Guards: `fetch-collectors.test.ts` "sitemap collector fallback locations", `url-inventory.test.ts` "declared sitemap is dead".
  - (b2) Upstream `discovery.ts`: `/sitemap_index.xml` and `/wp-sitemap.xml` tried once when robots.txt + `/sitemap.xml` list nothing. Guard: `discovery.test.ts`.
  - (c) Not built: `coverage.unread` already names cap leftovers and failed fetches (ACCURACY #0); with (a) + (b) an under-limit run has no other unread discovered URL. Autopilot: confirm on the apexhm rerun; build only if a discovered URL is left unnamed.
- Left for the autopilot: BadGEO seed (home links `/lightbox-only/` only through `<a href="#" data-src="/lightbox-only/">`; read on two reruns with identical page sets; BadGEO 0 / 0 kept); apexhm.com Whole site rerun ×2 reads every live page (73 on 2026-12-02; rebuild the expected list at run time from the live sitemap index + funnel `href` / `data-src`), no "No XML sitemap", P3-19 names `/sitemap_index.xml`; the 25 sitemap-only pages and 19 funnels now add findings: list the count changes per rule in the report; `fork/BASELINE.md` test counts.
- Revert phrase: none (defect).

### WO-B31-002 — hygiene findings never in Must / Should

- Evidence: `registry-effect.json` gives P8-02 (colour contrast) `hygiene` ("no search or AI effect"); `checks/axe-rules.ts` opens it S2, so it shows under Should fix and in the dashboard top fixes. `fixList.ts` folds hygiene only for S3 / S4 (WO-B22-001).
- Done when: every finding whose effect is `hygiene` sits in its group's Housekeeping fold; top fixes skip hygiene; grade and CSV unchanged; `fixList` test with an S2 hygiene finding.
- Revert phrase: "hygiene can be Should".

### WO-B31-003 — AI-judged findings in their own section

- Evidence: LLM findings sit in Must / Should / Nice beside black-and-white ones (sorted after them). apexhm P5-04 moved 4 → 6 pages between reruns with no rule change (B30 exit). Runs carry "llm unsure … unstable" and "output failed schema validation twice" BLOCKED items (antiquecandleco.com 2026-11-28, wellnessforzebras.com 2026-11-27). Held list 4.4 (offered 2026-11-26).
- Done when: Must / Should / Nice hold deterministic findings only; AI-judged findings sit in one collapsed "AI review (judgment, not pass / fail)" section after Nice, with the same done state; dashboard top fixes deterministic only; client report and CSV show the source; grade unchanged (LLM findings never cap, ADR-019).
- Revert phrase: "AI findings back in the fix list".

### WO-B31-004 — AI verdicts repeat on an unchanged site (was WO-B17-012, deferred run 85)

- Evidence: temperature 0 never verified on Sonnet 5.5; the verdict cache keys on model + prompt sha256, so a changed page set gives fresh verdicts.
- Done when: flip count on one stored site, two judge passes over the same stored evidence (≤ $0.50); one probe call with temperature 0 on `claude-sonnet-5-5` through the Anthropic base URL: accepted → judge and map use it; refused → default kept, reason recorded; schema-validation failures counted per item and the request schema fixed where the cause is ours. Target ≤ 1 flip per 10 items.
- Revert phrase: "default temperature".

### WO-B31-005 — judge model id follows the API base URL

- Evidence: `llm/model.ts` `DEFAULT_MODEL = "anthropic/claude-sonnet-5.5"` (an OpenRouter id). This install calls `api.anthropic.com` (RUNBOOK § LLM checks), so a lost `HANDBOOK_LLM_MODEL` line in `.env.local` leaves every AI item BLOCKED with no named cause.
- Done when: with the Anthropic base URL, OpenRouter ids map to Anthropic ids, or the start check names the mismatch; preflight prints the model in use; guard test.
- Revert phrase: none.

### WO-B31-006 — ops gaps

- (a) MAINTENANCE M5 step 5, open since B13: `start-build.sh` does not use `fork/scripts/ops/sidecar-up.sh` (two start paths). Done: `start-build.sh` calls it; M5 step 5 removed.
- (b) RUNBOOK restore drill never recorded. Done: drill run once (scratch database; row counts of `handbook_run` and `projects`); result line in RUNBOOK.
- (c) No database-size watch (the watchdog checks disk, backups and the 1 GB storage bucket, not the Supabase database). Done: `ops status` prints `db_size_mb`; the watchdog warns at ≥ 80 % of `HANDBOOK_DB_LIMIT_MB` (default 500).
- (d) WO-B13-F01: `Promise.all` over one `db` client timed out at 5 s on 6 / 7 requests (sequential 0.7 s), never followed up. Done: hot-path `Promise.all` over `db` listed; each made sequential or pool-safe; guard. Close WO-B13-F01.
- Revert phrases: none.

### WO-B31-007 — weekly ops summary without a session

- Evidence: the MAINTENANCE loop log has no M5 row since B13 (2026-11-20); nothing starts M5. A red watchdog is a Windows toast only until `RESEND_API_KEY` + `HEALTH_ALERT_EMAIL` are set (Ken item).
- Done when: `openseo-weekly.timer` (Sunday, after the self-test) runs a script (no LLM) that writes `ops status`, 7-day watchdog level changes and restart counts, self-test, backup age, disk and database size to `$OPS_EXCHANGE_DIR/ops-weekly-<date>.md` (default `seo-app-exchange/from-code/`) and one M5 row in the loop log. Plus `ops notify-test`: one test toast + email through the W8 path, printing only the HTTP status (lets Ken confirm the alert email after adding the `.env.local` lines).
- Revert phrase: "no weekly summary".

### WO-B31-008 — field-test ledger and convergence current

- Evidence: `fork/FIELD-TESTS.md` ledger and Rounds stop at 2026-11-24; `fork/reports/convergence.md` says "Done: no · 0 of 2". Outside the ledger since: wellnessforzebras.com (Semrush), evolvedmechanical.com + antiquecandleco.com (round 3, Semrush), apexhm.com (Screaming Frog).
- Done when: `field-test.ts --tool "Screaming Frog"` reads Frog exports (`FROG_MAP`); the 4 comparisons are in the ledger with verdicts; M6 convergence wording is tool-agnostic ("tool-only row"); `convergence.md` regenerated; the report names what is left to "done".
- Revert phrase: none.

### WO-B31-009 — live pass of round-3 app-only findings (held 6.1)

- Evidence: evolvedmechanical.com 60 (`hb-34633162`) and antiquecandleco.com 93 (`hb-da7825ff`) never checked live (B30 field round 3.4: budget).
- Done when: every S1 / S2 finding + 10 sampled S3 / S4 per site checked live, verdict per row; a false reading that is deterministic and small is fixed here (red test first), any other is queued with its case.

### WO-B31-010 — own images on unrendered pages are size-checked (held 6.2)

- Evidence: apexhm `Untitled-2.jpg` (182 KB, one team-member page) not measured; P2-05 reads rendered pages only.
- Done when: fetch-time size probe (HEAD, then a ranged GET when no length) for the site's own `<img>` on unrendered pages, capped and deduplicated; P2-05 names it; the apexhm Frog import misses 0.
- Revert phrase: "rendered pages only".

### WO-B31-011 — antiquecandleco.com readings not yet attributed (held 6.3, 6.4)

- Evidence: SUPP-17 page sets (10; 57 product pages ≈ 0 own words); P3-20 S2 (3 pages, `/checkouts/` XHR disallowed); P2-05 88 → 464 pages after the 100 KB line.
- Done when: each checked live; false → fix or queue; true → noted in the field report.

### WO-B31-012 — SUPP-20 resource cap note stored (held 6.5)

- Evidence: SUPP rules get no item-status row (ADR-020), so "N resource URLs checked (cap 300)" is never stored (nwpersonaltraining.com).
- Done when: additive coverage field (contract minor bump + ADR); the run page shows the cap note when the cap was hit.

### WO-B31-013 — same URL, different HTML by device, cache not told (SUPP-33)

- Evidence: apexhm.com, cache misses forced with a unique query string, 2026-12-02: smartphone UA vs desktop UA → internal `<a href>` links 29 vs 20 on `/`, 28 vs 20 on `/adjustable-rate-mortgage/`; `Vary: Accept-Encoding` only. The shared cache then serves whichever copy came first to every client (Googlebot Smartphone included) for up to 1 h, so what Google indexes depends on who filled the cache. Root cause of WO-001's run-to-run drift on the site side.
- Rule: Google Search Central, "Mobile site and mobile-first indexing best practices" (last updated 2025-12-10): dynamic serving "relies on user-agent sniffing and the Vary: user-agent HTTP response header"; Google indexes the smartphone crawl. Handbook candidate SUPP-33 (old Project).
- Done when: probe `/` + 2 template samples, each fetched twice with a unique query param (`?hb-device=<run8>-d` with the Handbook UA, `-m` with a smartphone browser UA; ≤ 6 requests per run); finding when the same-host `<a href>` sets differ and the plain URL's `Vary` lacks `User-Agent`; evidence = both link counts, the differing URLs (≤ 10), the `Vary` value; S3; nothing when a probe fails or the sets match; registry + tags; unit guard at the check entry point (BadGEO cannot vary by UA); apexhm opens it on `/` and `/adjustable-rate-mortgage/`.
- Revert phrase: "no device probe".

### WO-B31-090 — exit

- Session checks; BadGEO 0 / 0, GoodGEO 0; goldens Δ listed; in-app apexhm.com Whole site rerun ×2 reads every live page (WO-001) and opens SUPP-33 (WO-013); `fork/reports/B31.md` with Decisions (revert phrases); tag `handbook-v3.19.0`; copies to `seo-app-exchange/from-code/`.

## Not in this batch

- Dependency advisories (`pnpm audit --prod` 2026-12-02: 4 critical, 15 high, all in upstream's tree; upstream `main` not fixed; app bound to 127.0.0.1): checked at M1 (MAINTENANCE M1 step 6). An override in `pnpm-workspace.yaml` is an upstream-file edit → ask Ken first.
- Next field round after B31: 3 matched sites on `handbook-v3.19.0`, one with ≥ 100 sitemap URLs, Screaming Frog as the second opinion (M6).
- Held list §4 items (phrases only): "store the shown scope count", "add click depth", "add the Semrush length checks".

## Residual weaknesses

- Resolved 2026-12-02 (was SUPPORTED: "WO-001's cause is unknown until the stored runs are compared; it may sit in upstream crawler code (then a hook-sized fix or ESCALATE)"): cause found, site side + `href`-only discovery + declared-only sitemap; fix is Handbook-side, no upstream edit.
- SUPPORTED: Site Audit (basic crawl) keeps upstream discovery (`href` + robots / `/sitemap.xml` only); on such sites its page count stays below Check a site's. Changing it is an upstream edit → ask Ken.
- SUPPORTED: both crawlers read as desktop-class agents; Google indexes with a smartphone agent. On a dynamic-serving site the link graph the app judges is the desktop copy; WO-013 names such sites.
- SPECULATIVE: `<a data-src>` on other sites may point at images or video in a lightbox; the page-like filter and the HTML content-type check drop them at the cost of a few fetches within the limit.
- SPECULATIVE: the Anthropic endpoint may refuse temperature 0 for Sonnet 5.5 (WO-004 records it).
- SPECULATIVE: separating AI findings (WO-003) may make Ken read them less; they stay one click away.
