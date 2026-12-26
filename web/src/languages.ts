/**
 * Umami stores BCP 47 language tags such as "en-US" or "pt-BR". Show the
 * reader-facing name; the raw tag stays the filter key. Intl.DisplayNames is
 * built in, so this needs no asset or extra dependency.
 */

let languageNames: Intl.DisplayNames | undefined;
try {
  languageNames = new Intl.DisplayNames(["en"], { type: "language" });
} catch {
  languageNames = undefined;
}

export function languageLabel(value: string | null | undefined): string {
  if (!value || value.toLowerCase() === "unknown") return "Unknown";
  const normalized = value.replace(/_/g, "-");
  const at = normalized.indexOf("@");
  const tag = at >= 0 ? normalized.slice(0, at) : normalized;
  const modifier = at >= 0 ? normalized.slice(at + 1) : "";
  try {
    const label = languageNames?.of(tag) ?? value;
    return modifier ? `${label} (${modifier})` : label;
  } catch {
    return value;
  }
}
