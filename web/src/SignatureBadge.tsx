import { Check, QuestionMark } from "lucide-react";
import type { SignatureVerdict } from "./api";
import { deviceLabel, screenLabel } from "./brands";
import { browserLabel } from "./browser-data";
import { osLabel } from "./os-data";

type Fields = {
  device: string | null;
  browser: string | null;
  os: string | null;
  screen: string | null;
};

export function signatureLabel(value: string) {
  return value === "off" ? "something's off" : value;
}

function describeFields(fields: Fields) {
  return [
    deviceLabel(fields.device),
    osLabel(fields.os),
    browserLabel(fields.browser),
    screenLabel(fields.screen),
  ].join(" · ");
}

export function signatureTitle(verdict: SignatureVerdict, fields: Fields) {
  const lines = [
    verdict.state === "coherent"
      ? "Signature: coherent — no contradiction rules fired"
      : "Signature: something's off",
    describeFields(fields),
  ];
  if (verdict.candidates.length) {
    lines.push(
      verdict.candidates.length === 1
        ? `possible device: ${verdict.candidates[0]}`
        : `possible devices: ${verdict.candidates.join(" or ")}`,
    );
  }
  for (const issue of verdict.issues) {
    lines.push(`• ${issue.label} [${issue.rule}] — ${issue.detail}`);
  }
  lines.push(`rules/catalog as of ${verdict.catalogAsOf}`);
  return lines.join("\n");
}

export function SignatureStatusIcon({
  state,
  size = 14,
}: {
  state: string;
  size?: number;
}) {
  const coherent = state === "coherent";
  return (
    <span
      className={`inline-flex items-center justify-center ${
        coherent ? "text-accent" : "text-muted"
      }`}
    >
      {coherent ? (
        <Check size={size} strokeWidth={1.75} aria-hidden="true" />
      ) : (
        <QuestionMark size={size} strokeWidth={1.75} aria-hidden="true" />
      )}
    </span>
  );
}

export function SignatureBadge({
  verdict,
  fields,
  size = 14,
}: {
  verdict: SignatureVerdict;
  fields: Fields;
  size?: number;
}) {
  const coherent = verdict.state === "coherent";
  const title = signatureTitle(verdict, fields);
  return (
    <span
      role="img"
      aria-label={coherent ? "signature coherent" : "signature something's off"}
      title={title}
    >
      <SignatureStatusIcon state={verdict.state} size={size} />
    </span>
  );
}
