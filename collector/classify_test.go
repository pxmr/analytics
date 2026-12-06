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
