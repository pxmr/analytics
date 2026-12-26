import { markImage, type Mark } from "./brand-mark";
import chromeLogo from "./assets/browser/chrome.svg";
import edgeLogo from "./assets/browser/edge.svg";
import firefoxLogo from "./assets/browser/firefox.svg";
import operaLogo from "./assets/browser/opera.svg";
import safariLogo from "./assets/browser/safari.svg";
import safariIosLogo from "./assets/browser/safari-ios.svg";
import samsungInternetLogo from "./assets/browser/samsung-internet.svg";
import silkLogo from "./assets/browser/silk.png";
import yandexLogo from "./assets/browser/yandex.png";
import androidLogo from "./assets/os/android.svg";
import appleLogo from "./assets/os/apple.svg";

/**
 * Umami stores the user-agent parser's raw token. That token is only a key:
 * the screen should show what it means. This table is the single place where
 * the meaning, the label and the mark are defined.
 *
 * For named browser tokens, the label describes the parser's signature, not
 * the implementation behind it. A Chromium-based browser that sends a Chrome
 * signature is stored as `chrome`, and Chrome is the correct label for it.
 *
 * Marks come from browser-logos (MIT) and SVG Logos (CC0); the marks remain
 * the property of their owners and are used only to identify the named service.
 */

type BrowserMeaning = { label: string; mark: Mark };

const BROWSERS: Record<string, BrowserMeaning> = {
  chrome: { label: "Chrome", mark: markImage(chromeLogo) },
  crios: { label: "Chrome (iOS)", mark: markImage(chromeLogo) },
  firefox: { label: "Firefox", mark: markImage(firefoxLogo) },
  fxios: { label: "Firefox (iOS)", mark: markImage(firefoxLogo) },
  safari: { label: "Safari", mark: markImage(safariLogo) },
  ios: { label: "Safari (iOS)", mark: markImage(safariIosLogo) },
  // A webview is an app's embedded browser, not a named browser product. Its
  // identity is the platform's webview component.
  "ios-webview": { label: "iOS WebView", mark: markImage(appleLogo, 0.85) },
  edge: { label: "Edge", mark: markImage(edgeLogo) },
  "edge-chromium": { label: "Edge (Chromium)", mark: markImage(edgeLogo) },
  "edge-ios": { label: "Edge (iOS)", mark: markImage(edgeLogo) },
  yandexbrowser: { label: "Yandex Browser", mark: markImage(yandexLogo) },
  opera: { label: "Opera", mark: markImage(operaLogo) },
  samsung: { label: "Samsung Internet", mark: markImage(samsungInternetLogo) },
  // Umami's `chromium-webview` key is UAParser's "Chrome WebView": Android's
  // Chromium-based system WebView, not the standalone Chromium browser.
  "chromium-webview": { label: "Android WebView", mark: markImage(androidLogo) },
  silk: { label: "Amazon Silk", mark: markImage(silkLogo) },
  unknown: { label: "Unknown", mark: { kind: "unknown" } },
};

export function browserMeaning(value: string | null | undefined): BrowserMeaning | undefined {
  if (!value) return undefined;
  return BROWSERS[value.toLowerCase()];
}

/** The meaning shown to the reader; the raw token is kept for queries. */
export function browserLabel(value: string | null | undefined): string {
  if (!value) return "Unknown";
  return browserMeaning(value)?.label ?? value;
}
