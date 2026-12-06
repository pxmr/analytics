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

```
  Caddy ──► /var/log/caddy/<service>.log     JSON, one line per request
                 │  (read-only mount)
                 ▼
            ingest ──► analytics.db            SQLite, append-only events
                 │
                 ▼
             query API ──► one screen          timeline · country · platform · path
```

Ingest tails the rotated log files and inserts rows. It never writes to Caddy,
never touches an app, and never mutates a row after insert. Re-running ingest is
safe: `(log_file, log_offset)` is unique, so a line cannot be counted twice.

## The screen

- **Scope** is a service or the whole host: chips across the top with each
  service's volume for the window. `all` is the default.
- One **stacked column chart**, split by a dimension chosen in the query line:
  `client type`, `platform` or `status`. The default split is `client type` for
  the whole host and `platform` for a single service.
- Two measures: `count` (absolute, stacks to the window total) and `share %`
  (each bucket normalised to 100, so composition reads directly).
- Columns, not areas: a bucket is a discrete count, and a quiet hour should read
  as a short bar, not a slope. The interval is picked so a window stays around
  30 columns: 5m up to 3h, 1h up to 24h, 6h up to 7d, 1d beyond. Zooming
  re-picks it.
- Below the chart, for the same visible window and scope: the other dimensions,
  status and path. The panel for the dimension already drawn is omitted, not
  duplicated.
- The chart is the filter. Zoom or brush a range and every panel re-scopes to
  it. Every applied filter is a visible chip; removing it is one click.
- A readable line always states the query on screen, and the measure, scope and
  group are editable right there, e.g.
  `share % requests · scope: unrom · by platform · 7d · 6h`.
- Legend chips hide a band in the chart only (marked "chart only" while active);
  they are not a filter. Click a row → the individual requests behind that
  count is the next thing to build.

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
docs/schema.sql        SQLite schema
tools/ingest.py        throwaway local ingest: data/logs → data/analytics.db
server/                Hono API over the SQLite file (node:sqlite, no build step)
web/                   Vite + React + Tailwind + uPlot, the actual product
data/                  gitignored: log copy, analytics.db
```

## Run it

```sh
# one-time: copy the host's log volume into data/logs, then
python3 tools/ingest.py --fresh    # ~75s for 594k requests
npm install
npm run dev                        # api :8787, web :5173
```

`tools/ingest.py` is a throwaway: it exists to give the UI real data locally.
The API reads `data/analytics.db` (override with `DB=...`) and caches each
window for 15s.

## Status

Working local prototype: ingest, API and the one screen. Country is empty until
a GeoIP database exists. Not done yet: filtering chips, click-through from a
row to the requests behind it, per-service zoom, live tailing on the host.
