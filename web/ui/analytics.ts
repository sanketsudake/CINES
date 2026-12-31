import { button, element } from "./dialog";
import type { LocalGame } from "./games";
import { levels } from "./opponent";
import { native } from "./platform";
import type { State } from "../shared/protocol";

import {
  site,
  metrics,
  blocked,
  source,
  limits,
  type EventData,
  type EventName,
  type Fields,
} from "./measurement";
const choice = "cines.analytics.v1";
let frame: HTMLIFrameElement | undefined;
let ready = false;
let queued: EventData[] = [];
let boardMs = 0;
let boardFailed = false;

function preference() {
  try {
    return localStorage.getItem(choice);
  } catch {
    return "no";
  }
}
function send(event: EventData) {
  if (!frame || !navigator.onLine || blocked() || preference() !== "yes")
    return;
  if (ready) frame.contentWindow?.postMessage(event, metrics);
  else if (queued.length < 16) queued.push(event);
}
export function track(name: EventName, fields: Fields = {}) {
  // Optional measurement must never affect play, storage or a room decision.
  try {
    send({ name, fields });
  } catch {}
}
function activate() {
  if (frame || blocked() || !navigator.onLine || preference() !== "yes") return;
  const node = document.createElement("iframe");
  node.sandbox.add("allow-scripts", "allow-same-origin");
  node.hidden = true;
  node.title = "Optional analytics";
  node.referrerPolicy = "no-referrer";
  node.onload = () => {
    if (node !== frame || ready || blocked() || preference() !== "yes") return;
    node.contentWindow?.postMessage(
      { allow: true, referrer: source(document.referrer) },
      metrics,
    );
    ready = true;
    queued.splice(0).forEach(send);
  };
  node.src = metrics + "/";
  frame = node;
  document.body.append(node);
  if (boardMs) track("board_ready", { board_ms: boardMs });
  if (boardFailed) track("board_error");
}
function disable() {
  const node = frame;
  if (node && ready) {
    node.contentWindow?.postMessage({ allow: false }, metrics);
    setTimeout(() => node.remove(), 200);
  } else node?.remove();
  frame = undefined;
  ready = false;
  queued = [];
}
declare const ANALYTICS_ENABLED: boolean;
export function initAnalytics() {
  if (native || location.origin !== site || !ANALYTICS_ENABLED || blocked())
    return;
  const panel = element("privacy");
  const edit = button("analyticsSettings");
  edit.hidden = false;
  const update = () => {
    const saved = preference();
    panel.hidden = saved === "yes" || saved === "no";
    edit.textContent = saved === "yes" ? "Analytics on" : "Analytics off";
    edit.setAttribute("aria-expanded", String(!panel.hidden));
    if (saved === "yes") activate();
    else disable();
  };
  const choose = (value: string) => {
    try {
      localStorage.setItem(choice, value);
    } catch {
      disable();
      panel.hidden = true;
      edit.setAttribute("aria-expanded", "false");
      edit.textContent = "Analytics unavailable";
      edit.disabled = true;
      return;
    }
    update();
    edit.focus({ preventScroll: true });
  };
  button("allowAnalytics").onclick = () => choose("yes");
  button("declineAnalytics").onclick = () => choose("no");
  edit.onclick = () => {
    panel.hidden = !panel.hidden;
    edit.setAttribute("aria-expanded", String(!panel.hidden));
    if (!panel.hidden) button("allowAnalytics").focus();
  };
  window.addEventListener("storage", (e) => {
    if (!e.key || e.key === choice) update();
  });
  window.addEventListener("pageshow", update);
  window.addEventListener("online", activate);
  update();
}

export function boardLoaded(ok: boolean) {
  if (!ok) {
    boardFailed = true;
    track("board_error");
    return;
  }
  boardMs = Math.min(
    limits.board_ms,
    Math.max(1, Math.round(performance.now())),
  );
  track("board_ready", { board_ms: boardMs });
}
export function opponentFields(opponent: LocalGame["opponent"]): Fields {
  return opponent
    ? {
        game_mode: "computer",
        difficulty: levels[opponent.level],
        engine: opponent.stockfish ? "stockfish" : "built_in",
      }
    : { game_mode: "shared" };
}
export function localProgress(game: LocalGame, humanMove = false) {
  if (!frame || game.study || game.fen) return;
  const opponent = game.opponent;
  const fields = opponentFields(opponent);
  if (
    humanMove &&
    !game.measured &&
    game.moves.length === (opponent?.humanWhite === false ? 2 : 1)
  ) {
    game.measured = { start: Date.now() };
    track("game_start", fields);
  }
  const stamp = game.measured;
  if (
    !stamp ||
    stamp.finished ||
    !Number.isSafeInteger(stamp.start) ||
    game.result === "*"
  )
    return;
  stamp.finished = true;
  const whiteWon = game.result === "1-0";
  const outcome =
    game.result === "1/2-1/2"
      ? "draw"
      : opponent
        ? whiteWon === opponent.humanWhite
          ? "win"
          : "loss"
        : whiteWon
          ? "white"
          : "black";
  track("game_complete", {
    ...fields,
    outcome,
    duration_sec: Math.max(
      0,
      Math.min(
        limits.duration_sec,
        Math.round((Date.now() - stamp.start) / 1000),
      ),
    ),
  });
}

// Player participation for GA. Authoritative room counts live on the server.
export function participation(state: State, previous?: State) {
  const fields = { game_mode: "private" } as const;
  if (!previous && state.phase === "waiting")
    track(state.assignment ? "room_joined" : "room_created", fields);
  if (previous && previous.game !== state.game) track("rematch", fields);
  if (state.phase !== previous?.phase) {
    if (state.phase === "live") track("private_start", fields);
    if (state.phase === "final")
      track(
        state.reason === "aborted" ? "private_aborted" : "private_complete",
        fields,
      );
  }
}
