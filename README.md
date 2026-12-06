# analytics — server analytics from the access logs

A read-only view over every request that reaches this host. One screen: a
timeline split per service, and the same window broken down by country,
platform and path. No tracking script, no cookies, no write path into the apps.
The only source is the JSON access log Caddy already writes.

The design law:

> **Nothing is implied. Everything is visible and reversible.**

Concretely: bots are labelled, not hidden. Every derived value (country,
platform, client type) carries the reason that produced it. Every narrowing is a
chip that can be clicked off. Counts are exact, never sampled or approximated.
Every row can be traced back to the exact line in the log file it came from.

## Why not Umami

Umami stays as-is for audience numbers on `unrom.com`. It answers a different
question.

|                     | Umami                     | this tool                          |
| ------------------- | ------------------------- | ---------------------------------- |
| source              | JS pixel                  | Caddy access log                   |
| who it sees         | humans that run JS        | every request, including bots      |
| coverage            | one site (`unrom`)        | every logged service               |
| blocked by          | ad blockers, no-JS clients| nothing                            |
| query strings       | yes (in the payload)      | no — dropped at the source         |
| write path to sites | tracker script            | none                               |

The two numbers are never summed. The log is the complete request stream; the
pixel is a sample of humans. On 2026-12-05 unrom served 13,173 requests and
Umami recorded 131 events — that gap is the point.

## Shape

Three layers, and only one of them is truth:

```
  Caddy ──► /var/log/caddy/<service>.log        JSON, one line per request
                 │
                 ▼
          data/raw/<file>.log.gz                 tier 0: verbatim, gzipped,
                 │                               immutable, never rewritten
                 ▼
            ingest ──► analytics.db              tier 1: projection, disposable
                 │
                 ▼
             query API ──► one screen            tier 2: a view, never raw
```

**Tier 0 is the reference.** `collector archive` copies each rotated log file
through gzip without parsing, filtering, reordering or merging, then leaves the
original alone. The live file is never archived — it is still growing, so ingest
reads it directly. At this host's volume that is ~50 MB for 25 days,
~750 MB/year.

**Tier 1 is a projection of tier 0** and may be thrown away at any time. Every
row keeps `(log_file, log_offset)`, so a number on screen can be traced to one
raw line, and changing a parser rule means re-running ingest — not losing
history.

**Tier 2 never reads raw.** It only queries the projection.

Ingest never writes to Caddy, never touches an app, and never mutates a row
after insert. Re-running it is safe: `(log_file, log_offset)` is unique, so a
line cannot be counted twice, and an already-ingested archive is skipped.

## The screen

- **Scope** is a service or the whole host: chips across the top with each
  service's volume for the window. `all` is the default.
- One overlaid line chart, split by a dimension chosen in the query line:
  `client type`, `platform` or `status`. Each series is drawn from zero on its
  own — overlapping, not stacked — so a line's height is that category's real
  value. The default split is `client type` for the whole host and `platform`
  for a single service.
- Two measures: `count` (absolute) and `share %` (each value as a percentage of
  that bucket's total).
- Below the chart, for the same visible window and scope: the other dimensions,
  status and path. The panel for the dimension already drawn is omitted, not
  duplicated.
- The chart is the filter. Zoom or brush a range and every panel re-scopes to
  it. Clicking any row in any panel adds an explicit condition to the query
  (`platform=android`, `client=bot`, `path=/devices`, …), shown as a removable
  chip; rows compose (AND across dimensions, OR within one). `clear` removes all.
- Below the panels, a **requests** table shows the latest 50 individual lines
  that match the current window, scope and filters: time, status, client and its
  reason, platform, path, IP, duration. That is the drill-down; there is no
  separate hidden query.
- A readable line always states the query on screen, and the measure, scope,
  group and filters are editable right there, e.g.
  `share % requests · scope: unrom · by platform · platform=android · 7d · 6h`.
- Legend chips hide a band in the chart only (marked "chart only" while active);
  they are not a filter.

## Scale (measured 2026-12-06)

|                     | value                         |
| ------------------- | ----------------------------- |
| unrom requests/day  | 12,000–22,000                 |
| all services/day    | ~25,000                       |
| unique IPs/day      | ~2,200 (unrom)                |
| bot / no-UA share   | 64% of unrom lines            |
| events/year         | ~9M                           |
| existing log volume | 753 MB, 30-day retention      |

At this size SQLite counts exactly over any realistic window. No ClickHouse, no
Postgres, no sampling, no approximation. Rollups are a later optimisation, and
only if a query is measured slow — the raw events remain the source of truth so
any derived table can be rebuilt.

## Decisions

| #   | decision                                                        | why                                                              |
| --- | --------------------------------------------------------------- | ---------------------------------------------------------------- |
| D1  | source is Caddy's access log, not Umami                          | complete, all services, no JS/adblock gap                        |
| D2  | every row stores `log_file` + `log_offset`                       | provenance: any number can be traced to one line                 |
| D3  | classification happens at read time, never at ingest             | retune the rules and history re-derives correctly                |
| D4  | `client_type` + `client_reason` are stored per event             | "explicit" is auditable, not a claim                             |
| D5  | bots visible by default, "humans only" is a chip                 | a hidden filter is a lie you cannot see                          |
| D6  | counts are exact; no sampling, no `~`                            | the data is small enough; approximation buys nothing             |
| D7  | query strings are not available                                  | Caddy drops them on purpose so tokens never hit disk             |
| D8  | no tracking pixel, no cookies, no write path                     | read-only by construction                                        |

## Open questions

- **GeoIP database.** None installed on the host. Country/ASN needs a MaxMind
  GeoLite2 download (free licence key) or an equivalent. Until then those
  panels are empty rather than guessed.
- **IP retention.** Raw IPs are stored so country can be re-derived and so the
  per-request view is honest. That is personal data; decide the drop-after
  window (30 days is the natural default, matching the logs).
- **Classifier ruleset.** Where the rule list lives and how its versions are
  recorded, so a stored `client_reason` still means something a year later.
- **Does it replace GoAccess?** Today `logs.unrom.com` is the GoAccess report.
  The plan is to take that name once this covers the same ground; until then
  they can read the same files without conflict.

## Layout

```
README.md              this file
docs/mapping.md        Caddy log line → event columns, what is and isn't derivable
collector/             Go: `archive` (verbatim copy) and `ingest` (projection)
collector/schema.sql   the projection's schema, embedded in the binary
server/                Hono API over the SQLite file (node:sqlite, no build step)
web/                   Vite + React + Tailwind + uPlot, the actual product
data/                  gitignored: logs, raw archive, analytics.db
```

## Run it

```sh
# one-time: copy the host's log volume into data/logs, then
go run ./collector archive            # data/logs → data/raw, ~50 MB, verbatim
go run ./collector ingest --fresh     # data/raw → analytics.db, ~60s for 594k requests
npm install
npm run dev                          # api :8787, web :5173
```

The `collector` stages are not the product: they exist to turn real logs into
something the UI can query. The API reads
`data/analytics.db` (override with `DB=...`) and caches each window for 15s.

## Status

Working local prototype: ingest, API and the one screen. Country is empty until
a GeoIP database exists. Not done yet: filtering chips, click-through from a
row to the requests behind it, per-service zoom, live tailing on the host.
