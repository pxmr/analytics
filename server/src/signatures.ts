/**
 * Explicit, deterministic signature validation.
 *
 * A signature is the session-level tuple (device, browser, os, screen).
 * Validation never filters rows or changes counts: it only records which
 * named rules fired. "coherent" means no rule fired, not "human".
 */

export type SignatureIssue = {
  rule: string;
  label: string;
  detail: string;
};

export type SignatureVerdict = {
  state: "coherent" | "questionable";
  issues: SignatureIssue[];
  candidates: string[];
  catalogAsOf: string;
};

export type SignatureFields = {
  device: string | null | undefined;
  browser: string | null | undefined;
  os: string | null | undefined;
  screen: string | null | undefined;
};

export const IOS_CATALOG_AS_OF = "2026-12-27";

/**
 * Apple's closed set of logical screen sizes (CSS points), including the
 * fixed Display Zoom ("Larger Text") sizes iOS reports instead of the native
 * resolution. Keys are `shorter x longer` so a landscape reading still
 * matches the device. Models sharing a size stay grouped; the tool never
 * invents a single answer.
 */
const IOS_SCREENS: Record<string, string[]> = {
  "320x480": ["iPhone / 3G / 3GS / 4 / 4S"],
  "320x568": ["iPhone 5 / 5c / 5s", "iPhone SE (1st gen)"],
  "320x693": ["iPhone with Display Zoom (Larger Text)"],
  "375x667": ["iPhone 6 / 6s / 7 / 8", "iPhone SE (2nd/3rd gen)"],
  "414x736": ["iPhone 6 Plus / 6s Plus / 7 Plus / 8 Plus"],
  "375x812": ["iPhone X / XS / 11 Pro", "iPhone 12 mini / 13 mini"],
  "414x896": ["iPhone XR / 11", "iPhone XS Max"],
  "390x844": ["iPhone 12 / 12 Pro / 13 / 13 Pro / 14", "iPhone 16e"],
  "428x926": ["iPhone 12 Pro Max / 13 Pro Max / 14 Plus"],
  "393x852": ["iPhone 14 Pro / 15 / 15 Pro", "iPhone 16"],
  "402x874": ["iPhone 16 Pro", "iPhone 17 / 17 Pro"],
  "430x932": [
    "iPhone 14 Pro Max / 15 Plus / 15 Pro Max / 16 Plus",
  ],
  "440x956": ["iPhone 16 Pro Max", "iPhone 17 Pro Max"],
  "420x912": ["iPhone Air"],
  "768x1024": [
    "iPad 1-4 / Air / Air 2",
    "iPad mini 1-5",
    "iPad Pro 9.7",
  ],
  "810x1080": ["iPad 7 / 8 / 9"],
  "820x1180": ["iPad 10", "iPad Air 4 / 5 / M2 / M3", "iPad (A16)"],
  "744x1133": ["iPad mini 6 / 7"],
  "834x1194": ["iPad Pro 11 (2018-2022)"],
  "834x1210": ["iPad Pro 11 (M4)"],
  "1024x1366": ["iPad Pro 12.9 (1-6)", "iPad Air 13"],
  "1032x1376": ["iPad Pro 13 (M4)"],
};

const IOS_ONLY_BROWSERS = new Set([
  "ios",
  "ios-webview",
  "crios",
  "fxios",
  "edge-ios",
]);
const ANDROID_ONLY_BROWSERS = new Set([
  "chromium-webview",
  "samsung",
  "miui",
  "silk",
]);

type OsFamily = "ios" | "android" | "windows" | "macos" | "linux" | "chromeos" | "other";

function osFamily(raw: string): OsFamily {
  const os = raw.trim().toLowerCase();
  if (os === "ios") return "ios";
  if (os === "android" || os.startsWith("android ")) return "android";
  if (os.startsWith("windows")) return "windows";
  if (os === "mac os" || os === "macos" || os.startsWith("mac os ")) return "macos";
  if (os === "linux" || os.startsWith("linux ")) return "linux";
  if (os === "chrome os" || os === "chromeos") return "chromeos";
  return "other";
}

const DESKTOP_OS: Set<OsFamily> = new Set(["windows", "macos", "linux", "chromeos"]);
const MOBILE_OS: Set<OsFamily> = new Set(["ios", "android"]);

function clean(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const value = raw.trim();
  if (!value || value.toLowerCase() === "unknown") return null;
  return value;
}

type ScreenSize = { width: number; height: number; key: string };

function parseScreen(raw: string): ScreenSize | null {
  const match = /^(\d+)\s*[xX]\s*(\d+)$/.exec(raw.trim());
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  const short = Math.min(width, height);
  const long = Math.max(width, height);
  return { width, height, key: `${short}x${long}` };
}

export function validateSignature(fields: SignatureFields): SignatureVerdict {
  const device = clean(fields.device);
  const browser = clean(fields.browser);
  const os = clean(fields.os);
  const screenRaw = clean(fields.screen);

  const issues: SignatureIssue[] = [];
  const add = (rule: string, label: string, detail: string) =>
    issues.push({ rule, label, detail });

  const missing: string[] = [];
  if (!device) missing.push("device");
  if (!browser) missing.push("browser");
  if (!os) missing.push("os");
  if (!screenRaw) missing.push("screen");
  if (missing.length) {
    add("field_missing", "Required field missing", `missing ${missing.join(", ")}`);
  }

  const screen = screenRaw ? parseScreen(screenRaw) : null;
  if (screenRaw && !screen) {
    add(
      "screen_invalid",
      "Screen is not a valid WxH size",
      `screen ${JSON.stringify(screenRaw)} is not positive width x height`,
    );
  }

  const family = os ? osFamily(os) : null;
  const dev = device?.toLowerCase() ?? null;

  if (family && dev) {
    if (MOBILE_OS.has(family) && (dev === "laptop" || dev === "desktop")) {
      add(
        "os_device_mismatch",
        "OS and device class disagree",
        `os=${os} is a mobile platform but device=${device}`,
      );
    }
    if (DESKTOP_OS.has(family) && (dev === "mobile" || dev === "tablet")) {
      add(
        "os_device_mismatch",
        "OS and device class disagree",
        `os=${os} is a desktop platform but device=${device}`,
      );
    }
  }

  if (family === "ios" && screen && !IOS_SCREENS[screen.key]) {
    add(
      "ios_unlisted_screen",
      "iOS screen not in known Apple resolutions",
      `screen ${screen.key} is not in the Apple device catalog (${IOS_CATALOG_AS_OF})`,
    );
  }

  if (browser && family) {
    const br = browser.toLowerCase();
    if (IOS_ONLY_BROWSERS.has(br) && family !== "ios") {
      add(
        "browser_os_mismatch",
        "Browser and OS disagree",
        `browser=${browser} is an iOS browser but os=${os}`,
      );
    } else if (br === "safari" && family !== "macos") {
      add(
        "browser_os_mismatch",
        "Browser and OS disagree",
        `browser=safari is a macOS browser but os=${os}`,
      );
    } else if (ANDROID_ONLY_BROWSERS.has(br) && family !== "android") {
      add(
        "browser_os_mismatch",
        "Browser and OS disagree",
        `browser=${browser} is an Android browser but os=${os}`,
      );
    }
  }

  if (dev && screen) {
    const short = Math.min(screen.width, screen.height);
    const long = Math.max(screen.width, screen.height);
    if (dev === "mobile" && short >= 900) {
      add(
        "mobile_large_screen",
        "Mobile device with desktop-sized screen",
        `screen ${screen.width} × ${screen.height} has both sides at least 900 CSS px`,
      );
    }
    if ((dev === "laptop" || dev === "desktop") && screen.width === screen.height) {
      add(
        "desktop_square_screen",
        "Desktop/laptop with square screen",
        `screen ${screen.width} × ${screen.height} is 1:1 on a ${device}`,
      );
    }
    if (
      (dev === "laptop" || dev === "desktop") &&
      (short < 600 || (short < 900 && long / short > 2))
    ) {
      add(
        "desktop_phone_screen",
        "Desktop/laptop with phone-like screen",
        `screen ${screen.width} × ${screen.height} is shorter than 600 CSS px or phone-tall on a ${device}`,
      );
    }
  }

  const candidates =
    family === "ios" && screen ? (IOS_SCREENS[screen.key] ?? []) : [];

  return {
    state: issues.length ? "questionable" : "coherent",
    issues,
    candidates,
    catalogAsOf: IOS_CATALOG_AS_OF,
  };
}
