package main

import (
	"bufio"
	"compress/gzip"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"embed"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"

	_ "modernc.org/sqlite"
)

//go:embed schema.sql
var schemaFS embed.FS

type logLine struct {
	TS      float64 `json:"ts"`
	Request struct {
		RemoteIP string              `json:"remote_ip"`
		ClientIP string              `json:"client_ip"`
		Proto    string              `json:"proto"`
		Method   string              `json:"method"`
		Host     string              `json:"host"`
		URI      string              `json:"uri"`
		Headers  map[string][]string `json:"headers"`
		TLS      struct {
			Version int `json:"version"`
		} `json:"tls"`
	} `json:"request"`
	Duration float64 `json:"duration"`
	Size     *int64  `json:"size"`
	Status   int     `json:"status"`
}

type ingestStats struct {
	files, skippedFiles, inserted, bad int
}

var serviceRE = regexp.MustCompile(`^(.+?)(?:-\d{4}-\d{2}-\d{2}T.*-time)?\.log$`)

var tlsNames = map[int]string{769: "TLS1.0", 770: "TLS1.1", 771: "TLS1.2", 772: "TLS1.3"}

type ingester struct {
	db  *sql.DB
	key []byte
	geo *geoip
}

func runIngest(args []string) error {
	fs := flag.NewFlagSet("ingest", flag.ContinueOnError)
	src := fs.String("src", "data/raw", "directory holding archived <file>.log.gz")
	live := fs.String("live", "data/logs", "directory holding the live <service>.log files")
	dbPath := fs.String("db", "data/analytics.db", "SQLite database to build")
	keyPath := fs.String("key", "data/visitor.key", "visitor hash key (created if absent)")
	geoCity := fs.String("geoip", "", "MMDB city database (optional)")
	geoASN := fs.String("asn", "", "MMDB ASN database (optional)")
	fresh := fs.Bool("fresh", false, "delete the database first")
	if err := parseFlags(fs, args); err != nil {
		return err
	}

	if *fresh {
		for _, p := range []string{*dbPath, *dbPath + "-wal", *dbPath + "-shm"} {
			if err := os.Remove(p); err != nil && !os.IsNotExist(err) {
				return err
			}
		}
	}
	if err := os.MkdirAll(filepath.Dir(*dbPath), 0o755); err != nil {
		return err
	}

	unlock, err := lockFile(*dbPath + ".lock")
	if err != nil {
		return err
	}
	defer unlock()

	key, err := loadKey(*keyPath)
	if err != nil {
		return err
	}

	db, err := sql.Open("sqlite", *dbPath)
	if err != nil {
		return err
	}
	defer db.Close()
	db.SetMaxOpenConns(1)

	if err := applySchema(db); err != nil {
		return err
	}
	if err := checkSchemaVersion(db); err != nil {
		return err
	}

	geo, err := openGeoIP(*geoCity, *geoASN)
	if err != nil {
		return err
	}
	defer geo.Close()

	g := &ingester{db: db, key: key, geo: geo}

	archives, err := list(*src, ".log.gz")
	if err != nil {
		return err
	}
	// The live file is read directly, never snapshotted: it is still growing,
	// and freezing it into an "immutable" archive would lose the rest of it.
	// Its bytes are identified by inode, the same identity the rotated file
	// keeps after Caddy renames it.
	liveFiles, err := list(*live, ".log")
	if err != nil {
		if !os.IsNotExist(err) {
			return err
		}
		liveFiles = nil
	}
	// Rotated files also end in .log; only the file Caddy is still writing to
	// is live. The rest are already covered by the archive.
	liveOnly := liveFiles[:0]
	for _, s := range liveFiles {
		if !strings.HasSuffix(s.name, "-time.log") {
			liveOnly = append(liveOnly, s)
		}
	}
	liveFiles = liveOnly

	stats := ingestStats{}
	start := time.Now()

	for _, s := range append(archives, liveFiles...) {
		inserted, err := g.ingestFile(s, &stats)
		if err != nil {
			return fmt.Errorf("%s: %w", s.path, err)
		}
		if inserted >= 0 {
			fmt.Fprintf(os.Stderr, "%s: +%d\n", s.name, inserted)
		}
	}

	if err := g.seedServices(); err != nil {
		return err
	}

	var total int64
	if err := db.QueryRow("SELECT count(*) FROM event").Scan(&total); err != nil {
		return err
	}
	fmt.Printf(
		"files=%d skipped_files=%d inserted=%d bad=%d total=%d in %s\n",
		stats.files, stats.skippedFiles, stats.inserted, stats.bad, total,
		time.Since(start).Round(time.Millisecond),
	)
	return nil
}

type source struct {
	path      string
	name      string
	immutable bool
}

func list(dir, suffix string) ([]source, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	var out []source
	for _, e := range entries {
		n := e.Name()
		if !e.IsDir() && strings.HasSuffix(n, suffix) {
			out = append(out, source{
				path:      filepath.Join(dir, n),
				name:      n,
				immutable: suffix == ".log.gz",
			})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].name < out[j].name })
	return out, nil
}

// ingestFile inserts one file and returns the number of new rows. A negative
// value means the immutable archive had already been ingested.
func (g *ingester) ingestFile(s source, stats *ingestStats) (int, error) {
	f, err := os.Open(s.path)
	if err != nil {
		return 0, err
	}
	defer f.Close()

	var r io.Reader = f
	var ino uint64
	if s.immutable {
		gz, err := gzip.NewReader(f)
		if err != nil {
			return 0, err
		}
		defer gz.Close()
		r = gz
		ino = inodeFromComment(gz.Header.Comment)
	}
	fi, statErr := f.Stat()
	if statErr != nil {
		return 0, statErr
	}
	if ino == 0 {
		ino = inodeOf(fi)
	}

	service := serviceOf(s.name)
	logID := fmt.Sprintf("%s#%d", service, ino)

	var startOffset int64
	err = g.db.QueryRow(
		"SELECT log_offset FROM ingest_cursor WHERE log_id = ?", logID,
	).Scan(&startOffset)
	switch {
	case err == nil && s.immutable:
		stats.skippedFiles++
		return -1, nil
	case err != nil && err != sql.ErrNoRows:
		return 0, err
	case err == sql.ErrNoRows:
		startOffset = 0
	}
	if !s.immutable && startOffset > fi.Size() {
		// The file was truncated in place (logrotate copytruncate, a manual
		// `> file`). Its old bytes are gone, so its rows are stale: drop them
		// and start over rather than seeking past EOF and stalling forever.
		fmt.Fprintf(os.Stderr, "%s: truncated, re-ingesting from 0\n", s.name)
		if _, err := g.db.Exec("DELETE FROM event WHERE service = ? AND log_ino = ?", service, ino); err != nil {
			return 0, err
		}
		if _, err := g.db.Exec("DELETE FROM ingest_cursor WHERE log_id = ?", logID); err != nil {
			return 0, err
		}
		startOffset = 0
	}
	if !s.immutable && startOffset > 0 {
		if _, err := f.Seek(startOffset, io.SeekStart); err != nil {
			return 0, err
		}
	}

	tx, err := g.db.Begin()
	if err != nil {
		return 0, err
	}
	committed := false
	defer func() {
		if !committed {
			tx.Rollback()
		}
	}()

	stmt, err := tx.Prepare(`INSERT OR IGNORE INTO event (
		ts_ms, service, host, method, path, status, duration_ms, bytes, proto, tls_version,
		client_ip, user_agent, referer, country, asn, as_org, platform, browser,
		client_type, client_reason, visitor, log_file, log_ino, log_offset
	) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
	if err != nil {
		return 0, err
	}

	inserted := 0
	offset := startOffset

	br := bufio.NewReaderSize(r, 1<<20)
	for {
		raw, readErr := br.ReadBytes('\n')
		if len(raw) > 0 {
			lineOffset := offset
			offset += int64(len(raw))
			line := strings.TrimSpace(string(raw))
			if line != "" {
				var rec logLine
				if err := json.Unmarshal([]byte(line), &rec); err != nil || rec.TS == 0 {
					stats.bad++
				} else {
					res, err := stmt.Exec(g.row(&rec, service, s.name, ino, lineOffset)...)
					if err != nil {
						stmt.Close()
						return 0, err
					}
					if n, _ := res.RowsAffected(); n > 0 {
						inserted++
					}
				}
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			stmt.Close()
			return 0, readErr
		}
	}

	if err := stmt.Close(); err != nil {
		return 0, err
	}
	if _, err := tx.Exec(
		`INSERT INTO ingest_cursor (log_id, log_file, log_offset, updated_at) VALUES (?,?,?,?)
		 ON CONFLICT(log_id) DO UPDATE SET
		   log_file=excluded.log_file, log_offset=excluded.log_offset, updated_at=excluded.updated_at`,
		logID, s.name, offset, time.Now().Unix(),
	); err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	committed = true

	stats.files++
	stats.inserted += inserted
	return inserted, nil
}

func (g *ingester) row(rec *logLine, service, name string, ino uint64, lineOffset int64) []any {
	tsMS := int64(math.Round(rec.TS * 1000))
	ua := header(rec.Request.Headers, "user-agent")
	ip := rec.Request.ClientIP
	if ip == "" {
		ip = rec.Request.RemoteIP
	}
	clientType, reason := classify(ua)

	path := rec.Request.URI
	if i := strings.IndexByte(path, '?'); i >= 0 {
		path = path[:i]
	}
	referer := header(rec.Request.Headers, "referer")
	if i := strings.IndexByte(referer, '?'); i >= 0 {
		referer = referer[:i]
	}

	var refererArg any
	if referer != "" {
		refererArg = referer
	}
	var bytesArg any
	if rec.Size != nil {
		bytesArg = *rec.Size
	}
	var tlsArg any
	if name, ok := tlsNames[rec.Request.TLS.Version]; ok {
		tlsArg = name
	}

	country, asn, org := g.geo.lookup(ip)
	var countryArg, asnArg, orgArg any
	if country != "" {
		countryArg = country
	}
	if asn != 0 {
		asnArg = asn
	}
	if org != "" {
		orgArg = org
	}

	return []any{
		tsMS, service, rec.Request.Host, strings.ToUpper(rec.Request.Method),
		path, rec.Status, rec.Duration * 1000, bytesArg, rec.Request.Proto, tlsArg,
		ip, ua, refererArg, countryArg, asnArg, orgArg, platformOf(ua), nil,
		clientType, reason, g.visitor(tsMS, ip, ua), name, ino, lineOffset,
	}
}

// visitor is a keyed hash of the day and the client. The key lives outside the
// database, so a rebuild produces the same identifiers and a lost key is the
// only way to lose the ability to extend a day consistently.
func (g *ingester) visitor(tsMS int64, ip, ua string) string {
	day := time.UnixMilli(tsMS).UTC().Format("2006-01-02")
	mac := hmac.New(sha256.New, g.key)
	mac.Write([]byte(day))
	mac.Write([]byte{0})
	mac.Write([]byte(ip))
	mac.Write([]byte{0})
	mac.Write([]byte(ua))
	return hex.EncodeToString(mac.Sum(nil))[:16]
}

func (g *ingester) seedServices() error {
	_, err := g.db.Exec(`
		INSERT INTO service (name, first_seen_ms, last_seen_ms)
		SELECT service, min(ts_ms), max(ts_ms) FROM event GROUP BY service
		ON CONFLICT(name) DO UPDATE SET
		  first_seen_ms=excluded.first_seen_ms, last_seen_ms=excluded.last_seen_ms`)
	return err
}

// The projection is disposable, so a schema change means "rebuild", not
// "migrate". Fail loudly instead of writing rows into an old shape.
const schemaVersion = "2"

func checkSchemaVersion(db *sql.DB) error {
	var version string
	if err := db.QueryRow("SELECT value FROM meta WHERE key = 'schema_version'").Scan(&version); err != nil {
		return err
	}
	if version != schemaVersion {
		return fmt.Errorf(
			"database has schema %s, this build writes %s: re-run with --fresh", version, schemaVersion,
		)
	}
	return nil
}

func loadKey(path string) ([]byte, error) {
	if b, err := os.ReadFile(path); err == nil {
		if len(b) < 32 {
			return nil, fmt.Errorf("%s is too short, refusing to use it", path)
		}
		return b[:32], nil
	} else if !os.IsNotExist(err) {
		return nil, err
	}

	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		return nil, err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, key, 0o600); err != nil {
		return nil, err
	}
	if err := os.Rename(tmp, path); err != nil {
		return nil, err
	}
	fmt.Fprintf(os.Stderr, "created %s\n", path)
	return key, nil
}

func applySchema(db *sql.DB) error {
	data, err := schemaFS.ReadFile("schema.sql")
	if err != nil {
		return err
	}

	var clean strings.Builder
	for _, line := range strings.Split(string(data), "\n") {
		// Strip whole-line and trailing "--" comments; the schema uses them
		// inline and one of them contains a semicolon, which would otherwise
		// split a statement in half.
		if i := strings.Index(line, "--"); i >= 0 {
			line = line[:i]
		}
		clean.WriteString(line)
		clean.WriteString("\n")
	}

	for _, stmt := range strings.Split(clean.String(), ";") {
		stmt = strings.TrimSpace(stmt)
		if stmt == "" {
			continue
		}
		if strings.HasPrefix(strings.ToUpper(stmt), "PRAGMA") {
			rows, err := db.Query(stmt)
			if err != nil {
				return fmt.Errorf("%s: %w", stmt, err)
			}
			rows.Close()
			continue
		}
		if _, err := db.Exec(stmt); err != nil {
			return fmt.Errorf("%s: %w", stmt, err)
		}
	}
	return nil
}

func serviceOf(filename string) string {
	filename = strings.TrimSuffix(filename, ".gz")
	if m := serviceRE.FindStringSubmatch(filename); m != nil {
		return m[1]
	}
	return strings.TrimSuffix(filename, filepath.Ext(filename))
}

func header(h map[string][]string, name string) string {
	for k, v := range h {
		if strings.EqualFold(k, name) && len(v) > 0 {
			return v[0]
		}
	}
	return ""
}

func inodeOf(fi os.FileInfo) uint64 {
	if st, ok := fi.Sys().(*syscall.Stat_t); ok {
		return st.Ino
	}
	return 0
}

func inodeFromComment(comment string) uint64 {
	if !strings.HasPrefix(comment, "inode=") {
		return 0
	}
	n, err := strconv.ParseUint(strings.TrimPrefix(comment, "inode="), 10, 64)
	if err != nil {
		return 0
	}
	return n
}
