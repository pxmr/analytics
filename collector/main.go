// Command collector turns what the edge wrote into rows you can query.
//
// It never parses, filters or rewrites the source logs; archive copies them
// verbatim through gzip, and ingest derives a disposable projection from that
// archive. See README.md for the contract.
package main

import (
	"flag"
	"fmt"
	"os"
)

func main() {
	if len(os.Args) < 2 {
		usage()
		os.Exit(2)
	}

	var err error
	switch os.Args[1] {
	case "archive":
		err = runArchive(os.Args[2:])
	case "ingest":
		err = runIngest(os.Args[2:])
	case "-h", "--help", "help":
		usage()
		return
	default:
		fmt.Fprintf(os.Stderr, "unknown command %q\n\n", os.Args[1])
		usage()
		os.Exit(2)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}

func usage() {
	fmt.Fprint(os.Stderr, `collector - raw access logs in, projection out

usage:
  collector archive [--src data/logs] [--dst data/raw]
      Copy rotated logs verbatim through gzip. Never rewrites an archive.

  collector ingest [--src data/raw] [--db data/analytics.db] [--fresh]
      Build the queryable projection from the archive. Idempotent.

Both stages are safe to re-run. Run from the repository root.
`)
}

func parseFlags(fs *flag.FlagSet, args []string) error {
	fs.SetOutput(os.Stderr)
	if err := fs.Parse(args); err != nil {
		return err
	}
	return nil
}
