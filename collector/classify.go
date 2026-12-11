package main

import "strings"

// Coarse client classification. The rule order matters: the first matching
// token wins, so specific crawlers are listed before generic words.
//
// Known gap: the "Mozlila ... Bulid ... Moblie" webshell scanner UA is not
// matched below and is currently classified human. See TODO.md.
//
// This is a stored decision, not a gate: client_type and client_reason are
// written on every row so a verdict can be explained later. Changing the list
// is a re-ingest, never a migration.
var botRules = []struct {
	tokens []string
	reason string
}{
	{[]string{"googlebot", "google-inspectiontool"}, "googlebot"},
	{[]string{"bingbot", "bingpreview"}, "bingbot"},
	{[]string{"duckduckbot"}, "duckduckbot"},
	{[]string{"baiduspider"}, "baiduspider"},
	{[]string{"yandexbot", "yandeximages"}, "yandexbot"},
	{[]string{"applebot"}, "applebot"},
	{[]string{"semrushbot"}, "semrushbot"},
	{[]string{"ahrefsbot"}, "ahrefsbot"},
	{[]string{"mj12bot"}, "mj12bot"},
	{[]string{"dotbot"}, "dotbot"},
	{[]string{"petalbot"}, "petalbot"},
	{[]string{"bytespider"}, "bytespider"},
	{[]string{"gptbot", "chatgpt-user"}, "gptbot"},
	{[]string{"ccbot"}, "ccbot"},
	{[]string{"anthropic-ai", "claude-web", "claudebot"}, "claudebot"},
	{[]string{"meta-webindexer", "facebookexternalhit"}, "meta"},
	{[]string{"twitterbot"}, "twitterbot"},
	{[]string{"linkedinbot"}, "linkedinbot"},
	{[]string{"telegrambot"}, "telegrambot"},
	{[]string{"whatsapp"}, "whatsapp"},
	{[]string{"discordbot"}, "discordbot"},
	{[]string{"slackbot"}, "slackbot"},
	{[]string{"pingdom", "uptimerobot", "statuscake", "site24x7"}, "monitor"},
	{[]string{"headlesschrome", "phantomjs", "puppeteer", "playwright"}, "headless"},
	{[]string{"lighthouse", "pagespeed"}, "lighthouse"},
	{[]string{"screaming frog", "screamingfrog"}, "screamingfrog"},
	{[]string{"curl/"}, "curl"},
	{[]string{"wget/"}, "wget"},
	{[]string{"python-requests", "python-urllib", "httpx"}, "python"},
	{[]string{"go-http-client"}, "go"},
	{[]string{"okhttp", "java/"}, "java"},
	{[]string{"libwww-perl"}, "perl"},
	{[]string{"zgrab", "masscan", "nmap", "sqlmap", "nikto", "nuclei"}, "scanner"},
	{[]string{"crawler"}, "crawler"},
	{[]string{"spider"}, "spider"},
	{[]string{"bot/", "bot;", "bot)"}, "bot"},
	{[]string{"feedfetcher", "mediapartners"}, "feedfetcher"},
}

func classify(ua string) (clientType, reason string) {
	if strings.TrimSpace(ua) == "" {
		return "unknown", "no-ua"
	}
	low := strings.ToLower(ua)
	for _, r := range botRules {
		for _, token := range r.tokens {
			if strings.Contains(low, token) {
				return "bot", "ua:" + r.reason
			}
		}
	}
	return "human", "ua:default"
}

// platformOf is deliberately a substring match, not a UA parser. It maps the
// browser's claim, nothing more; bots wearing a browser UA land wherever they
// claim to be.
func platformOf(ua string) string {
	low := strings.ToLower(ua)
	switch {
	case containsAny(low, "iphone", "ipad", "ipod"):
		return "ios"
	case strings.Contains(low, "android"):
		return "android"
	case strings.Contains(low, "windows"):
		return "windows"
	case containsAny(low, "mac os x", "macintosh"):
		return "macos"
	case strings.Contains(low, "linux"):
		return "linux"
	default:
		return "other"
	}
}

func containsAny(s string, subs ...string) bool {
	for _, sub := range subs {
		if strings.Contains(s, sub) {
			return true
		}
	}
	return false
}
