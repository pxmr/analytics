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
	case "prune":
		err = runPrune(os.Args[2:])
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
      Copy rotated files (*-time.log) verbatim through gzip. Never rewrites an
      archive, and never touches the live file Caddy is still appending to.

  collector ingest [--src data/raw] [--live data/logs] [--db data/analytics.db]
                   [--key data/visitor.key] [--geoip <city.mmdb>] [--asn <asn.mmdb>]
                   [--fresh]
      Build the queryable projection from the archive plus the live files.
      Idempotent; rotating a live file into an archive cannot double-count it.
      GeoIP is optional; without it country/asn stay NULL.

  collector prune [--src data/raw] [--db data/analytics.db]
                  [--keep-raw-days 90] [--dry-run]
      Delete raw archives past retention, but only ones already ingested.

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
