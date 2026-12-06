package main

import (
	"bufio"
	"compress/gzip"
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
	db    *sql.DB
	salts map[string][]byte
}

func runIngest(args []string) error {
	fs := flag.NewFlagSet("ingest", flag.ContinueOnError)
	src := fs.String("src", "data/raw", "directory holding <file>.log or <file>.log.gz")
	dbPath := fs.String("db", "data/analytics.db", "SQLite database to build")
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

	db, err := sql.Open("sqlite", *dbPath)
	if err != nil {
		return err
	}
	defer db.Close()
	db.SetMaxOpenConns(1)

	if err := applySchema(db); err != nil {
		return err
	}

	g := &ingester{db: db, salts: map[string][]byte{}}

	entries, err := os.ReadDir(*src)
	if err != nil {
		return err
	}
	var names []string
	for _, e := range entries {
		n := e.Name()
		if !e.IsDir() && (strings.HasSuffix(n, ".log") || strings.HasSuffix(n, ".log.gz")) {
			names = append(names, n)
		}
	}
	sort.Strings(names)

	stats := ingestStats{}
	start := time.Now()

	for i, name := range names {
		inserted, err := g.ingestFile(filepath.Join(*src, name), name, &stats)
		if err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		if inserted >= 0 {
			fmt.Fprintf(os.Stderr, "[%d/%d] %s: +%d\n", i+1, len(names), name, inserted)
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

// ingestFile inserts one file and returns the number of new rows. A negative
// value means the immutable archive had already been ingested.
func (g *ingester) ingestFile(path, filename string, stats *ingestStats) (int, error) {
	source := strings.TrimSuffix(filename, ".gz")
	immutable := strings.HasSuffix(filename, ".gz")

	fi, err := os.Stat(path)
	if err != nil {
		return 0, err
	}
	inode := inodeOf(fi)

	var startOffset int64
	var cursorInode uint64
	err = g.db.QueryRow(
		"SELECT log_offset, inode FROM ingest_cursor WHERE log_file = ?", source,
	).Scan(&startOffset, &cursorInode)
	switch {
	case err == nil && cursorInode == inode && immutable:
		stats.skippedFiles++
		return -1, nil
	case err == nil && cursorInode == inode:
		// live file: resume from the cursor
	case err != nil && err != sql.ErrNoRows:
		return 0, err
	default:
		startOffset = 0
	}

	f, err := os.Open(path)
	if err != nil {
		return 0, err
	}
	defer f.Close()

	var r io.Reader = f
	if immutable {
		gz, err := gzip.NewReader(f)
		if err != nil {
			return 0, err
		}
		defer gz.Close()
		r = gz
	} else if startOffset > 0 {
		if _, err := f.Seek(startOffset, io.SeekStart); err != nil {
			return 0, err
		}
	}

	tx, err := g.db.Begin()
	if err != nil {
		return 0, err
	}
	committed := false
	newSalts := []string{}
	defer func() {
		if !committed {
			tx.Rollback()
			// Salts written in a rolled-back transaction must not stay cached.
			for _, day := range newSalts {
				delete(g.salts, day)
			}
		}
	}()

	stmt, err := tx.Prepare(`INSERT OR IGNORE INTO event (
		ts_ms, service, host, method, path, status, duration_ms, bytes, proto, tls_version,
		client_ip, user_agent, referer, country, asn, as_org, platform, browser,
		client_type, client_reason, visitor, log_file, log_offset
	) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
	if err != nil {
		return 0, err
	}

	service := serviceOf(source)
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
					row, err := g.row(tx, &rec, service, source, lineOffset, &newSalts)
					if err != nil {
						stmt.Close()
						return 0, err
					}
					res, err := stmt.Exec(row...)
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
		`INSERT INTO ingest_cursor (log_file, log_offset, inode, updated_at) VALUES (?,?,?,?)
		 ON CONFLICT(log_file) DO UPDATE SET
		   log_offset=excluded.log_offset, inode=excluded.inode, updated_at=excluded.updated_at`,
		source, offset, inode, time.Now().Unix(),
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

func (g *ingester) row(tx *sql.Tx, rec *logLine, service, source string, lineOffset int64, newSalts *[]string) ([]any, error) {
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

	visitor, err := g.visitor(tx, tsMS, ip, ua, newSalts)
	if err != nil {
		return nil, err
	}

	return []any{
		tsMS, service, rec.Request.Host, strings.ToUpper(rec.Request.Method),
		path, rec.Status, rec.Duration * 1000, bytesArg, rec.Request.Proto, tlsArg,
		ip, ua, refererArg, nil, nil, nil, platformOf(ua), nil,
		clientType, reason, visitor, source, lineOffset,
	}, nil
}

func (g *ingester) visitor(tx *sql.Tx, tsMS int64, ip, ua string, newSalts *[]string) (string, error) {
	day := time.UnixMilli(tsMS).UTC().Format("2006-01-02")
	salt, ok := g.salts[day]
	if !ok {
		err := tx.QueryRow("SELECT salt FROM day_salt WHERE day = ?", day).Scan(&salt)
		if err == sql.ErrNoRows {
			salt = make([]byte, 16)
			if _, err := rand.Read(salt); err != nil {
				return "", err
			}
			if _, err := tx.Exec(
				"INSERT OR IGNORE INTO day_salt (day, salt) VALUES (?, ?)", day, salt,
			); err != nil {
				return "", err
			}
			*newSalts = append(*newSalts, day)
		} else if err != nil {
			return "", err
		}
		g.salts[day] = salt
	}

	sum := sha256.New()
	sum.Write(salt)
	sum.Write([]byte(ip))
	sum.Write([]byte(ua))
	return hex.EncodeToString(sum.Sum(nil))[:16], nil
}

func (g *ingester) seedServices() error {
	_, err := g.db.Exec(`
		INSERT INTO service (name, first_seen_ms, last_seen_ms)
		SELECT service, min(ts_ms), max(ts_ms) FROM event GROUP BY service
		ON CONFLICT(name) DO UPDATE SET
		  first_seen_ms=excluded.first_seen_ms, last_seen_ms=excluded.last_seen_ms`)
	return err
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
