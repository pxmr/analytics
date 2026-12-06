# collector — raw in, projection out

Two stages, run in order. Neither writes to the edge, the apps, or the source
logs. Go, stdlib + one SQLite driver, no cgo.

```
data/logs/<service>.log          the file Caddy is still appending to
data/logs/<service>-…-time.log   rotated, immutable
        │
        ▼  archive
data/raw/<file>.log.gz           tier 0: verbatim, gzipped, immutable
        │
        ▼  ingest            (reads the archive and the live files)
data/analytics.db                tier 1: projection, disposable
```

```sh
go run ./collector archive            # rotated files → data/raw, verbatim
go run ./collector ingest --fresh     # archive + live files → analytics.db
go run ./collector ingest             # later runs: idempotent top-up
go run ./collector prune --dry-run    # what raw would be dropped
go run ./collector prune              # drop raw older than 90 days
```

Build a single binary for the host:

```sh
go build -o bin/collector ./collector
```

## Contract

- **archive must not transform anything.** `gzip` is the only change. An
  existing archive is never overwritten, and a zero mtime keeps it
  deterministic: same input, same bytes.
- **The live file is never archived.** It is still growing; freezing it would
  lose everything after the snapshot. `ingest` reads it directly and keeps a
  cursor.
- **Ingest may be wrong and must be replaceable.** Delete `analytics.db`,
  re-run, done. The visitor key lives outside the DB so a rebuild reproduces the
  same identifiers.
- **Re-running is idempotent, and rotation cannot double-count.** Identity is
  `(service, inode, byte offset)`, not the file name. When Caddy renames the
  live file into `<name>-…-time.log`, the inode is unchanged, so the archive of
  that file resumes the same cursor and the same address space.
- **One writer at a time.** A `.lock` file next to the database is taken with
  `flock`; a second run exits immediately.
- **Retention never deletes un-ingested raw.** `prune` only removes an archive
  that has an ingest cursor, so the one unrecoverable mistake — losing a file
  that was never projected — cannot happen. Derived rows are kept forever.
- **Truncation is handled.** If a file shrinks below its cursor (copytruncate,
  `> file`), its rows for that inode are dropped and it is re-ingested from
  zero instead of stalling forever.

## Identity and the visitor hash

- Every row stores `log_file` (for humans), `log_ino` (identity) and
  `log_offset`. The unique index is `(service, log_ino, log_offset)`.
- The archive records the source inode in the gzip comment, because the
  compressed copy has a different inode of its own.
- `visitor = HMAC-SHA256(key, day ∥ ip ∥ ua)[:16]`, day in UTC. The key is
  `data/visitor.key` (32 bytes, mode 600, created on first run). It is
  **not** in the database: losing it is the only way to lose the ability to
  extend a day consistently; a rebuild with the same key is deterministic.
- `binary` and `os` are set aside: offsets always refer to the uncompressed
  byte stream, so they mean the same thing in the live file and its archive.

## Rebuilds

The projection has a schema version (`meta.schema_version`). A build that finds
an older one refuses to write and tells you to re-run with `--fresh`. The
projection is disposable; migrations are not a feature yet.

## On the host

The checkout is code only; the data lives outside it:

```
/var/lib/analytics/raw/<file>.log.gz
/var/lib/analytics/analytics.db
/var/lib/analytics/visitor.key
```

So the stages are called with `--src /var/lib/analytics/raw`, `--dst
/var/lib/analytics/raw`, `--db /var/lib/analytics/analytics.db`, `--live
<the mounted log directory>`, and the Caddy log volume is mounted read-only.
