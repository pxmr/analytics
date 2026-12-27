# The screen

> **Nothing is implied. Everything is visible and reversible.**

Counts are exact, never sampled. Every category is its own line, nothing is
folded into an "other" bucket, and every exclusion is a visible chip.

## Source

`scripts/umami-import.py` copies an export of Umami's rows into a local `view`
table. Umami remains the system of record; this repository only reads it. The
import is a snapshot for iterating on the view, not a second tracker.

## Chart

- One chart, with two separate controls: a **measure** control (`sessions`,
  `visits`, `views`) and **grouping** tabs for actual dimensions (`service`,
  `country`, `device`, `browser`, `os`, `language`, `referrer`,
  `referrer path`, `page`, `page title`, `screen`, `signature`,
  `query string`, `city`, `region`). The chart opens grouped by `service` with
  `sessions` (`visitors`) selected. Changing grouping defaults the measure to
  the matching panel grain — visitor dimensions count sessions, referrer
  dimensions count visits, page dimensions count views — and the measure can
  be overridden explicitly; the active grain is shown in the chart header.
- The `measures` control switches to the ungrouped view: one line per measure,
  with sessions visible by default and visits/views as toggleable legend
  options.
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
  language, signature check: fixed per session) and **visits** (visit flow and
  pages: action-driven). Every card has a single flat header (`CardHeader`),
  and there is no collapsed vs show-all state: all values are rendered in one
  scrollable state, with no UI transitions or animations.
- The visit flow starts at the entry source and shows every page node for
  every page step in a scrollable flow area. Links are weighted by visits;
  clicking a source filters by entry referrer and clicking a page filters by
  page. Both nodes and links are virtualized on both axes, so the full flow
  stays bounded even for long visits.
- Referrer attribution is visit-level: the landing action's referrer is copied
  to every action in the visit as `entry_referrer`, so selecting a referrer
  includes the whole visit. The sessions `latest referrer` is the latest
  visit's entry source.
- Panels: device, browser, OS, country, screen, language, signature, and pages
  with their titles. Pages group by full `path?query` and filter by that combined value;
  the raw `path` filter (used by chart/flow page clicks) still selects path
  alone.
- The **sessions** card is the first visitor panel and spans the full row. It
  is a 13px aligned table with columns in this order: signature verdict, visits
  (`N visits`), views (`N views`; only pageviews are imported), location,
  browser, OS, device, latest referrer, and last seen (relative time with full
  timestamp tooltip). Clicking a property selects it as a filter like the
  visitor panels. The full filtered sessions list loads into one virtualized
  single-scroll list, with no pagination. Last seen uses
  `just now`, `N minutes ago`, `about N hours ago`, `N days ago`, then
  `14 December` (or `14 December 2025` outside the current year). The full
  tooltip timestamp uses the long month and timezone, e.g.
  `14 December 2026, 22:37:15 CET`.
- Panels show every value in a scrollable list.
- Session depth is counted once per session over the snapshot, so it stays
  stable when other filters change and can itself be filtered like any other
  dimension. `depth` is a session snapshot attribute, not the bounce numerator.
  `pages per session` is computed but not shown in the top KPI strip.
- Bounce rate is visit-level over the current window and filters: one-page
  visits divided by visits (`visits` with exactly one matching row / all
  matching visits). Visit duration is the average of `last - first` per visit
  over the same visits, with one-page visits counted as 0.
- The KPI strip is ordered: visitors, visits, views, bounce rate, visit
  duration. Bounce rate and visit duration show their definition and counts in
  the native tooltip; labels are normal muted color.

## Signature validation

Each session shows a verdict icon for its session-level signature
(`device`, `os`, `browser`, `screen`):

- **✓ coherent** — no validation rule fired. This does not mean "human" or
  that a device model is known; only that nothing contradicts the recorded
  fields.
- **? something's off** — at least one named rule fired, or a required field
  is missing.

The icon never filters or hides rows. Its tooltip shows the exact signature,
any matching Apple device candidates (for example `iPhone Air` for `420 × 912`
on iOS), every fired rule with its values, and the catalog date. The rules are
deterministic and verbose on purpose:

| Rule | Meaning |
| --- | --- |
| `field_missing` | `device`, `browser`, `os` or `screen` is absent/unknown |
| `screen_invalid` | `screen` is not a positive `WxH` pair |
| `os_device_mismatch` | mobile OS on desktop/laptop, or desktop OS on mobile/tablet |
| `ios_unlisted_screen` | iOS screen not in the dated Apple logical-resolution catalog (native or Display Zoom) |
| `browser_os_mismatch` | iOS-only browser, Safari, or Android-only browser on another OS |
| `mobile_large_screen` | mobile device reporting a screen with both sides ≥ 900 CSS px |
| `desktop_square_screen` | desktop/laptop reports a 1:1 screen (`width === height`) |
| `desktop_phone_screen` | desktop/laptop screen shorter than 600 CSS px, or under 900 px on the short side with a phone-tall aspect ratio (> 2:1) |

Candidate device models are information, not validation: shared resolutions
list every known match in one chip-list string, and an unlisted iOS screen (for
example `iOS 1920 × 1080`) is flagged without claiming the session is a bot.

The **signature check** visitor panel and `signature` chart dimension expose the two verdicts
(`coherent` and `something's off`) as a normal filterable dimension. Clicking a
row adds the usual visible chip (`signature = something's off`) and applies the
filter to the whole query. On load, `signature = coherent` is selected as a
normal visible, removable chip; removing it shows every session.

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

## Performance

- Long lists (sessions, visitor panels, pages) use the reusable `VirtualList`
  with fixed row heights. Only rows near the viewport are mounted; DOM size is
  O(viewport / rowHeight), not O(rows). Row components are memoized so scrolling
  does not re-render rows that stay visible.
- The visit flow keeps each column sorted vertically, binary-searches the
  visible range on scroll, batches links by stroke width, and memoizes node
  components. Its canvas area still shows every node; nothing is truncated.
- The server materializes the `signature` verdict on `view` at startup from the
  single `validateSignature` source, so SQL filters/groups read a plain column
  instead of calling JavaScript per row. Prepared statements are cached, and
  overview combines panel total/size and visit bounce/duration scans.
- These mechanisms are intentionally generic (virtual rows, memoized row
  components, materialized derived columns) so changing row visuals or adding
  new panels requires adapting a row component, not rethinking the layout.
