# collector — raw in, projection out

Two stages, run in order. Neither writes to the edge, the apps, or the source
logs. Go, stdlib + one SQLite driver, no cgo.

```
data/logs/<file>.log      whatever the edge wrote (local dev copy)
        │
        ▼  archive
data/raw/<file>.log.gz    tier 0: verbatim, gzipped, immutable
        │
        ▼  ingest
data/analytics.db         tier 1: projection, disposable
```

```sh
go run ./collector archive            # copy + gzip, never rewrites
go run ./collector ingest --fresh     # rebuild the projection
```

Build a single binary for the host:

```sh
go build -o bin/collector ./collector
```

## Contract

- **archive must not transform anything.** No parsing, no filtering, no
  reordering, no merging, no line rewriting. `gzip` is the only change. An
  existing archive is never overwritten, and a zero mtime keeps the output
  deterministic: same input, same bytes.
- **ingest may be wrong and must be replaceable.** It reads tier 0 and writes
  tier 1. Deleting `analytics.db` and re-running must always be safe.
- **Every row is traceable.** `(log_file, log_offset)` points at one raw line;
  offsets are on the *uncompressed* byte stream, so they survive archiving.
- **Re-running is idempotent.** Immutable archives already ingested are skipped;
  a live `.log` resumes from its cursor.

The classifier lives in `classify.go` and its verdict is stored on every row
(`client_type`, `client_reason`). Changing the rules means re-ingesting, never a
migration.

## On the host

The checkout is code only; the data lives outside it:

```
/var/lib/analytics/raw/<service>/<date>.log.gz
/var/lib/analytics/analytics.db
```

So the stages are called with `--src /var/lib/analytics/raw`, `--dst
/var/lib/analytics/raw`, `--db /var/lib/analytics/analytics.db`, and the Caddy
log volume is mounted read-only.
