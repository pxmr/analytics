package main

import (
	"compress/gzip"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

func runArchive(args []string) error {
	fs := flag.NewFlagSet("archive", flag.ContinueOnError)
	src := fs.String("src", "data/logs", "directory holding the rotated .log files")
	dst := fs.String("dst", "data/raw", "directory to write <file>.log.gz into")
	if err := parseFlags(fs, args); err != nil {
		return err
	}

	if err := os.MkdirAll(*dst, 0o755); err != nil {
		return err
	}
	unlock, err := lockFile(filepath.Join(*dst, ".archive.lock"))
	if err != nil {
		return err
	}
	defer unlock()

	entries, err := os.ReadDir(*src)
	if err != nil {
		return err
	}

	var names []string
	for _, e := range entries {
		// Only rotated files. The live <service>.log is still being appended
		// to; snapshotting it here would freeze a partial file forever, so
		// ingest reads it directly instead.
		if !e.IsDir() && strings.HasSuffix(e.Name(), "-time.log") {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)

	copied, skipped := 0, 0
	for _, name := range names {
		ok, err := archiveFile(filepath.Join(*src, name), filepath.Join(*dst, name+".gz"))
		if err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		if ok {
			copied++
		} else {
			skipped++
		}
	}

	fmt.Printf("archived=%d already-present=%d total=%d\n", copied, skipped, len(names))
	return nil
}

// archiveFile copies src to dst through gzip. It returns false without
// touching anything when dst already exists: an archive is immutable.
func archiveFile(src, dst string) (bool, error) {
	if _, err := os.Stat(dst); err == nil {
		return false, nil
	}

	fi, err := os.Stat(src)
	if err != nil {
		return false, err
	}

	in, err := os.Open(src)
	if err != nil {
		return false, err
	}
	defer in.Close()

	tmp, err := os.Create(dst + ".tmp")
	if err != nil {
		return false, err
	}
	ok := false
	defer func() {
		if !ok {
			tmp.Close()
			os.Remove(tmp.Name())
		}
	}()

	// No filename and zero mtime: the same input always yields the same bytes.
	// The comment carries the source inode, which is how a rotated file is
	// recognised as the same physical file the live tail was reading.
	gz, err := gzip.NewWriterLevel(tmp, gzip.BestCompression)
	if err != nil {
		return false, err
	}
	gz.Name = ""
	gz.Comment = "inode=" + strconv.FormatUint(inodeOf(fi), 10)
	gz.ModTime = time.Time{}
	gz.OS = 255

	if _, err := io.Copy(gz, in); err != nil {
		return false, err
	}
	if err := gz.Close(); err != nil {
		return false, err
	}
	if err := tmp.Sync(); err != nil {
		return false, err
	}
	if err := tmp.Close(); err != nil {
		return false, err
	}
	if err := os.Rename(tmp.Name(), dst); err != nil {
		return false, err
	}

	ok = true
	return true, nil
}
