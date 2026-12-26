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
  const tag = value.replace(/_/g, "-");
  try {
    return languageNames?.of(tag) ?? value;
  } catch {
    return value;
  }
}
