import * as FLAGS from "country-flag-icons/react/3x2";
import {
  Laptop,
  Monitor,
  MousePointer2,
  Smartphone,
  Tablet,
  type LucideIcon,
} from "lucide-react";
import { ICON_PATHS } from "./icons";

/**
 * Third-party marks, used only to identify the named service. Artwork comes
 * from Simple Icons (CC0); the marks remain the property of their owners.
 *
 * Brands Simple Icons no longer ships (Windows, Edge, Bing, Yandex, Samsung
 * Internet, Chromium) get a letter badge in their brand colour: our own
 * letterform, deliberately not a redrawn logo.
 */

/** Official mark colours, used unmodified. */
const COLOURS: Record<string, string> = {
  duckduckgo: "#de5833",
  ecosia: "#008009",
  google: "#4285f4",
  telegram: "#26a5e4",
  brave: "#fb542b",
  perplexity: "#1fb8cd",
  openai: "#412991",
  x: "#e7e9ea",
  opera: "#ff1b2d",
  safari: "#006cff",
  firefox: "#ff7139",
  googlechrome: "#4285f4",
  android: "#3ddc84",
  apple: "#a1a1aa",
  linux: "#fcc624",
};

/** White ink only when the colour is dark enough to carry it. */
function inkOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance > 0.6 ? "#0a0a0b" : "#ffffff";
}

/** Letter badges for marks we must not redraw. */
const BADGES: Record<string, { letter: string; colour: string }> = {
  windows: { letter: "W", colour: "#0078d4" },
  edge: { letter: "e", colour: "#0aa1a1" },
  bing: { letter: "b", colour: "#008373" },
  yandex: { letter: "Y", colour: "#fc3f1d" },
  samsunginternet: { letter: "S", colour: "#1428a0" },
  chromium: { letter: "C", colour: "#2674f4" },
  unknown: { letter: "?", colour: "#3f3f46" },
};

const REFERRER_RULES: [RegExp, string][] = [
  [/duckduckgo/, "duckduckgo"],
  [/ecosia/, "ecosia"],
  [/google/, "google"],
  [/telegram|t\.me/, "telegram"],
  [/brave/, "brave"],
  [/bing/, "bing"],
  [/yandex/, "yandex"],
  [/perplexity/, "perplexity"],
  [/chatgpt|openai/, "openai"],
  [/twitter|x\.com|t\.co/, "x"],
];

const BROWSERS: Record<string, string> = {
  chrome: "googlechrome",
  firefox: "firefox",
  safari: "safari",
  opera: "opera",
  // Umami's `ios` browser value is the residual iOS WebKit stack: CriOS and
  // FxiOS get their own labels, and ~83% of iOS requests are plain Safari.
  // The OS card keeps the Apple mark; this one means the browser.
  ios: "safari",
  "edge-chromium": "edge",
  yandexbrowser: "yandex",
  samsung: "samsunginternet",
  "chromium-webview": "chromium",
};

const SYSTEMS: Record<string, string> = {
  android: "android",
  "android os": "android",
  linux: "linux",
  ios: "apple",
  "mac os": "apple",
  "chrome os": "googlechrome",
};

export function DirectIcon({ size = 14 }: { size?: number }) {
  return <MousePointer2 size={size} strokeWidth={1.75} aria-hidden="true" />;
}

export function referrerIcon(domain: string): string | undefined {
  const key = domain.toLowerCase();
  for (const [pattern, slug] of REFERRER_RULES) {
    if (pattern.test(key)) return slug;
  }
  return undefined;
}

export function browserIcon(browser: string): string | undefined {
  const key = browser.toLowerCase();
  if (key === "unknown") return "unknown";
  return BROWSERS[key];
}

export function osIcon(os: string): string | undefined {
  const key = os.toLowerCase();
  if (key === "unknown") return "unknown";
  if (key.startsWith("windows")) return "windows";
  return SYSTEMS[key];
}

/** National flags are public-domain symbols, not marks. "??" stays a badge. */
export function CountryIcon({ code, size = 14 }: { code: string; size?: number }) {
  if (code === "??") return <BrandIcon name="unknown" size={size} />;
  const Flag = (FLAGS as Record<string, React.ComponentType<{ className?: string }>>)[
    code.toUpperCase()
  ];
  if (!Flag) return <BrandIcon name="unknown" size={size} />;
  return (
    <span
      className="inline-flex select-none overflow-hidden rounded-[2px]"
      style={{ width: size, height: size }}
    >
      <Flag className="h-full w-full object-cover" />
    </span>
  );
}

/** Drawn at its real aspect ratio, fitted in the icon box. Never guesses a
 *  device class from two numbers. */
export function ScreenIcon({ value, size = 14 }: { value: string; size?: number }) {
  if (value === "unknown") return <BrandIcon name="unknown" size={size} />;
  const match = /^(\d+)x(\d+)$/.exec(value);
  if (!match) return <span style={{ width: size, height: size }} className="inline-block" />;
  const w = Number(match[1]);
  const h = Number(match[2]);
  const scale = Math.max(w, h);
  const width = Math.max(3, Math.round((w / scale) * size));
  const height = Math.max(3, Math.round((h / scale) * size));
  return (
    <span className="inline-flex select-none items-center justify-center" style={{ width: size, height: size }}>
      <span className="rounded-[1px] border border-current" style={{ width, height }} />
    </span>
  );
}

const DEVICES: Record<string, LucideIcon> = {
  mobile: Smartphone,
  laptop: Laptop,
  desktop: Monitor,
  tablet: Tablet,
};

export function DeviceIcon({ device, size = 14 }: { device: string; size?: number }) {
  const Icon = DEVICES[device.toLowerCase()];
  if (!Icon) return <span style={{ width: size, height: size }} className="inline-block" />;
  return <Icon size={size} strokeWidth={1.75} aria-hidden="true" />;
}

export function BrandIcon({ name, size = 14 }: { name?: string; size?: number }) {
  const path = name ? ICON_PATHS[name] : undefined;
  if (!path) {
    const badge = name ? BADGES[name] : undefined;
    if (badge) {
      return (
        <span
          className="inline-flex items-center justify-center rounded-[3px] font-bold leading-none select-none"
          style={{
            width: size,
            height: size,
            background: badge.colour,
            color: inkOn(badge.colour),
            fontSize: Math.round(size * 0.62),
          }}
          aria-hidden="true"
        >
          {badge.letter}
        </span>
      );
    }
    return <span style={{ width: size, height: size }} className="inline-block" />;
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={COLOURS[name!] ?? "currentColor"}
      role="img"
      aria-hidden="true"
      className="inline-block select-none"
    >
      <path d={path} />
    </svg>
  );
}
