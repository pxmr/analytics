package main

import (
	"compress/gzip"
	"database/sql"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

// runPrune drops tier-0 archives older than the retention window. It never
// deletes an archive that has no ingest cursor: un-ingested raw is the one
// thing this pipeline must not lose. Derived rows are kept forever.
func runPrune(args []string) error {
	fs := flag.NewFlagSet("prune", flag.ContinueOnError)
	src := fs.String("src", "data/raw", "directory holding archived <file>.log.gz")
	dbPath := fs.String("db", "data/analytics.db", "SQLite database to consult")
	days := fs.Int("keep-raw-days", 90, "delete archives older than this many days")
	dry := fs.Bool("dry-run", false, "print what would be removed")
	if err := parseFlags(fs, args); err != nil {
		return err
	}
	if *days < 0 {
		return fmt.Errorf("--keep-raw-days must be >= 0")
	}

	if _, err := os.Stat(*dbPath); err != nil {
		return fmt.Errorf("database %s is required to prove what was ingested: %w", *dbPath, err)
	}

	unlock, err := lockFile(*dbPath + ".lock")
	if err != nil {
		return err
	}
	defer unlock()

	db, err := sql.Open("sqlite", *dbPath)
	if err != nil {
		return err
	}
	defer db.Close()
	db.SetMaxOpenConns(1)

	entries, err := os.ReadDir(*src)
	if err != nil {
		return err
	}
	var names []string
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".log.gz") {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)

	cutoff := time.Now().Add(-time.Duration(*days) * 24 * time.Hour)
	removed, kept, uningested := 0, 0, 0

	for _, name := range names {
		path := filepath.Join(*src, name)
		fi, err := os.Stat(path)
		if err != nil {
			return err
		}
		if fi.ModTime().After(cutoff) {
			kept++
			continue
		}

		ino, err := archiveInode(path)
		if err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		logID := fmt.Sprintf("%s#%d", serviceOf(name), ino)

		var one int
		err = db.QueryRow("SELECT 1 FROM ingest_cursor WHERE log_id = ?", logID).Scan(&one)
		if err == sql.ErrNoRows {
			fmt.Fprintf(os.Stderr, "%s: not ingested yet, keeping\n", name)
			uningested++
			continue
		}
		if err != nil {
			return err
		}

		if *dry {
			fmt.Printf("would remove %s\n", name)
			removed++
			continue
		}
		if _, err := db.Exec("DELETE FROM ingest_cursor WHERE log_id = ?", logID); err != nil {
			return err
		}
		if err := os.Remove(path); err != nil {
			return err
		}
		removed++
	}

	fmt.Printf(
		"removed=%d kept=%d uningested=%d older-than=%dd dry=%v\n",
		removed, kept, uningested, *days, *dry,
	)
	return nil
}

func archiveInode(path string) (uint64, error) {
	f, err := os.Open(path)
	if err != nil {
		return 0, err
	}
	defer f.Close()

	gz, err := gzip.NewReader(f)
	if err != nil {
		return 0, err
	}
	defer gz.Close()

	if ino := inodeFromComment(gz.Header.Comment); ino != 0 {
		return ino, nil
	}
	fi, err := f.Stat()
	if err != nil {
		return 0, err
	}
	return inodeOf(fi), nil
}
