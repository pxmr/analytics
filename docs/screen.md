# The screen

> **Nothing is implied. Everything is visible and reversible.**

Counts are exact, never sampled. Every category is its own line, nothing is
folded into an "other" bucket, and every exclusion is a visible chip.

## Source

`scripts/umami-import.py` copies an export of Umami's rows into a local `view`
table. Umami remains the system of record; this repository only reads it. The
import is a snapshot for iterating on the view, not a second tracker.

## Chart

- One chart: `views / sessions / visits`, or one line per kind for any
  dimension. The chart opens grouped by `service`; switching to
  `views / sessions` shows the combined measures. Dimensions: `service`,
  `country`, `device`, `browser`, `os`, `language`, `referrer`,
  `referrer path`, `page`, `page title`, `screen`, `query string`, `city`,
  `region`.
- Every line is drawn from zero, overlapping, never stacked. All categories are
  shown; nothing is capped or hidden.
- Colours are semantic where a kind has one (Android green, Windows blue,
  Firefox orange, …); the rest come from a palette and generated hues.
- Hover a bucket for its date, total, and the eight largest lines behind it.
- Zoom or brush to change the window; the KPIs and panels follow. Double-click
  to reset.

## Filters

- Clicking a category chip **selects that value for the whole query** (KPIs,
  panels, and every other dimension) and keeps the selection when you switch
  tabs, until you click it again.
- Each selected dimension shows `=` or `≠` in the filter row; `≠` excludes its
  values instead.
- Excluded dimensions always subtract, while positive dimensions combine with
  the `and` / `or` control.
- Excluded values disappear from the chart, legend and panels; the filter row
  keeps them visible and reversible.
- A panel shows the filtered data; the panel of the filtered dimension keeps
  all its values so the selection can be widened.
- In the ungrouped view the chips toggle series visibility instead of
  filtering; at least one measure stays visible.
- In the `service` chart, the legend chips behave like any other category: you
  can select one service or both.

## KPIs and panels

- KPIs: visitors, visits, views, bounce rate, visit duration (average per
  visit).
- Panels are grouped into **visitor** (device, browser, OS, country, screen,
  language: fixed per session) and **visits** (visit flow, top journeys, and
  pages: action-driven). Every card has a single flat header (`CardHeader`),
  and there is no collapsed vs show-all state: all values are rendered in one
  scrollable state, with no UI transitions or animations.
- The visit flow starts at the entry source and shows every page node for the
  first five page steps in a scrollable flow area. Links are weighted by
  visits; clicking a source filters by entry referrer and clicking a page
  filters by page. Visits longer than five pages are counted in the footer
  (`N visits continue beyond page 5`). Nodes are virtualized and links batched
  for rendering performance.
- The top journeys table lists every exact visit sequence with visit and
  pageview counts. Journey steps include their query string when present, so
  `/devices` and `/devices?q=...` stay distinct.
- Referrer attribution is visit-level: the landing action's referrer is copied
  to every action in the visit as `entry_referrer`, so selecting a referrer
  includes the whole visit. The sessions `latest referrer` is the latest
  visit's entry source.
- Panels: device, browser, OS, country, screen, language, and pages with their
  titles. Pages group by full `path?query` and filter by that combined value;
  the raw `path` filter (used by chart/flow page clicks) still selects path
  alone.
- The **sessions** card is the first visitor panel and spans the full row. It
  is a 13px aligned table with columns in this order: visits (`N visits`),
  views (`N views`; only pageviews are imported), location, browser, OS,
  device, latest referrer, and last seen (relative time with full timestamp
  tooltip). Clicking a property selects it as a filter like the visitor panels.
  It is paginated 100 rows at a time. Last seen uses `just now`, `N minutes
  ago`, `about N hours ago`, `N days ago`, then absolute date after 7 days.
- Panels show every value in a scrollable list.
- Session depth is counted once per session over the snapshot, so it stays
  stable when other filters change and can itself be filtered like any other
  dimension. Bounce rate is session-level (`depth = 1`); `pages per session` is
  computed but not shown in the top KPI strip. Visit duration is the average of
  `last event - first event` per visit.
- The KPI strip is ordered: visitors, visits, views, bounce rate, visit
  duration. KPI hint text was removed; labels are normal muted color.

## Labels

Browser, OS and country values are labelled by meaning:

- `crios` → Chrome (iOS)
- `ios` → Safari (iOS)
- `ios-webview` → iOS WebView
- `chromium-webview` → Android WebView
- `mac os` → macOS
- `chrome os` → ChromeOS
- `CN` → China

Device values are only capitalized (`mobile` → `Mobile`), and screen values are
formatted as `1920 × 1080`. Language tags use built-in names (`en-US` →
American English, `pt-BR` → Brazilian Portuguese); POSIX modifiers stay
visible (`en-US@posix` → American English (posix)). The raw token stays the
filter key; labels describe the stored signature, not the product behind it.

## Marks and flags

The browser, OS and referrer panels show small logos to identify the named
service. Sources and licenses are recorded in
[`web/src/assets/`](../web/src/assets/) and [THIRD-PARTY.md](../THIRD-PARTY.md).

Unknown values use a neutral “?” badge: our own letterform, deliberately not a
redrawn logo.
