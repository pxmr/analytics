# analytics — a second view of Umami

Umami stays the analytics product. This is a second, opinionated view over the
same data for `unrom`: one screen, one chart, every number traceable to a row
Umami wrote.

The design law:

> **Nothing is implied. Everything is visible and reversible.**

Counts are exact, never sampled. Every category is its own line, nothing is
folded into an "other" bucket, and every exclusion is a visible chip.

## Source

`scripts/umami-import.py` copies an export of Umami's rows into a local `view`
table. Umami remains the system of record; this repository only reads it. The
import is a snapshot for iterating on the view, not a second tracker.

The Caddy log collector in `collector/` is a separate track: it archives the
raw request stream and builds its own projection, and this screen does not read
it.

## The screen

- One chart: `views / sessions / visits`, or one line per kind for any
  dimension — `service`, `country`, `device`, `browser`, `os`, `language`,
  `referrer`, `referrer path`, `page`, `page title`, `screen`, `query string`,
  `city`, `region`.
- Every line is drawn from zero, overlapping, never stacked. All categories are
  shown; nothing is capped or hidden.
- Colours are semantic where a kind has one (Android green, Windows blue,
  Firefox orange, …); the rest come from a palette and generated hues.
- Hover a bucket for its date, total, and the eight largest lines behind it.
- Zoom or brush to change the window; the KPIs and panels follow. Double-click
  to reset.
- The header scopes the whole screen to one service (`all` by default); the
  KPIs, chart, panels, and filters all follow the selection.
- Clicking a category chip **selects that value for the whole query** — KPIs,
  panels, and every other dimension — and keeps the selection when you switch
  tabs, until you click it again. Each selected dimension shows `=` or `≠` in
  the filter row; `≠` excludes its values instead. Excluded dimensions always
  subtract, while positive dimensions combine with the `and` / `or` control.
  Excluded values disappear from the chart, legend and panels; the filter row
  keeps them visible and reversible. A panel shows the filtered data; the panel
  of the filtered dimension keeps all its values so the selection can be
  widened. In the ungrouped view the chips are measures, not filters, and are
  not clickable.
- KPIs: pageviews, sessions, visits, pages per session, bounce.
- Panels: device, browser, OS, country, referrer, session depth (pageviews per
  session), and pages with their titles.
- Panels show their top values; **show all** expands a panel into a scrollable
  list of every value. Pages also has a path/title filter.
- Session depth is counted once per session over the snapshot, so it stays
  stable when other filters change and can itself be filtered like any other
  dimension.
- Browser, OS and country values are labelled by meaning: `crios` reads as
  Chrome (iOS), `ios` as Safari (iOS), `ios-webview` as iOS WebView,
  `chromium-webview` as Android WebView, `mac os` as macOS, `chrome os` as
  ChromeOS, and country codes as names (`CN` as China). Device values are only
  capitalized (`mobile` → `Mobile`), and screen values are formatted as
  `1920 × 1080`. The raw token stays the filter key; labels describe the stored
  signature, not the product behind it.

## Third-party marks

The browser, OS and referrer panels show small logos to identify the named
service. Browser marks come from
[browser-logos](https://github.com/alrra/browser-logos) (MIT; see
`web/src/assets/browser/LICENSE`); OS marks come from
[SVG Logos](https://github.com/gilbarbara/logos) (CC0; see
`web/src/assets/os/LICENSE`). Three OS marks come from Wikimedia Commons: the
Windows 7 flag (`web/src/assets/os/windows7.SOURCE.md`), the Windows 8 flag
(`web/src/assets/os/windows8.SOURCE.md`), and the macOS Finder
face (`web/src/assets/os/macos.SOURCE.md`), all public domain and trademarks
of their owners. Referrer marks come from
[theSVG](https://github.com/glincker/thesvg) (MIT; see
`web/src/assets/referrer/LICENSE`), except the AyuGram and exteraGram app icons
from their official repositories, the F-Droid logo and OceanHero mark cropped
from their official sites, the Doubao avatar from its official site, the Yahoo
tile, GitHub mark and Mastodon mark (Simple Icons, CC0), and the Scribli, Murena
Find and Startpage favicons
(see `web/src/assets/referrer/SOURCE.md`).
The marks themselves are trademarks of their respective owners and are used
only for identification, with no endorsement implied.

Device glyphs (phone, laptop, monitor, tablet) come from
[Lucide](https://lucide.dev) (ISC). Country flags come from
[country-flag-icons](https://github.com/catamphetamine/country-flag-icons) (MIT);
national flags are public-domain symbols, not trademarks.

Unknown values use a neutral “?” badge: our own letterform, deliberately not a
redrawn logo.

## Layout

```
web/                     Vite + React + Tailwind + uPlot — the product
server/                  Hono API over the local SQLite file
scripts/umami-import.py  Umami CSV export -> view table
collector/               separate: the Caddy log pipeline (Go)
data/                    gitignored: local database, raw exports
```

## Run it

```sh
python3 scripts/umami-import.py     # data/umami/views.csv -> view table
npm install
npm run dev                         # api :8787, web :5173
npm run dev:host                    # web pinned to 127.0.0.1:5240 for oneport
```

With [oneport](https://github.com/pxmr/oneport) running and
`"analytics.localhost": 5240` in its `proxy.json`, the fixed hostname is
<http://analytics.localhost:9023>.

The API reads `data/analytics.db` (override with `DB=...`) and caches each
window for 15s.

## Deploy

The `Dockerfile` builds the web bundle and runs the Hono API plus static files
in one container. The API binds `127.0.0.1` by default; set `HOST=0.0.0.0` in a
container. `STATIC_DIR` defaults to `web/dist`.

`scripts/umami-refresh.sh` exports the live Umami Postgres into a temp SQLite
`view` DB, atomically replaces the old one, and restarts the container. It runs
from the edge host on a timer; see `edge/stacks/analytics`. The collector's
`event` DB is a separate source and is not read by this screen.

## Status

Prototype view, running locally on real data (5,725 pageviews, 1,938 sessions,
2,602 visits). Next candidates: journeys (ordered paths per `visit_id`), entry
and exit pages, dwell time.

## License

MIT — see `LICENSE`. Third-party marks, assets, and dependencies are listed in
`THIRD-PARTY.md`.
