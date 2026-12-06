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

## GeoIP (optional)

`ingest --geoip <city.mmdb> --asn <asn.mmdb>` fills `country`, `asn` and
`as_org`. Without the files both stay `NULL`; nothing is guessed.

Any MMDB works. The free, no-account option is **DB-IP Lite** (CC BY 4.0):

```sh
curl -sSL https://download.db-ip.com/free/dbip-city-lite-$(date +%Y-%m).mmdb.gz | gunzip > city.mmdb
curl -sSL https://download.db-ip.com/free/dbip-asn-lite-$(date +%Y-%m).mmdb.gz  | gunzip > asn.mmdb
```

MaxMind GeoLite2 works the same way if you have a licence key. The data
refreshes monthly: replace the files and re-ingest with `--fresh` to backfill.
Attribution for DB-IP Lite is required: "IP geolocation by DB-IP
(https://db-ip.com), CC BY 4.0".

## Container

The deployment unit is an image, because the Caddy log volume is root-owned
mode 600 and no host user can read it. GoAccess already works the same way.

```sh
docker build -t analytics-collector ./collector

docker run --rm -v edge_access-logs:/logs:ro -v /var/lib/analytics:/data \
  analytics-collector archive --src /logs --dst /data/raw

docker run --rm -v edge_access-logs:/logs:ro -v /var/lib/analytics:/data \
  analytics-collector ingest --src /data/raw --live /logs \
  --db /data/analytics.db --key /data/visitor.key
```

The image is `scratch` + one static binary (~11 MB). It runs as root **inside**
the container on purpose — that is the only way to read the volume — so the
sandbox does the work instead: read-only root filesystem, `network_mode: none`,
`cap_drop: ALL`, `no-new-privileges`, and only the two mounts it needs.

Published by `.github/workflows/container.yml` as
`ghcr.io/<owner>/analytics-collector`.

## On the host

Live in `/var/lib/analytics`, mounted at `/data`:

```
/var/lib/analytics/raw/<file>.log.gz
/var/lib/analytics/analytics.db
/var/lib/analytics/visitor.key
```

The Caddy volume mounts at `/logs` read-only. The deployment layer (systemd
timer, compose service) belongs in the `edge` repository, not here.
