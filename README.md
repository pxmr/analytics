# analytics — a read-only analytics tool

One screen: a timeline and the breakdowns that explain it. No tracking script,
no cookies, no write path into the sites it reads.

The design law:

> **Nothing is implied. Everything is visible and reversible.**

Counts are exact, never sampled. A number always states which source produced
it, and the two sources are never summed.

## Sources

| source | what it is | who it sees | status |
| ------ | ---------- | ----------- | ------ |
| **audience** | an export of the real Umami rows (`view` table) | humans that run JavaScript | what the UI reads today |
| **requests** | Caddy's access logs (`event` table) | every request, bots included, all services | collected on the host; not on screen |

Audience is a **temporary adapter**: `scripts/umami-import.py` turns a CSV
export into the `view` table so the UI is designed against real users. The
long-term source is a first-party beacon (navprobe), which replaces the adapter,
not the screen.

The log pipeline still runs: `collector/` archives exactly what the edge wrote
and builds a disposable projection from it. It is the path to server scope
(every service, not one site) and to the bot traffic the beacon cannot see.

## The screen

- A **pageviews / sessions** timeline, or one line per kind for any dimension:
  `country`, `device`, `browser`, `os`, `language`, `referrer`, `page`,
  `screen`, `query string`.
- Every line is drawn on its own from zero — overlapping, never stacked.
  Categories past the top nine are folded into an explicit `other` line.
- The chart is the filter: zoom or brush a range and the panels and the KPI
  reset to it. Double-click to go back.
- The query line states exactly what is on screen, e.g.
  `pageviews · service: unrom · by country · humans with javascript · 7d · 6h`.
- KPIs: pageviews, sessions, pages per session, bounce (single-page sessions).
- Panels: device, browser, OS, country, referrer, session depth, and pages with
  their titles.
- Legend chips hide a line for reading; they are not filters.

## Layout

```
web/                   Vite + React + Tailwind + uPlot — the product
server/                Hono API over the local SQLite file
collector/             the log pipeline (archive + ingest + prune), Go
scripts/umami-import.py  temporary: Umami CSV -> view table
data/                  gitignored: local database, raw exports
```

## Run it

```sh
python3 scripts/umami-import.py     # CSV in data/umami/views.csv -> view table
npm install
npm run dev                         # api :8787, web :5173
```

The API reads `data/analytics.db` (override with `DB=...`), serves only the
audience endpoints, and caches each window for 15s.

## Status

Working local prototype on real unrom data. Not done yet: journeys (ordered
paths per session), entry/exit pages, dwell time, and the swap from the Umami
export to navprobe. Server scope arrives with the log projection, which is
collected but not on screen.
