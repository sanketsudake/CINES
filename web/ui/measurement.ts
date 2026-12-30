export const site = "https://playcines.ssudake.com";
export const metrics = "https://cinesmetrics.ssudake.com";
export function blocked() {
  return (
    navigator.webdriver ||
    navigator.doNotTrack === "1" ||
    ("globalPrivacyControl" in navigator &&
      navigator.globalPrivacyControl === true)
  );
}

export const events = [
  "board_ready",
  "board_error",
  "storage_error",
  "engine_error",
  "engine_fallback",
  "engine_reply",
  "game_start",
  "game_complete",
  "rematch",
  "room_created",
  "room_joined",
  "private_start",
  "private_complete",
  "private_disconnected",
  "private_resumed",
  "private_aborted",
  "private_left",
  "invite_failed",
] as const;
export type EventName = (typeof events)[number];
export const limits = {
  board_ms: 120000,
  reply_ms: 60000,
  duration_sec: 604800,
};
export type Fields = {
  game_mode?: "computer" | "shared" | "private";
  difficulty?: string;
  engine?: "stockfish" | "built_in";
  outcome?: "win" | "loss" | "draw" | "white" | "black";
  duration_sec?: number;
  board_ms?: number;
  reply_ms?: number;
};
export type EventData = { name: EventName; fields: Fields };

const sources = [
  "github.com",
  "ssudake.com",
  "google.com",
  "bing.com",
  "reddit.com",
  "chess.com",
  "lichess.org",
  "youtube.com",
  "x.com",
];
export function source(referrer: string) {
  try {
    const host = new URL(referrer).hostname.replace(/^www\./, "");
    if (sources.includes(host)) return "https://" + host + "/";
  } catch {
    /* A direct visit. */
  }
  return "";
}
