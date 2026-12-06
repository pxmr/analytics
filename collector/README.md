# collector — raw in, projection out

Two stages, run in order. Neither writes to the edge, the apps, or the source
logs.

```
data/logs/<file>.log      whatever the edge wrote (local dev copy)
        │
        ▼  archive.py
data/raw/<file>.log.gz    tier 0: verbatim, gzipped, immutable
        │
        ▼  ingest.py
data/analytics.db         tier 1: projection, disposable
```

```sh
python3 collector/archive.py           # copy + gzip, never rewrites
python3 collector/ingest.py --fresh    # rebuild the projection
```

## Contract

- **archive.py must not transform anything.** No parsing, no filtering, no
  reordering, no merging, no line rewriting. `gzip` is the only change. An
  existing archive is never overwritten, and `mtime=0` makes the output
  deterministic.
- **ingest.py may be wrong and must be replaceable.** It reads tier 0, writes
  tier 1. Throwing away `analytics.db` and re-running it must always be safe.
- **Every row is traceable.** `(log_file, log_offset)` points at one raw line;
  offsets are on the *uncompressed* byte stream, so they survive archiving.
- **Re-running is idempotent.** Immutable archives already ingested are skipped;
  a live file resumes from its cursor.

## On the host

The checkout is code only; the data lives outside it:

```
/var/lib/analytics/raw/<service>/<date>.log.gz
/var/lib/analytics/analytics.db
```

So `archive.py` and `ingest.py` there take `--src /var/lib/analytics/raw` and
`--dst` / `--db` pointing at those paths, and the log volume is mounted
read-only.
