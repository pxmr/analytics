package main

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	_ "modernc.org/sqlite"
)

const fixtureUA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/145.0 Safari/537.36"

func logJSON(ts float64, path, ua string) string {
	return fmt.Sprintf(
		`{"ts":%v,"request":{"client_ip":"203.0.113.7","remote_ip":"203.0.113.7",`+
			`"proto":"HTTP/2.0","method":"GET","host":"demo.test","uri":%q,`+
			`"headers":{"User-Agent":[%q]},"tls":{"version":772}},`+
			`"duration":0.01,"size":42,"status":200}`,
		ts, path, ua,
	)
}

func writeLines(t *testing.T, path string, lines ...string) {
	t.Helper()
	var b []byte
	for _, l := range lines {
		b = append(b, []byte(l+"\n")...)
	}
	if err := os.WriteFile(path, b, 0o644); err != nil {
		t.Fatal(err)
	}
}

func appendLine(t *testing.T, path, line string) {
	t.Helper()
	f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if _, err := f.WriteString(line + "\n"); err != nil {
		t.Fatal(err)
	}
}

func countRows(t *testing.T, dbPath string) int {
	t.Helper()
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var n int
	if err := db.QueryRow("SELECT count(*) FROM event").Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestIngestLiveRotationAndTruncation(t *testing.T) {
	dir := t.TempDir()
	logs := filepath.Join(dir, "logs")
	raw := filepath.Join(dir, "raw")
	for _, d := range []string{logs, raw} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	dbPath := filepath.Join(dir, "analytics.db")
	keyPath := filepath.Join(dir, "visitor.key")
	live := filepath.Join(logs, "demo.log")

	ingest := func(fresh bool) {
		t.Helper()
		args := []string{"--src", raw, "--live", logs, "--db", dbPath, "--key", keyPath}
		if fresh {
			args = append(args, "--fresh")
		}
		if err := runIngest(args); err != nil {
			t.Fatalf("ingest: %v", err)
		}
	}
	want := func(n int) {
		t.Helper()
		if got := countRows(t, dbPath); got != n {
			t.Fatalf("rows = %d, want %d", got, n)
		}
	}

	writeLines(t, live, logJSON(1000, "/a", fixtureUA), logJSON(1001, "/b", fixtureUA))
	ingest(true)
	want(2)

	// New bytes in the live file are picked up from the cursor.
	appendLine(t, live, logJSON(1002, "/c", fixtureUA))
	ingest(false)
	want(3)

	// Caddy renames the live file; the inode is unchanged, so its archive must
	// not be re-ingested and nothing may double-count.
	rotated := filepath.Join(logs, "demo-2026-12-06T00-00-00.000-time.log")
	if err := os.Rename(live, rotated); err != nil {
		t.Fatal(err)
	}
	if err := runArchive([]string{"--src", logs, "--dst", raw}); err != nil {
		t.Fatal(err)
	}
	ingest(false)
	want(3)

	// A fresh live file is a new physical file and starts at offset 0.
	writeLines(t, live, logJSON(2000, "/d", fixtureUA), logJSON(2001, "/e", fixtureUA))
	ingest(false)
	want(5)

	// Truncating in place reuses the inode: the old rows are stale and the new
	// content must be ingested instead of being skipped as a duplicate.
	writeLines(t, live, logJSON(3000, "/f", fixtureUA))
	ingest(false)
	want(4)
}

func TestPruneOnlyRemovesIngestedArchives(t *testing.T) {
	dir := t.TempDir()
	logs := filepath.Join(dir, "logs")
	raw := filepath.Join(dir, "raw")
	for _, d := range []string{logs, raw} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	dbPath := filepath.Join(dir, "analytics.db")
	keyPath := filepath.Join(dir, "visitor.key")

	rotated := filepath.Join(logs, "demo-2026-12-01T00-00-00.000-time.log")
	writeLines(t, rotated, logJSON(1000, "/a", fixtureUA))

	if err := runArchive([]string{"--src", logs, "--dst", raw}); err != nil {
		t.Fatal(err)
	}
	if err := runIngest([]string{"--src", raw, "--live", logs, "--db", dbPath, "--key", keyPath, "--fresh"}); err != nil {
		t.Fatal(err)
	}
	if got := countRows(t, dbPath); got != 1 {
		t.Fatalf("rows = %d, want 1", got)
	}

	// Old enough to be a prune candidate.
	old := time.Now().Add(-10 * 24 * time.Hour)
	archived := filepath.Join(raw, "demo-2026-12-01T00-00-00.000-time.log.gz")
	if err := os.Chtimes(archived, old, old); err != nil {
		t.Fatal(err)
	}

	// An archive that was never ingested must survive even when it is old.
	pending := filepath.Join(logs, "other-2026-12-02T00-00-00.000-time.log")
	writeLines(t, pending, logJSON(1100, "/b", fixtureUA))
	if err := runArchive([]string{"--src", logs, "--dst", raw}); err != nil {
		t.Fatal(err)
	}
	pendingArchive := filepath.Join(raw, "other-2026-12-02T00-00-00.000-time.log.gz")
	if err := os.Chtimes(pendingArchive, old, old); err != nil {
		t.Fatal(err)
	}

	if err := runPrune([]string{"--src", raw, "--db", dbPath, "--keep-raw-days", "5"}); err != nil {
		t.Fatal(err)
	}

	if _, err := os.Stat(archived); !os.IsNotExist(err) {
		t.Fatalf("ingested archive still exists: %v", err)
	}
	if _, err := os.Stat(pendingArchive); err != nil {
		t.Fatalf("un-ingested archive was removed: %v", err)
	}
	// Derived rows survive raw retention.
	if got := countRows(t, dbPath); got != 1 {
		t.Fatalf("rows = %d, want 1 after prune", got)
	}
}
