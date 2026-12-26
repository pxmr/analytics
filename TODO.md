# TODO

Ordered by what unblocks the most. Nothing here is a bug; the app works.

## Before the repo goes public

- [x] Add `LICENSE` (MIT matches the other repos). Without one a public repo is
      all-rights-reserved by default.
- [x] Add `THIRD-PARTY.md` with the notices that require shipping their text:
      Lucide (ISC), country-flag-icons (MIT), Simple Icons (CC0 artwork; marks
      belong to their owners), plus the npm dependencies.
- [x] Pin GitHub Actions to commit SHAs instead of `@v4`/`@v5` (supply chain).

## Product

- [ ] **Journeys**: ordered paths per `visit_id` (2,189 visits are already
      stored). The natural next view.
- [ ] **Entry and exit pages** per visit, plus dwell time from the gap between
      a page's view and the next within a visit.
- [ ] **Fingerprint outliers**: surface a single screen/UA/country combination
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

## Server / API

- [ ] Bind the API to `127.0.0.1` by default; it currently listens on `*:8787`.
      Fine for a laptop, not for anything reachable.
- [ ] No auth, no CORS policy, no rate limit: acceptable while local-only,
      a blocker if the UI is ever deployed.

## Known and accepted

- Country, screen and language splits are long-tail (94 / 398 / 95 values).
  Panels show the top values by default and expand to a scrollable full list;
  the chart remains uncapped.
- Buckets are UTC-aligned; a "day" runs 00:00–24:00 UTC, which shows as 01:00
  in Europe/Paris. Aligning to local time means handling DST.
- The analytics GHCR package is public so the host can pull it without
  credentials. If it is made private, the host needs `docker login ghcr.io`.
