# TODO

Ordered by what unblocks the most. Nothing here is a bug; the app works.

## Before the repo goes public

- [ ] Add `LICENSE` (MIT matches the other repos). Without one a public repo is
      all-rights-reserved by default.
- [ ] Add `THIRD-PARTY.md` with the notices that require shipping their text:
      Lucide (ISC), country-flag-icons (MIT), Simple Icons (CC0 artwork; marks
      belong to their owners), plus the npm dependencies.
- [ ] Pin GitHub Actions to commit SHAs instead of `@v4`/`@v5` (supply chain).
- [ ] Add a `gitleaks` step so a future `visitor.key`/`.env` cannot be committed.

## Product

- [ ] **Journeys** — ordered paths per `visit_id` (2,189 visits are already
      stored). The natural next view.
- [ ] **Entry and exit pages** per visit, plus dwell time from the gap between
      a page's view and the next within a visit.
- [ ] **Fingerprint outliers** — surface a single screen/UA/country combination
      that owns a large share of a day. This is how the `1600x1600` automation
      was found (471 views, one fingerprint); it deserves a view, not a manual
      SQL query.
- [ ] Reconsider **cumulative** as a chart mode (removed in favour of stacked).
- [ ] Chart height currently fixed at 320 px; on very wide screens the data
      gets flatter than it needs to be.

## Data

- [ ] Replace the manual Umami CSV export with a repeatable script (the psql
      query and the `ssh` invocation are only in this session's history).
- [ ] `scripts/umami-import.py` drops `utm_*` and `referrer_query`. UTM is the
      only populated field left out, and it is readable inside `query` today.
- [ ] After any local `collector ingest --fresh`, re-run the Umami import: the
      rebuild drops the `view` table.

## Server / API

- [ ] Bind the API to `127.0.0.1` by default; it currently listens on `*:8787`.
      Fine for a laptop, not for anything reachable.
- [ ] No auth, no CORS policy, no rate limit — acceptable while local-only,
      a blocker if the UI is ever deployed.

## Collector (deployed, stable)

- [ ] Back up `/var/lib/analytics/visitor.key` on the host. It is the only file
      there that cannot be re-derived.
- [ ] GeoIP databases refresh monthly by hand; a timer or a note in the unit
      would make that reliable.
- [ ] Schema loading still strips `--` and splits on `;`. Correct today,
      fragile in principle — `PRAGMA user_version` + numbered migrations is the
      boring fix.
- [ ] `modernc.org/sqlite` caps ingest at roughly 10k rows/s. Fine at 25k/day;
      the lever if a multi-year backfill is ever needed is `mattn/go-sqlite3`.

## Known and accepted

- Bot traffic is not filtered. The
  `Mozlila/5.0 (Linux; Android 7.0; SM-G892A Bulid/NRD90M; wv) ... Moblie Safari`
  user agent is a known webshell scanner, not a browser. It sends a
  `google.com` referer and probes for `cache.php`, `.env`, `wp-config`, and
  similar files. The collector's UA-only rules currently label it `human`
  because `mozlila`/`bulid`/`moblie` are not in `collector/classify.go`.
  Keeping it in the raw data is deliberate. If filtering is added later, do it
  as a classifier rule and re-ingest, not by rewriting rows.
  Sources: [Trunc](https://trunc.org/learning/the-mozlila-user-agent-bot),
  [Duggan](https://dugganusa.com/post/mozlila-user-agent-webshell-scanner-public-scripts),
  [Wordfence](https://www.wordfence.com/blog/2023/01/holiday-attack-spikes-target-ancient-vulnerabilities-and-hidden-webshells/).
- Country, screen and language splits are long-tail (94 / 398 / 95 values).
  Panels show the top values by default and expand to a scrollable full list;
  the chart remains uncapped.
- Buckets are UTC-aligned; a "day" runs 00:00–24:00 UTC, which shows as 01:00
  in Europe/Paris. Aligning to local time means handling DST.
- The repository is private for now; the collector image and its GHCR package
  remain public so the host can pull it without credentials. If the package is
  made private, the host needs `docker login ghcr.io`.
