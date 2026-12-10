import { DirectIcon } from "./brands";
import ayugramLogo from "./assets/referrer/ayugram.png";
import bingLogo from "./assets/referrer/bing.svg";
import braveLogo from "./assets/referrer/brave.svg";
import duckduckgoLogo from "./assets/referrer/duckduckgo.svg";
import ecosiaLogo from "./assets/referrer/ecosia.svg";
import exteragramLogo from "./assets/referrer/exteragram.png";
import googleLogo from "./assets/referrer/google.svg";
import openaiLogo from "./assets/referrer/openai.svg";
import perplexityLogo from "./assets/referrer/perplexity.svg";
import qwantLogo from "./assets/referrer/qwant.svg";
import telegramLogo from "./assets/referrer/telegram.svg";
import xLogo from "./assets/referrer/x.svg";
import yandexLogo from "./assets/referrer/yandex.svg";

/**
 * Referrer labels stay the raw domain; the mark is only a recognition aid.
 * Marks come from theSVG (MIT; see assets/referrer/LICENSE). The marks remain
 * trademarks of their owners.
 */

type Mark = { src: string; scale?: number };

const MARKS: Record<string, Mark> = {
  // The Bing b is tall; scale it down so it does not dominate the square.
  ayugram: { src: ayugramLogo },
  bing: { src: bingLogo, scale: 0.8 },
  brave: { src: braveLogo },
  duckduckgo: { src: duckduckgoLogo },
  ecosia: { src: ecosiaLogo },
  exteragram: { src: exteragramLogo },
  google: { src: googleLogo },
  openai: { src: openaiLogo },
  perplexity: { src: perplexityLogo },
  qwant: { src: qwantLogo },
  telegram: { src: telegramLogo },
  x: { src: xLogo },
  yandex: { src: yandexLogo },
};

const RULES: [RegExp, string][] = [
  [/duckduckgo/, "duckduckgo"],
  [/ecosia/, "ecosia"],
  [/google/, "google"],
  [/ayugram/, "ayugram"],
  [/exteragram/, "exteragram"],
  [/telegram|t\.me/, "telegram"],
  [/brave/, "brave"],
  [/bing/, "bing"],
  [/yandex/, "yandex"],
  [/perplexity/, "perplexity"],
  [/chatgpt|openai/, "openai"],
  // Anchor these: `t.co` must not match the `t.co` inside `qwant.com`.
  [/twitter|(^|\.)x\.com(\.|$)|(^|\.)t\.co$/, "x"],
  [/qwant/, "qwant"],
];

export function ReferrerIcon({
  domain,
  size = 14,
}: {
  domain: string;
  size?: number;
}) {
  if (domain === "(direct)") return <DirectIcon size={size} />;
  const key = domain.toLowerCase();
  const name = RULES.find(([pattern]) => pattern.test(key))?.[1];
  const mark = name ? MARKS[name] : undefined;
  if (!mark) {
    return <span style={{ width: size, height: size }} className="inline-block" aria-hidden="true" />;
  }
  const side = Math.round(size * (mark.scale ?? 1));
  return (
    <img
      src={mark.src}
      width={side}
      height={side}
      alt=""
      aria-hidden="true"
      className="inline-block object-contain select-none"
    />
  );
}
