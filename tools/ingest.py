#!/usr/bin/env python3
"""Throwaway ingest: raw access log archive -> data/analytics.db.

Reads tier 0 (data/raw, the untouched gzipped log lines) and writes a
projection. Not the product: its only job is to make the archived lines
queryable. Stdlib only, single pass, idempotent on (log_file, log_offset).
"""

import argparse
import gzip
import hashlib
import json
import os
import re
import sqlite3
import sys
import time
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_LOGS = os.path.join(ROOT, "data", "raw")
DEFAULT_DB = os.path.join(ROOT, "data", "analytics.db")
SCHEMA = os.path.join(ROOT, "docs", "schema.sql")

# Ordered: specific tokens first, generic ones last.
BOT_RULES = [
    (("googlebot", "google-inspectiontool"), "googlebot"),
    (("bingbot", "bingpreview"), "bingbot"),
    (("duckduckbot",), "duckduckbot"),
    (("baiduspider",), "baiduspider"),
    (("yandexbot", "yandeximages"), "yandexbot"),
    (("applebot",), "applebot"),
    (("semrushbot",), "semrushbot"),
    (("ahrefsbot",), "ahrefsbot"),
    (("mj12bot",), "mj12bot"),
    (("dotbot",), "dotbot"),
    (("petalbot",), "petalbot"),
    (("bytespider",), "bytespider"),
    (("gptbot", "chatgpt-user"), "gptbot"),
    (("ccbot",), "ccbot"),
    (("anthropic-ai", "claude-web", "claudebot"), "claudebot"),
    (("meta-webindexer", "facebookexternalhit"), "meta"),
    (("twitterbot",), "twitterbot"),
    (("linkedinbot",), "linkedinbot"),
    (("telegrambot",), "telegrambot"),
    (("whatsapp",), "whatsapp"),
    (("discordbot",), "discordbot"),
    (("slackbot",), "slackbot"),
    (("pingdom", "uptimerobot", "statuscake", "site24x7"), "monitor"),
    (("headlesschrome", "phantomjs", "puppeteer", "playwright"), "headless"),
    (("lighthouse", "pagespeed"), "lighthouse"),
    (("screaming frog", "screamingfrog"), "screamingfrog"),
    (("curl/",), "curl"),
    (("wget/",), "wget"),
    (("python-requests", "python-urllib", "httpx"), "python"),
    (("go-http-client",), "go"),
    (("okhttp", "java/"), "java"),
    (("libwww-perl",), "perl"),
    (("zgrab", "masscan", "nmap", "sqlmap", "nikto", "nuclei"), "scanner"),
    (("crawler",), "crawler"),
    (("spider",), "spider"),
    (("bot/", "bot;", "bot)"), "bot"),
    (("feedfetcher", "mediapartners"), "feedfetcher"),
]

TLS = {769: "TLS1.0", 770: "TLS1.1", 771: "TLS1.2", 772: "TLS1.3"}
LOG_NAME = re.compile(r"^(?P<svc>.+?)(?:-\d{4}-\d{2}-\d{2}T.*-time)?\.log$")


def header(headers, name):
    for k, v in headers.items():
        if k.lower() == name.lower():
            return v[0] if isinstance(v, list) and v else ""
    return ""


def classify(ua):
    if not ua.strip():
        return "unknown", "no-ua"
    low = ua.lower()
    for tokens, reason in BOT_RULES:
        if any(t in low for t in tokens):
            return "bot", "ua:" + reason
    return "human", "ua:default"


def platform_of(ua):
    low = ua.lower()
    if any(t in low for t in ("iphone", "ipad", "ipod")):
        return "ios"
    if "android" in low:
        return "android"
    if "windows" in low:
        return "windows"
    if any(t in low for t in ("mac os x", "macintosh")):
        return "macos"
    if "linux" in low:
        return "linux"
    return "other"


def service_of(filename):
    if filename.endswith(".gz"):
        filename = filename[:-3]
    m = LOG_NAME.match(filename)
    return m.group("svc") if m else os.path.splitext(filename)[0]


SALTS = {}


def day_salt(conn, day):
    if day in SALTS:
        return SALTS[day]
    row = conn.execute("SELECT salt FROM day_salt WHERE day = ?", (day,)).fetchone()
    if row:
        SALTS[day] = row[0]
        return row[0]
    salt = os.urandom(16)
    conn.execute("INSERT INTO day_salt (day, salt) VALUES (?, ?)", (day, salt))
    SALTS[day] = salt
    return salt


def visitor_id(conn, ts_ms, ip, ua):
    day = datetime.fromtimestamp(ts_ms / 1000, timezone.utc).strftime("%Y-%m-%d")
    salt = day_salt(conn, day)
    return hashlib.sha256(salt + ip.encode() + ua.encode()).hexdigest()[:16]


def ingest_file(conn, path, filename, counters):
    # Archives carry the original file name; offsets always refer to that
    # (uncompressed) byte stream, so the same line has one stable address.
    source = filename[:-3] if filename.endswith(".gz") else filename
    immutable = filename.endswith(".gz")
    svc = service_of(source)

    start = 0
    inode = os.stat(path).st_ino
    row = conn.execute(
        "SELECT log_offset, inode FROM ingest_cursor WHERE log_file = ?", (source,)
    ).fetchone()
    if row and row[1] == inode:
        if immutable:
            counters["skipped_files"] += 1
            return
        start = row[0]

    rows = []
    offset = start
    stream = gzip.open(path, "rb") if immutable else open(path, "rb")
    with stream as f:
        if start:
            f.seek(start)
        for raw in f:
            line_offset = offset
            offset += len(raw)
            line = raw.decode("utf-8", "replace").strip()
            if not line:
                continue
            try:
                r = json.loads(line)
            except json.JSONDecodeError:
                counters["bad"] += 1
                continue
            req = r.get("request") or {}
            headers = req.get("headers") or {}
            ua = header(headers, "user-agent")
            ip = req.get("client_ip") or req.get("remote_ip") or ""
            ts_ms = int(round(float(r.get("ts") or 0) * 1000))
            if not ts_ms:
                counters["bad"] += 1
                continue
            ctype, reason = classify(ua)
            uri = req.get("uri") or "/"
            referer = header(headers, "referer").split("?", 1)[0]
            tls = (req.get("tls") or {}).get("version")
            rows.append((
                ts_ms, svc, req.get("host") or "", (req.get("method") or "").upper(),
                uri.split("?", 1)[0], int(r.get("status") or 0),
                float(r.get("duration") or 0) * 1000, r.get("size"),
                req.get("proto"), TLS.get(tls),
                ip, ua, referer or None,
                None, None, None,          # country, asn, as_org: no GeoIP yet
                platform_of(ua), None,     # platform, browser
                ctype, reason,
                visitor_id(conn, ts_ms, ip, ua),
                source, line_offset,
            ))
            if len(rows) >= 2000:
                flush(conn, rows, counters)
                rows = []

    flush(conn, rows, counters)
    conn.execute(
        "INSERT INTO ingest_cursor (log_file, log_offset, inode, updated_at) VALUES (?, ?, ?, ?) "
        "ON CONFLICT(log_file) DO UPDATE SET log_offset=excluded.log_offset, "
        "inode=excluded.inode, updated_at=excluded.updated_at",
        (source, offset, inode, time.time()),
    )
    counters["files"] += 1
    return offset


def flush(conn, rows, counters):
    if not rows:
        return
    before = conn.total_changes
    conn.executemany(
        "INSERT OR IGNORE INTO event ("
        "ts_ms, service, host, method, path, status, duration_ms, bytes, proto, tls_version, "
        "client_ip, user_agent, referer, country, asn, as_org, platform, browser, "
        "client_type, client_reason, visitor, log_file, log_offset"
        ") VALUES (" + ",".join("?" * 23) + ")",
        rows,
    )
    counters["inserted"] += conn.total_changes - before
    counters["skipped"] += len(rows) - (conn.total_changes - before)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--logs", default=DEFAULT_LOGS)
    ap.add_argument("--db", default=DEFAULT_DB)
    ap.add_argument("--fresh", action="store_true", help="delete the database first")
    args = ap.parse_args()

    os.makedirs(os.path.dirname(args.db), exist_ok=True)
    if args.fresh and os.path.exists(args.db):
        os.remove(args.db)

    conn = sqlite3.connect(args.db)
    with open(SCHEMA) as f:
        conn.executescript(f.read())

    counters = {"files": 0, "skipped_files": 0, "inserted": 0, "skipped": 0, "bad": 0}
    names = sorted(
        f for f in os.listdir(args.logs) if f.endswith(".log") or f.endswith(".log.gz")
    )
    for i, name in enumerate(names, 1):
        path = os.path.join(args.logs, name)
        before = counters["inserted"]
        ingest_file(conn, path, name, counters)
        conn.commit()
        print(f"[{i}/{len(names)}] {name}: +{counters['inserted'] - before}", file=sys.stderr)

    for svc in sorted({service_of(n) for n in names}):
        conn.execute(
            "INSERT INTO service (name, first_seen_ms, last_seen_ms) "
            "SELECT ?, min(ts_ms), max(ts_ms) FROM event WHERE service = ? "
            "ON CONFLICT(name) DO UPDATE SET first_seen_ms=excluded.first_seen_ms, "
            "last_seen_ms=excluded.last_seen_ms",
            (svc, svc),
        )
    conn.commit()

    total = conn.execute("SELECT count(*) FROM event").fetchone()[0]
    print(
        f"files={counters['files']} skipped_files={counters['skipped_files']} "
        f"inserted={counters['inserted']} skipped_rows={counters['skipped']} "
        f"bad={counters['bad']} total={total}"
    )
    conn.close()


if __name__ == "__main__":
    main()
