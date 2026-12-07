import { ICON_PATHS } from "./icons";

/**
 * Third-party marks, used only to identify the named service. Artwork comes
 * from Simple Icons (CC0); the marks remain the property of their owners.
 * Brands without an entry here (Windows, Edge, Bing, Yandex) get no icon on
 * purpose — Simple Icons no longer ships them, and a redrawn mark would be
 * worse than none.
 */

/** Official mark colours, used unmodified. */
const COLOURS: Record<string, string> = {
  duckduckgo: "#de5833",
  google: "#4285f4",
  telegram: "#26a5e4",
  brave: "#fb542b",
  perplexity: "#1fb8cd",
  openai: "#412991",
  x: "#e7e9ea",
  samsung: "#1428a0",
  opera: "#ff1b2d",
  safari: "#006cff",
  firefox: "#ff7139",
  googlechrome: "#4285f4",
  android: "#3ddc84",
  apple: "#a1a1aa",
  linux: "#fcc624",
};

const REFERRER_RULES: [RegExp, string][] = [
  [/duckduckgo/, "duckduckgo"],
  [/google/, "google"],
  [/telegram|t\.me/, "telegram"],
  [/brave/, "brave"],
  [/perplexity/, "perplexity"],
  [/chatgpt|openai/, "openai"],
  [/twitter|x\.com|t\.co/, "x"],
];

const BROWSERS: Record<string, string> = {
  chrome: "googlechrome",
  firefox: "firefox",
  safari: "safari",
  opera: "opera",
  ios: "safari",
};

const SYSTEMS: Record<string, string> = {
  android: "android",
  "android os": "android",
  linux: "linux",
  ios: "apple",
  "mac os": "apple",
};

export function referrerIcon(domain: string): string | undefined {
  const key = domain.toLowerCase();
  for (const [pattern, slug] of REFERRER_RULES) {
    if (pattern.test(key)) return slug;
  }
  return undefined;
}

export function browserIcon(browser: string): string | undefined {
  return BROWSERS[browser.toLowerCase()];
}

export function osIcon(os: string): string | undefined {
  return SYSTEMS[os.toLowerCase()];
}

export function BrandIcon({ name, size = 14 }: { name?: string; size?: number }) {
  const path = name ? ICON_PATHS[name] : undefined;
  if (!path) return <span style={{ width: size, height: size }} className="inline-block" />;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={COLOURS[name!] ?? "currentColor"}
      role="img"
      aria-hidden="true"
      className="inline-block"
    >
      <path d={path} />
    </svg>
  );
}
