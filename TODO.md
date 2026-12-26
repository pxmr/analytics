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

- [x] **Journeys**: visit flow and top journeys are built from ordered
      `visit_id` paths. Next: individual visit timeline/detail view.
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

- [x] Replace the manual Umami CSV export with repeatable scripts:
      `scripts/umami-refresh.sh` + `scripts/umami-import.py`.
- [ ] `scripts/umami-import.py` drops `utm_*` and `referrer_query`. UTM is the
      only populated field left out, and it is readable inside `query` today.
- [ ] Import non-pageview Umami events (`event_type != 1`); the current view and
      all session `views` counts are pageviews only.
- [ ] Retire the old `analytics-collector` GHCR package if it still exists in
      GitHub package settings (code and host data were removed).

## Server / API

- [x] Bind the API to `127.0.0.1` by default (`HOST=0.0.0.0` is set only in the
      container compose config).
- [ ] No auth, no CORS policy, no rate limit: acceptable behind the edge proxy
      only; a blocker if the API is ever exposed directly.

## Known and accepted

- Country, screen and language splits are long-tail. Panels render every value
  in one scrollable state (no show-all/collapse toggle); the chart remains
  uncapped.
- Visit flow shows the first five page steps; visits longer than five pages are
  summarized by the `continue beyond page 5` footer count. Bounce and session
  depth are session-level; visit-level bounce/depth is not implemented.
- Buckets are UTC-aligned; a "day" runs 00:00–24:00 UTC, which shows as 01:00
  in Europe/Paris. Aligning to local time means handling DST.
- The analytics GHCR package is public so the host can pull it without
  credentials. If it is made private, the host needs `docker login ghcr.io`.
- The app follows the other stateless edge apps: image `:latest` is rebuilt on
  push to `analytics` main and auto-pulled/recreated by `edge-apps.timer`
  (health-gated). The `edge` compose stack pins `ghcr.io/pxmr/analytics:latest`.
  No Renovate or digest-bump workflow is required for this app.
