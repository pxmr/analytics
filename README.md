# analytics

A second, opinionated view over [Umami](https://umami.is). One screen, one chart,
every number traceable to a row Umami wrote.

> **Nothing is implied. Everything is visible and reversible.**

![analytics dashboard](docs/hero.png)

## Documentation

- [Screen guide](docs/screen.md): chart, filters, panels, labels, and design rules.
- [Data mapping](docs/mapping.md): Caddy access log fields and collector projection.
- [Collector](collector/README.md): separate raw log archive and ingest pipeline.
- [Third-party notices](THIRD-PARTY.md): marks, assets, fonts, and dependencies.

## Quick start

Run the UI against a local Umami export:

```sh
python3 scripts/umami-import.py     # data/umami/views.csv -> view table
npm install
npm run dev                         # api :8787, web :5173
```

The API reads `data/analytics.db` (override with `DB=...`) and caches each
window for 15s. `scripts/umami-refresh.sh` exports live Umami Postgres into the
same SQLite `view` table on the edge host.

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
| `collector/` | Separate Go pipeline for Caddy access logs |
| `docs/` | Screen guide, mapping notes, and hero image |
| `data/` | Gitignored local database and raw exports |

## Deploy

The `Dockerfile` builds the web bundle and runs the Hono API plus static files
in one container. The API binds `127.0.0.1` by default; set `HOST=0.0.0.0` in a
container. `STATIC_DIR` defaults to `web/dist`.

## Contributing

Issues and pull requests are welcome. Before opening a PR:

```sh
npm run build
cd collector && go vet ./... && go test ./...
```

## License

MIT license. See [LICENSE](LICENSE). Third-party notices are in
[THIRD-PARTY.md](THIRD-PARTY.md).
