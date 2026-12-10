/**
 * Country values are ISO 3166-1 alpha-2 codes. Display the reader-facing name;
 * the raw code stays the filter key. Intl.DisplayNames is built in, so this
 * needs no asset or extra dependency.
 */

let regionNames: Intl.DisplayNames | undefined;
try {
  regionNames = new Intl.DisplayNames(["en"], { type: "region" });
} catch {
  regionNames = undefined;
}

export function countryLabel(code: string | null | undefined): string {
  if (!code || code === "??") return "Unknown";
  const upper = code.toUpperCase();
  try {
    return regionNames?.of(upper) ?? upper;
  } catch {
    return upper;
  }
}
