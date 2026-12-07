#!/usr/bin/env python3
"""Temporary adapter: Umami CSV export -> view table in analytics.db.

The UI phase runs on real unrom audience data while the long-term source
(navprobe, own beacon) is still being built. This is deliberately throwaway:
it reads one CSV, writes one table, and does not touch tier 0.

    ssh ... 'docker exec umami-db-1 psql ... --csv -c "COPY (...) TO STDOUT"' \
      > data/umami/views.csv
    python3 scripts/umami-import.py
"""

import csv
import os
import sqlite3
import sys
from datetime import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "umami", "views.csv")
DB = os.path.join(ROOT, "data", "analytics.db")

SCHEMA = """
DROP TABLE IF EXISTS view;
CREATE TABLE view (
  id              INTEGER PRIMARY KEY,
  ts_ms           INTEGER NOT NULL,
  service         TEXT    NOT NULL,
  path            TEXT    NOT NULL,
  query           TEXT,
  title           TEXT,
  referrer_domain TEXT,
  referrer_path   TEXT,
  session         TEXT,
  visit_id        TEXT,
  device          TEXT,
  browser         TEXT,
  os              TEXT,
  screen          TEXT,
  language        TEXT,
  country         TEXT,
  region          TEXT,
  city            TEXT,
  distinct_id     TEXT
);
CREATE INDEX IF NOT EXISTS view_ts          ON view (ts_ms);
CREATE INDEX IF NOT EXISTS view_service_ts  ON view (service, ts_ms);
CREATE INDEX IF NOT EXISTS view_session     ON view (session);
CREATE INDEX IF NOT EXISTS view_path        ON view (path, ts_ms);
"""

COLUMNS = [
    "service", "created_at", "url_path", "url_query", "page_title",
    "referrer_domain", "referrer_path", "session_id", "visit_id",
    "device", "browser", "os", "screen", "language",
    "country", "region", "city", "distinct_id",
]


def ts_ms(value: str) -> int:
    # "2026-10-30 13:53:11.808+00"
    return int(datetime.fromisoformat(value.replace(" ", "T")).timestamp() * 1000)


def text(value: str):
    value = (value or "").strip()
    return value or None


def main() -> None:
    if not os.path.exists(SRC):
        sys.exit(f"missing {SRC}")
    if not os.path.exists(DB):
        sys.exit(f"missing {DB}")

    conn = sqlite3.connect(DB)
    conn.executescript(SCHEMA)

    rows = []
    with open(SRC, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            rows.append((
                ts_ms(row["created_at"]),
                row["service"],
                row["url_path"],
                text(row["url_query"]),
                text(row["page_title"]),
                text(row["referrer_domain"]),
                text(row["referrer_path"]),
                text(row["session_id"]),
                text(row["visit_id"]),
                text(row["device"]),
                text(row["browser"]),
                text(row["os"]),
                text(row["screen"]),
                text(row["language"]),
                text(row["country"]),
                text(row["region"]),
                text(row["city"]),
                text(row["distinct_id"]),
            ))

    conn.executemany(
        "INSERT INTO view (ts_ms, service, path, query, title, referrer_domain, "
        "referrer_path, session, visit_id, device, browser, os, screen, language, "
        "country, region, city, distinct_id) VALUES (" + ",".join("?" * 18) + ")",
        rows,
    )
    conn.commit()

    total = conn.execute("select count(*) from view").fetchone()[0]
    sessions = conn.execute("select count(distinct session) from view").fetchone()[0]
    print(f"views={total} sessions={sessions}")
    conn.close()


if __name__ == "__main__":
    main()
