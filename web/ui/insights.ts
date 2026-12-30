// This document has no board UI. Do not load the Google tag in the game page.
import {
  site,
  metrics,
  blocked,
  source,
  events,
  limits,
  type EventData,
} from "./measurement";
declare const GA_STREAM: string;
const dimensions = {
  game_mode: ["shared", "computer", "private"],
  difficulty: ["Beginner", "Casual", "Intermediate", "Advanced"],
  engine: ["stockfish", "built_in"],
  outcome: ["win", "loss", "draw", "white", "black"],
};
const dataLayer: IArguments[] = [];
function gtag(..._args: unknown[]) {
  dataLayer.push(arguments);
}
function start(referrer: string) {
  Object.assign(window, { dataLayer, gtag });
  gtag("consent", "default", {
    analytics_storage: "granted",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
  const config = {
    send_page_view: false,
    page_location: site + "/",
    page_referrer: source(referrer),
    page_title: "CINES Chess",
    cookie_domain: "none",
    cookie_prefix: "cines",
    cookie_expires: 90 * 86400,
    cookie_flags: "SameSite=Strict;Secure",
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  };
  // Apply host-only cookie settings before tag initialization.
  gtag("set", config);
  gtag("js", new Date());
  gtag("config", GA_STREAM, config);
  gtag("event", "page_view");
  window.addEventListener("message", (event: MessageEvent<EventData>) => {
    if (
      event.origin !== site ||
      event.source !== parent ||
      !events.includes(event.data?.name) ||
      !event.data.fields ||
      !active ||
      blocked()
    )
      return;
    const safe: Record<string, string | number> = {};
    for (const [key, values] of Object.entries(dimensions)) {
      const value = event.data.fields[key as keyof typeof dimensions];
      if (typeof value === "string" && values.includes(value))
        safe[key] = value;
    }
    for (const key of ["board_ms", "reply_ms", "duration_sec"] as const) {
      const n = event.data.fields[key];
      if (
        typeof n === "number" &&
        Number.isSafeInteger(n) &&
        n >= 0 &&
        n <= limits[key]
      )
        safe[key] = n;
    }
    gtag("event", event.data.name, safe);
  });
  const script = document.createElement("script");
  script.async = true;
  script.referrerPolicy = "no-referrer";
  script.src = "https://www.googletagmanager.com/gtag/js?id=" + GA_STREAM;
  document.head.append(script);
}

let active = false;
window.addEventListener("message", (event: MessageEvent) => {
  if (
    !GA_STREAM ||
    parent === window ||
    location.origin !== metrics ||
    location.pathname !== "/" ||
    location.search ||
    location.hash ||
    event.origin !== site ||
    event.source !== parent
  )
    return;
  if (event.data?.allow === false) {
    active = false;
    Object.assign(window, { ["ga-disable-" + GA_STREAM]: true });
    for (const key of ["cines_ga", "cines_ga_" + GA_STREAM.slice(2)])
      document.cookie = key + "=; Max-Age=0; Path=/; Secure; SameSite=Strict";
  } else if (event.data?.allow === true && !active && !blocked()) {
    active = true;
    start(event.data.referrer);
  }
});
