-- analytics — SQLite schema (draft)
--
-- Rules this schema is built to keep:
--   1. One row per request. Nothing is aggregated at write time.
--   2. Raw events are the source of truth; any derived table can be rebuilt.
--   3. Every row is traceable to one line in one log file.
--   4. Classification is stored, with its reason, so it can be audited.
--   5. Ingest is idempotent. Re-running it never double-counts.
--
-- Deliberately absent: rollup tables. At ~9M rows/year SQLite counts exactly
-- fast enough. Add them only after a query is measured slow, and keep `event`
-- as the thing they are derived from.

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;

-- ---------------------------------------------------------------------------
-- Every HTTP request Caddy logged.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS event (
  id            INTEGER PRIMARY KEY,

  -- time
  ts_ms         INTEGER NOT NULL,          -- unix epoch, milliseconds, UTC

  -- request
  service       TEXT    NOT NULL,          -- log file stem: 'unrom'
  host          TEXT    NOT NULL,          -- request.host, aliases included
  method        TEXT    NOT NULL,
  path          TEXT    NOT NULL,          -- request.uri without the query
  status        INTEGER NOT NULL,
  duration_ms   REAL    NOT NULL,
  bytes         INTEGER,                   -- null on 304/HEAD
  proto         TEXT,
  tls_version   TEXT,

  -- client
  client_ip     TEXT    NOT NULL,          -- raw; retention decision pending
  user_agent    TEXT    NOT NULL,          -- '' when absent, never null
  referer       TEXT,
  country       TEXT,                      -- ISO-3166 alpha-2, null if no GeoIP
  asn           INTEGER,
  as_org        TEXT,
  platform      TEXT,                      -- windows|macos|linux|android|ios|other
  browser       TEXT,
  client_type   TEXT    NOT NULL
                        CHECK (client_type IN ('human', 'bot', 'unknown')),
  client_reason TEXT    NOT NULL,          -- e.g. 'ua:googlebot', 'no-ua'
  visitor       TEXT,                      -- sha256(day_salt||ip||ua), 16 hex

  -- provenance: which line produced this row
  log_file      TEXT    NOT NULL,          -- basename, e.g. 'unrom.log'
  log_offset    INTEGER NOT NULL           -- byte offset of the line start
);

-- Idempotency: ingest can be re-run and cannot insert the same line twice.
CREATE UNIQUE INDEX IF NOT EXISTS event_provenance
  ON event (log_file, log_offset);

CREATE INDEX IF NOT EXISTS event_ts           ON event (ts_ms);
CREATE INDEX IF NOT EXISTS event_service_ts   ON event (service, ts_ms);
CREATE INDEX IF NOT EXISTS event_service_path ON event (service, path, ts_ms);
CREATE INDEX IF NOT EXISTS event_status_ts    ON event (status, ts_ms);
CREATE INDEX IF NOT EXISTS event_client_ts    ON event (client_type, ts_ms);
CREATE INDEX IF NOT EXISTS event_country_ts   ON event (country, ts_ms);
CREATE INDEX IF NOT EXISTS event_visitor      ON event (visitor);

-- ---------------------------------------------------------------------------
-- Services. Seeded from the log files present, not hard-coded, so a new site
-- appears without a code change.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS service (
  name          TEXT PRIMARY KEY,          -- 'unrom'
  host          TEXT,                      -- canonical public host, if known
  first_seen_ms INTEGER,
  last_seen_ms  INTEGER
);

-- ---------------------------------------------------------------------------
-- Daily salt for the visitor hash. One row per UTC day, generated once.
-- Losing a day's salt only means that day's visitor count cannot be
-- recomputed; already-stored `visitor` values stay valid.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS day_salt (
  day  TEXT PRIMARY KEY,                   -- 'YYYY-MM-DD', UTC
  salt BLOB NOT NULL
);

-- ---------------------------------------------------------------------------
-- Client classifier, versioned by row. `client_reason` on each event points
-- back at `reason`, so a stored verdict stays explainable after the rules
-- change. Disabled rules remain for history.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS client_rule (
  id         INTEGER PRIMARY KEY,
  kind       TEXT NOT NULL
             CHECK (kind IN ('ua', 'ip', 'missing-ua')),
  pattern    TEXT NOT NULL,                -- lower-case substring or CIDR
  verdict    TEXT NOT NULL
             CHECK (verdict IN ('human', 'bot')),
  reason     TEXT NOT NULL UNIQUE,         -- e.g. 'ua:googlebot'
  enabled    INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

-- ---------------------------------------------------------------------------
-- Ingest bookkeeping: how far each file has been read, and which log lines
-- have already been consumed. `log_offset` is the resume point.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ingest_cursor (
  log_file     TEXT PRIMARY KEY,
  log_offset   INTEGER NOT NULL DEFAULT 0,
  inode        INTEGER,                    -- detect rotation/replacement
  updated_at   INTEGER NOT NULL
);

-- ---------------------------------------------------------------------------
-- Schema and classifier version, so a query can record what produced it.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT OR IGNORE INTO meta (key, value) VALUES ('schema_version', '1');
