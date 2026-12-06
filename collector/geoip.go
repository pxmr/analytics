package main

import (
	"fmt"
	"net"

	"github.com/oschwald/maxminddb-golang"
)

// GeoIP is optional enrichment: the columns exist either way and stay null
// when no database is mounted. Any MMDB works (MaxMind GeoLite2 or DB-IP Lite).
type geoip struct {
	city *maxminddb.Reader
	asn  *maxminddb.Reader
}

type cityRecord struct {
	Country struct {
		ISOCode string `maxminddb:"iso_code"`
	} `maxminddb:"country"`
}

type asnRecord struct {
	Number uint   `maxminddb:"autonomous_system_number"`
	Org    string `maxminddb:"autonomous_system_organization"`
}

func openGeoIP(cityPath, asnPath string) (*geoip, error) {
	g := &geoip{}
	if cityPath != "" {
		r, err := maxminddb.Open(cityPath)
		if err != nil {
			return nil, fmt.Errorf("geoip %s: %w", cityPath, err)
		}
		g.city = r
	}
	if asnPath != "" {
		r, err := maxminddb.Open(asnPath)
		if err != nil {
			g.Close()
			return nil, fmt.Errorf("asn %s: %w", asnPath, err)
		}
		g.asn = r
	}
	return g, nil
}

func (g *geoip) Close() {
	if g == nil {
		return
	}
	if g.city != nil {
		g.city.Close()
	}
	if g.asn != nil {
		g.asn.Close()
	}
}

// lookup returns empty values for private or unknown addresses; the caller
// turns those into NULL.
func (g *geoip) lookup(ipStr string) (country string, asn uint, org string) {
	if g == nil {
		return
	}
	ip := net.ParseIP(ipStr)
	if ip == nil {
		return
	}
	if g.city != nil {
		var r cityRecord
		if err := g.city.Lookup(ip, &r); err == nil {
			country = r.Country.ISOCode
		}
	}
	if g.asn != nil {
		var r asnRecord
		if err := g.asn.Lookup(ip, &r); err == nil {
			asn, org = r.Number, r.Org
		}
	}
	return
}
