import { DirectIcon } from "./brands";
import ayugramLogo from "./assets/referrer/ayugram.png";
import baiduLogo from "./assets/referrer/baidu.svg";
import bingLogo from "./assets/referrer/bing.svg";
import braveLogo from "./assets/referrer/brave.svg";
import doubaoLogo from "./assets/referrer/doubao.png";
import duckduckgoLogo from "./assets/referrer/duckduckgo.svg";
import ecosiaLogo from "./assets/referrer/ecosia.svg";
import exteragramLogo from "./assets/referrer/exteragram.png";
import facebookLogo from "./assets/referrer/facebook.svg";
import fDroidLogo from "./assets/referrer/fdroid.png";
import githubLogo from "./assets/referrer/github.svg";
import googleLogo from "./assets/referrer/google.svg";
import kagiLogo from "./assets/referrer/kagi.svg";
import mastodonLogo from "./assets/referrer/mastodon.svg";
import murenaLogo from "./assets/referrer/murena.png";
import oceanheroLogo from "./assets/referrer/oceanhero.png";
import openaiLogo from "./assets/referrer/openai.svg";
import perplexityLogo from "./assets/referrer/perplexity.svg";
import qwantLogo from "./assets/referrer/qwant.svg";
import scribliLogo from "./assets/referrer/scribli.png";
import startpageLogo from "./assets/referrer/startpage.png";
import telegramLogo from "./assets/referrer/telegram.svg";
import vkLogo from "./assets/referrer/vk.svg";
import xLogo from "./assets/referrer/x.svg";
import yahooLogo from "./assets/referrer/yahoo.svg";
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
  baidu: { src: baiduLogo },
  bing: { src: bingLogo, scale: 0.8 },
  brave: { src: braveLogo },
  doubao: { src: doubaoLogo },
  duckduckgo: { src: duckduckgoLogo },
  ecosia: { src: ecosiaLogo },
  exteragram: { src: exteragramLogo },
  facebook: { src: facebookLogo },
  fdroid: { src: fDroidLogo },
  github: { src: githubLogo },
  google: { src: googleLogo },
  kagi: { src: kagiLogo },
  mastodon: { src: mastodonLogo },
  murena: { src: murenaLogo },
  oceanhero: { src: oceanheroLogo },
  openai: { src: openaiLogo },
  perplexity: { src: perplexityLogo },
  qwant: { src: qwantLogo },
  scribli: { src: scribliLogo },
  startpage: { src: startpageLogo },
  telegram: { src: telegramLogo },
  vk: { src: vkLogo },
  x: { src: xLogo },
  yahoo: { src: yahooLogo },
  yandex: { src: yandexLogo },
};

const RULES: [RegExp, string][] = [
  [/duckduckgo/, "duckduckgo"],
  [/ecosia/, "ecosia"],
  [/oceanhero/, "oceanhero"],
  [/google/, "google"],
  [/kagi/, "kagi"],
  [/startpage/, "startpage"],
  [/yahoo/, "yahoo"],
  [/baidu/, "baidu"],
  [/ayugram/, "ayugram"],
  [/exteragram/, "exteragram"],
  [/telegram|t\.me/, "telegram"],
  [/facebook/, "facebook"],
  [/(^|\.)vk\.(com|ru|me)(\.|$)/, "vk"],
  [/brave/, "brave"],
  [/bing/, "bing"],
  [/yandex/, "yandex"],
  [/perplexity/, "perplexity"],
  [/chatgpt|openai/, "openai"],
  [/doubao/, "doubao"],
  [/scribli|scrib\.li/, "scribli"],
  [/f-droid|fdroid/, "fdroid"],
  // Anchor these: `t.co` must not match the `t.co` inside `qwant.com`.
  [/twitter|(^|\.)x\.com(\.|$)|(^|\.)t\.co$/, "x"],
  [/murena\.qwant\.com$/, "murena"],
  [/qwant/, "qwant"],
  [/(^|\.)github\.com(\.|$)/, "github"],
  [/(^|\.)mastodon\.social(\.|$)/, "mastodon"],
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
