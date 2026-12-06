package main

import "testing"

func TestClassify(t *testing.T) {
	tests := []struct {
		name, ua, wantType, wantReason string
	}{
		{
			name:       "empty",
			ua:         "",
			wantType:   "unknown",
			wantReason: "no-ua",
		},
		{
			name:       "plain browser",
			ua:         "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/145.0 Safari/537.36",
			wantType:   "human",
			wantReason: "ua:default",
		},
		{
			name:       "crawler wearing a browser",
			ua:         "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/145.0 Safari/537.36 (compatible; meta-webindexer/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler))",
			wantType:   "bot",
			wantReason: "ua:meta",
		},
		{
			name:       "googlebot",
			ua:         "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
			wantType:   "bot",
			wantReason: "ua:googlebot",
		},
		{
			name:       "curl",
			ua:         "curl/8.5.0",
			wantType:   "bot",
			wantReason: "ua:curl",
		},
		{
			name:       "generic crawler word",
			ua:         "some-crawler/1.0",
			wantType:   "bot",
			wantReason: "ua:crawler",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			gotType, gotReason := classify(tc.ua)
			if gotType != tc.wantType || gotReason != tc.wantReason {
				t.Fatalf("classify() = %q/%q, want %q/%q", gotType, gotReason, tc.wantType, tc.wantReason)
			}
		})
	}
}

func TestPlatform(t *testing.T) {
	tests := map[string]string{
		"": "other",
		"Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)":      "ios",
		"Mozilla/5.0 (iPad; CPU OS 16_0)":               "ios",
		"Mozilla/5.0 (Linux; Android 14; Pixel 8)":      "android",
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64)":     "windows",
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)": "macos",
		"Mozilla/5.0 (X11; Linux x86_64)":               "linux",
		"Wget/1.21":                                     "other",
	}

	for ua, want := range tests {
		if got := platformOf(ua); got != want {
			t.Errorf("platformOf(%q) = %q, want %q", ua, got, want)
		}
	}
}

func TestServiceOf(t *testing.T) {
	tests := map[string]string{
		"unrom.log":                                  "unrom",
		"unrom.log.gz":                               "unrom",
		"unrom-2026-12-05T21-23-20.708-time.log":     "unrom",
		"unrom-2026-12-05T21-23-20.708-time.log.gz":  "unrom",
		"nohonu.log":                                 "nohonu",
		"hardvoxel-2026-11-28T20-25-47.692-time.log": "hardvoxel",
	}

	for name, want := range tests {
		if got := serviceOf(name); got != want {
			t.Errorf("serviceOf(%q) = %q, want %q", name, got, want)
		}
	}
}

func TestInodeFromComment(t *testing.T) {
	tests := map[string]uint64{
		"inode=42":       42,
		"inode=":         0,
		"":               0,
		"nonsense":       0,
		"inode=notanint": 0,
	}
	for comment, want := range tests {
		if got := inodeFromComment(comment); got != want {
			t.Errorf("inodeFromComment(%q) = %d, want %d", comment, got, want)
		}
	}
}

func TestVisitorIsKeyedAndStable(t *testing.T) {
	key := []byte("0123456789abcdef0123456789abcdef")
	g := &ingester{key: key}
	ts := int64(1796505800708)

	a := g.visitor(ts, "203.0.113.7", "Mozilla/5.0")
	if b := g.visitor(ts, "203.0.113.7", "Mozilla/5.0"); a != b {
		t.Fatalf("same key and input produced different visitors: %q vs %q", a, b)
	}
	if c := g.visitor(ts, "203.0.113.8", "Mozilla/5.0"); c == a {
		t.Fatal("different clients hashed to the same visitor")
	}
	if d := g.visitor(ts+86400e3, "203.0.113.7", "Mozilla/5.0"); d == a {
		t.Fatal("the same client hashed identically on two days")
	}
	if e := (&ingester{key: key}).visitor(ts, "203.0.113.7", "Mozilla/5.0"); e != a {
		t.Fatal("the same key did not reproduce the identifier")
	}
	if f := (&ingester{key: []byte("ffffffffffffffffffffffffffffffff")}).visitor(ts, "203.0.113.7", "Mozilla/5.0"); f == a {
		t.Fatal("a different key produced the same identifier")
	}
}
