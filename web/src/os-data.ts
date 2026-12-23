import { markImage, type Mark } from "./brand-mark";
import androidLogo from "./assets/os/android.svg";
import appleLogo from "./assets/os/apple.svg";
import chromeLogo from "./assets/os/chrome.svg";
import linuxLogo from "./assets/os/linux.svg";
import macosLogo from "./assets/os/macos.png";
import windowsLogo from "./assets/os/windows.svg";
import windows7Logo from "./assets/os/windows7.svg";
import windows8Logo from "./assets/os/windows8.svg";

/**
 * OS values are user-agent strings too. The raw value is the key; this table
 * defines the label and the mark the reader sees.
 *
 * Marks come from SVG Logos (CC0); the marks remain the property of their
 * owners and are used only to identify the named platform.
 */

type OsMeaning = { label: string; mark: Mark };

const WINDOWS: OsMeaning = { label: "Windows", mark: markImage(windowsLogo) };

const OS: Record<string, OsMeaning> = {
  android: { label: "Android", mark: markImage(androidLogo) },
  "android os": { label: "Android", mark: markImage(androidLogo) },
  windows: WINDOWS,
  // Windows 11 still reports "Windows NT 10.0", so the parser cannot separate
  // it from Windows 10. Umami labels the same value "Windows 10/11".
  "windows 10": { label: "Windows 10/11", mark: markImage(windowsLogo) },
  // Version-specific marks keep historical rows accurate; Windows 10/11 uses
  // the current flag above, so a future version does not rewrite this one.
  "windows 7": { label: "Windows 7", mark: markImage(windows7Logo) },
  "windows 8": { label: "Windows 8", mark: markImage(windows8Logo) },
  "windows 8.1": { label: "Windows 8.1", mark: markImage(windows8Logo) },
  linux: { label: "Linux", mark: markImage(linuxLogo) },
  ios: { label: "iOS", mark: markImage(appleLogo, 0.85) },
  // The Finder PNG has transparent padding; scale it up so the visible tile
  // matches the other marks.
  "mac os": { label: "macOS", mark: markImage(macosLogo, 1.15) },
  macos: { label: "macOS", mark: markImage(macosLogo, 1.15) },
  "chrome os": { label: "ChromeOS", mark: markImage(chromeLogo) },
  unknown: { label: "Unknown", mark: { kind: "unknown" } },
};

export function osMeaning(value: string | null | undefined): OsMeaning | undefined {
  if (!value) return undefined;
  const key = value.toLowerCase();
  // New Windows versions share the flag; keep the version in the label.
  return OS[key] ?? (key.startsWith("windows") ? WINDOWS : undefined);
}

/** The meaning shown to the reader; the raw token is kept for queries. */
export function osLabel(value: string | null | undefined): string {
  if (!value) return "Unknown";
  return OS[value.toLowerCase()]?.label ?? value;
}
