# Log line → event

One Caddy access line is one event row. Nothing is aggregated at ingest.

## Source

```
/var/log/caddy/<service>.log            inside the Caddy container
/var/lib/docker/volumes/edge_access-logs/_data/<service>.log   on the host
data/raw/<service>.log.gz               archived verbatim; ingest reads this
```

One file per service, rotated daily and capped by size
(`roll_keep_for 720h`, `roll_size 100MiB`). The service name is the file stem:
`unrom.log` → `unrom`. The rotated names are
`<service>-<ISO timestamp>-time.log`.

Coverage is every site that imports the logging snippet. Currently `unrom`,
`nohonu`, `namecada`, `opencode`, `veodee`, `hardvoxel`, `platformer`.

## A raw line

```json
{"level":"info","ts":1796505800.7084734,"logger":"http.log.access.log5",
 "msg":"handled request",
 "request":{"remote_ip":"203.0.113.35","client_ip":"203.0.113.35",
   "proto":"HTTP/2.0","method":"GET","host":"unrom.com",
   "uri":"/devices/itel/itel-P662L",
   "headers":{"User-Agent":["Mozilla/5.0 ... (compatible; meta-webindexer/1.1)"]},
   "tls":{"resumed":false,"version":772}},
 "duration":0.0021,"size":18342,"status":200}
```

## Direct fields

| log path                          | column        | rule                                            |
| --------------------------------- | ------------- | ----------------------------------------------- |
| `ts`                              | `ts_ms`       | `round(ts * 1000)`; UTC, sub-second kept        |
| — (file name)                     | `service`     | file stem, no extension                         |
| `request.host`                    | `host`        | as received; `www.` aliases stay distinct       |
| `request.method`                  | `method`      | upper-case as logged                            |
| `request.uri`                     | `path`        | split on `?`, keep the path only                |
| `status`                          | `status`      | integer                                         |
| `duration`                        | `duration_ms` | seconds × 1000                                  |
| `size`                            | `bytes`       | response body size; may be absent on `304`      |
| `request.client_ip`               | `client_ip`   | fall back to `remote_ip` if absent              |
| `request.headers.User-Agent[0]`   | `user_agent`  | empty string when absent, never null            |
| `request.headers.Referer[0]`      | `referer`     | strip query                                     |
| `request.proto`                   | `proto`       | e.g. `HTTP/2.0`                                 |
| `request.tls.version`             | `tls_version` | numeric, mapped to `TLS1.2` / `TLS1.3`          |

`client_ip` is the address Caddy resolved after its `trusted_proxies`; with no
proxy in front it equals `remote_ip`. This host terminates TLS itself and DNS
points straight at it, so both are the visitor's real address. Verify this again
if a CDN is ever put in front — otherwise every country becomes the CDN's.

## Derived fields

| column          | from                        | rule                                                         |
| --------------- | --------------------------- | ------------------------------------------------------------ |
| `country`       | `client_ip`                 | MMDB lookup (GeoLite2 or DB-IP) → ISO-3166 alpha-2; null without a database |
| `asn`, `as_org` | `client_ip`                 | MMDB ASN lookup; null without a database                     |
| `platform`      | `user_agent`                | `windows` / `macos` / `linux` / `android` / `ios` / `other`  |
| `browser`       | `user_agent`                | coarse family; left null until the parser is chosen          |
| `client_type`   | `user_agent`, `client_ip`   | `human` / `bot` / `unknown`, from the versioned rule list    |
| `client_reason` | the matching rule           | short tag, e.g. `ua:googlebot`, `ua:headless`, `no-ua`       |
| `visitor`       | `client_ip` + `user_agent`  | `HMAC-SHA256(key, day ∥ ip ∥ ua)`, first 16 hex; key outside the DB |

`client_type` is a view-time derivation stored on the row so the request can be
audited later. A rule change is a filter change, not a migration: the raw log
line is still there to re-derive from.

## Provenance

Every row keeps `log_file` (for humans), `log_ino` (the source file's inode)
and `log_offset` (byte offset of the line start). The unique index is
`(service, log_ino, log_offset)`, so identity survives rotation: when Caddy
renames the live file into `<name>-…-time.log`, the inode does not change and
the same line keeps the same address. A re-run inserts nothing, and any number
on screen can be traced to one line.

Archives carry the source inode in the gzip comment, because the compressed
copy has its own inode.

## Not derivable

These are absent at the source and will not be invented:

- **Query strings.** Dropped by the logging snippet on purpose so tokens never
  reach disk. UTM/referrer params are therefore unavailable here; Umami has them.
- **Anything client-side.** Screen size, language, scroll depth, JS errors.
  That needs a pixel, and this tool does not add one.
- **Session boundaries.** A `visitor` hash gives daily uniques; it does not
  reconstruct a session. If sessions are needed, define the gap threshold
  explicitly and say so on screen.

## Traps

- **A browser User-Agent is not a human.** The sample line above is Meta's
  webindexer wearing a Chrome UA. Rules must match on the crawler token, not on
  whether `Mozilla/5.0` appears.
- **`www.` is a separate host.** Group by `service` for the product view, use
  `host` when you need to see alias traffic or a misconfigured redirect.
- **`304` and `HEAD` have no body size.** `bytes` is null there; do not read it
  as zero traffic.
- **Assets dominate the count.** A single page is 10–30 lines (JS, CSS, fonts,
  `_next` chunks). "Requests" and "page views" are different measures and the UI
  must name which one it is showing.
- **Time zone.** Stored and bucketed in UTC. Render in Europe/Paris at the edge
  of the UI, and bucket by local day or the daily totals shift by an hour twice a
  year around DST.

## Backfill

On first run, ingest every existing rotated file, oldest first, then switch to
tailing the live file. The 30-day retention bounds how much history can be
recovered from the logs; anything older is gone unless a database already exists.
