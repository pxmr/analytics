# analytics

A second, opinionated view over [Umami](https://umami.is). One screen, one chart,
every number traceable to a row Umami wrote.

> **Nothing is implied. Everything is visible and reversible.**

![analytics dashboard](docs/hero.png)

## Documentation

- [Screen guide](docs/screen.md): chart, filters, panels, labels, and design rules.
- [Third-party notices](THIRD-PARTY.md): marks, assets, fonts, and dependencies.

## How it works

Umami Postgres is the system of record. `scripts/umami-refresh.sh` exports
`website_event` joined to `session` and `website`, and
`scripts/umami-import.py` writes the local SQLite `view` projection. The Hono
API reads only that snapshot; the React dashboard is stateless.

Conceptually there are three grains (see [Screen guide](docs/screen.md)):

- **Visitor/session**: fixed context for a session (`device`, `browser`, `os`,
  `screen`, `language`, `country`, `region`, `city`).
- **Visit**: `visit_id` groups ordered actions. The landing action’s referrer is
  copied to every action as `entry_referrer`, so a referrer filter covers the
  whole visit; `latest_source` is the latest visit’s entry referrer.
- **Action/pageview**: one `view` row per pageview (`ts_ms`, `service`, `path`,
  `query`, `title`, `referrer_*`). `path` and `query` are kept separate; Pages
  and Top journeys group by full `path?query`, while the raw `path` filter
  still selects the path alone.

The old Caddy log collector was retired; nothing reads `event` logs or writes
`/var/lib/analytics/analytics.db`. Only the Umami-derived `view` database is in
use.

## Quick start

Run the UI against a local Umami export:

```sh
python3 scripts/umami-import.py     # data/umami/views.csv -> view table
npm install
npm run dev                         # api :8787, web :5173
```

The API reads `data/analytics.db` (override with `DB=...`) and caches each
window for 15s. To refresh the local snapshot from the edge host, copy
`/var/lib/analytics/view/analytics.db` over `data/analytics.db` (removing stale
`-wal`/`-shm` files) and restart the API process so it reopens the new file.

For a fixed local hostname through
[oneport](https://github.com/pxmr/oneport):

```sh
npm run dev:host                    # web pinned to 127.0.0.1:5240
```

Set `"analytics.localhost": 5240` in `proxy.json` and open
<http://analytics.localhost:9023>.

## Repository

| Path | What it is |
| --- | --- |
| `web/` | Vite + React + Tailwind + uPlot dashboard |
| `server/` | Hono API over the local SQLite `view` |
| `scripts/` | Umami CSV and Postgres imports |
| `docs/` | Screen guide and hero image |
| `data/` | Gitignored local database and raw exports |

## Deploy

The `Dockerfile` builds the web bundle and runs the Hono API plus static files
in one container. The API binds `127.0.0.1` by default; set `HOST=0.0.0.0` in a
container. `STATIC_DIR` defaults to `web/dist`.

## Contributing

Issues and pull requests are welcome. Before opening a PR:

```sh
npm run build
```

## License

MIT license. See [LICENSE](LICENSE). Third-party notices are in
[THIRD-PARTY.md](THIRD-PARTY.md).
