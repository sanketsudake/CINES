import { Board, piece } from "./board";
import { Rules } from "../shared/rules";
import { hex, id, maxMoves, type Seat } from "../shared/protocol";
import { Session, parseInvite, profile, site } from "./session";
import { native, feedback, exportPgn, lifecycle, share } from "./platform";
declare const RANKED: boolean;
const element = (id: string) => document.getElementById(id)!;
const button = (id: string) => element(id) as HTMLButtonElement;
const sheet = element("sheet") as HTMLDialogElement;
const options = element("options");
const status = element("status");
const alertUser = (message: string) => {
  element("notice").textContent = message;
};
const saved = "cines.game.v1";
let rules: Rules, board: Board;
let local: string[] = [],
  flipped = false,
  offer = false,
  playerKey = "";
let session: Session | undefined;
let current = "";
let promotion = "";
const close = () => {
  sheet.close();
  options.replaceChildren();
  promotion = "";
};
function dialog(title: string, text = "") {
  close();
  element("title").textContent = title;
  if (text) {
    const p = document.createElement("p");
    p.textContent = text;
    options.append(p);
  }
  sheet.showModal();
}
function action(
  text: string,
  run: () => void,
  kind = "",
  parent: HTMLElement = options,
) {
  const b = document.createElement("button");
  b.textContent = text;
  b.className = kind;
  b.onclick = run;
  parent.append(b);
  return b;
}
function input(label: string, value = "", readonly = false) {
  const title = document.createElement("label");
  title.textContent = label;
  const t = document.createElement("textarea");
  t.value = value;
  t.readOnly = readonly;
  t.autocomplete = "off";
  t.spellcheck = false;
  t.autocapitalize = "off";
  t.onfocus = () => {
    if (readonly) t.select();
  };
  title.append(t);
  options.append(title);
  return t;
}
function select(label: string, values: string[]) {
  const title = document.createElement("label");
  title.textContent = label;
  const select = document.createElement("select");
  for (const value of values) select.append(new Option(value));
  title.append(select);
  options.append(title);
  return select;
}
function confirmAction(
  title: string,
  description: string,
  label: string,
  accept: () => void,
) {
  dialog(title, description);
  action("Keep playing", close);
  action(
    label,
    () => {
      close();
      accept();
    },
    "danger",
  );
}
function store() {
  try {
    localStorage.setItem(saved, JSON.stringify(local));
  } catch {
    alertUser("Storage unavailable. Save a PGN before closing.");
  }
}
function leave() {
  session?.stop(true);
  session = undefined;
  flipped = offer = false;
  current = "";
  close();
  rules.load(local);
  render();
}
function start(setup: (s: Session) => void) {
  close();
  alertUser("");
  const s = (session = new Session(rules, render));
  flipped = offer = false;
  rules.load([]);
  setup(s);
  render();
}
function online() {
  if (session) {
    leavePrompt();
    return;
  }
  dialog(
    "Play online",
    "Private rooms use " +
      new URL(site).host +
      ". Keep this window open during play. Your local game stays on this device.",
  );
  action("Invite a friend", create, "primary");
  action("Join with invitation", () => join());
  if (RANKED) action("Rated game", ranked);
}
function create() {
  dialog("Invite a friend");
  const side = select("Your pieces", ["White", "Black", "Random"]);
  const control = select("Time per player", [
    "No clock",
    "5 minutes + 3 seconds",
    "10 minutes",
    "15 minutes + 10 seconds",
  ]);
  action(
    "Create room",
    () => {
      const white: Seat = (
        side.selectedIndex === 2
          ? crypto.getRandomValues(new Uint8Array(1))[0] % 2
          : side.selectedIndex
      )
        ? "guest"
        : "creator";
      const [seconds, increment] = [
        [0, 0],
        [300, 3],
        [600, 0],
        [900, 10],
      ][control.selectedIndex];
      start((s) => s.create(white, seconds, increment));
    },
    "primary",
  );
}
function invitation() {
  const value = session?.card;
  if (!value) return;
  dialog(
    "Share invitation",
    "Send this single-use code privately. Compare the pairing code before you both start.",
  );
  input("Invitation", value, true);
  action(
    "Share invitation",
    async () => {
      try {
        alertUser(await share(value));
        close();
      } catch {
        options.querySelector("textarea")?.select();
      }
    },
    "primary",
  );
}
function join() {
  dialog(
    "Join a friend",
    "Only invitations for " + new URL(site).host + " work here.",
  );
  const t = input("Paste invitation");
  action(
    "Join room",
    () => {
      const card = parseInvite(t.value);
      if (!card) {
        t.setCustomValidity("Check the complete invitation and server.");
        t.reportValidity();
        return;
      }
      start((s) => s.join(card));
    },
    "primary",
  );
  t.oninput = () => t.setCustomValidity("");
  t.focus();
}
function ranked() {
  dialog(
    "Rated game",
    "Play 5 + 3 with a random colour. Your private player key gives access to your rating. Save it in a password manager. This app forgets it when closed.",
  );
  const field = input("Player key", playerKey);
  field.maxLength = 64;
  const message = document.createElement("p");
  message.role = "status";
  options.append(message);
  action("Generate a new key", () => {
    field.value = id(32);
    field.select();
    message.textContent = "New player · 1200 Elo";
  });
  const check = () => {
    const key = field.value.trim();
    if (!hex(key, 64)) {
      message.textContent = "Generate a key or enter your saved key.";
      return;
    }
    playerKey = key;
    return key;
  };
  action("View rating", async () => {
    const key = check();
    if (!key) return;
    try {
      const r = await profile(key);
      message.textContent = r.elo + " Elo · " + r.games + " games";
    } catch {
      message.textContent = "Rating unavailable.";
    }
  });
  action(
    "Find opponent",
    () => {
      const key = check();
      if (key) start((s) => s.queue(key));
    },
    "primary",
  );
}
function leavePrompt() {
  const s = session?.state;
  if (!session || session.ended || !s || s.phase === "final") {
    leave();
    return;
  }
  if (s.phase === "waiting" && session.ready) {
    session.submit("cancel");
    return;
  }
  confirmAction(
    "Leave the room?",
    "You will lose your seat. " +
      (s.initialMs ? "The clock will continue. " : "") +
      "You can resign on your turn.",
    "Leave room",
    leave,
  );
}
function move(choices: string[]) {
  const play = (uci: string) => {
    close();
    if (session) {
      if (session.canPlay) session.submit("move", uci, offer);
      offer = false;
      return;
    }
    if (rules.load([...local, uci])) {
      local.push(uci);
      feedback();
      store();
      render();
    }
  };
  if (choices.length === 1) {
    play(choices[0]);
    return;
  }
  dialog("Promote pawn");
  promotion = current;
  const row = document.createElement("div");
  row.className = "row";
  options.append(row);
  for (const move of choices) {
    const b = action("", () => play(move), "", row);
    b.setAttribute(
      "aria-label",
      (
        { q: "Queen", b: "Bishop", n: "Knight", r: "Rook" } as Record<
          string,
          string
        >
      )[move[4]],
    );
    b.append(piece(rules.san.length % 2 ? move[4] : move[4].toUpperCase()));
  }
}
let clockTimer = 0;
function scheduleClocks() {
  clearInterval(clockTimer);
  clocks();
  const s = session?.state;
  if (s?.phase === "live" && s.initialMs && !document.hidden)
    clockTimer = window.setInterval(clocks, 250);
}
function clocks() {
  for (const [key, white] of [
    ["top", flipped],
    ["bottom", !flipped],
  ] as const) {
    const t = element(key).querySelector("time")!;
    const label = session?.time(white) ?? "";
    if (t.textContent !== label) t.textContent = label;
  }
}
function score() {
  const list = element("score");
  const atBottom = list.scrollHeight - list.clientHeight - list.scrollTop < 16;
  const moves = rules.san;
  let i = 0;
  for (; i < moves.length; i += 2) {
    let row = list.children[i / 2];
    const key = moves[i] + " " + (moves[i + 1] ?? "");
    if (row?.getAttribute("data-moves") === key) continue;
    if (!row) {
      row = document.createElement("div");
      list.append(row);
    }
    row.setAttribute("data-moves", key);
    row.replaceChildren();
    for (const label of [
      String(i / 2 + 1) + ".",
      moves[i],
      moves[i + 1],
    ].filter(Boolean)) {
      const span = document.createElement("span");
      span.textContent = label;
      row.append(span);
    }
  }
  while (list.children.length > i / 2) list.lastElementChild?.remove();
  if (atBottom) list.scrollTop = list.scrollHeight;
}
function render() {
  const net = session,
    s = net?.state;
  const moves = net ? (s?.moves ?? []) : local;
  const rev = (s?.game ?? "local") + "-" + moves.length;
  if (promotion && (promotion !== rev || (net && !net.canPlay))) close();
  if (s && current.split("-")[0] !== s.game) flipped = s.white !== net?.seat;
  if (s && current !== rev && moves.length) feedback();
  current = rev;
  const white = moves.length % 2 === 0,
    mine = s?.white === net?.seat;
  const result = s?.result ?? rules.result;
  const ended = result !== "*" || s?.phase === "final" || s?.phase === "closed";
  const localTurn = (white ? "White" : "Black") + " to move";
  const check = rules.check ? " · Check" : "";
  let title = localTurn + check,
    details = "";
  const area = element("actions");
  area.replaceChildren();
  const control = (text: string, run: () => void, kind = "") =>
    action(text, run, kind, area);
  if (net) {
    title = net.message || "Connecting…";
    if (s && net.ready) {
      if (s.phase === "waiting") {
        if (!s.assignment) {
          title = "Waiting for a friend";
          details = "Share your invitation. This room expires in 10 minutes.";
          control("Share invitation", invitation, "primary");
        } else {
          const ready = s.ready.includes(net.seat!);
          title = ready
            ? "Waiting for opponent"
            : "Play as " + (mine ? "White" : "Black");
          const time = s.initialMs
            ? s.initialMs / 60000 + " + " + s.incrementMs / 1000
            : "No clock";
          details =
            time +
            (net.ranked
              ? " · Rated"
              : " · Compare code " + s.assignment.slice(0, 8).toUpperCase());
          if (!ready) control("Ready", () => net.submit("ready"), "primary");
        }
      } else if (s.phase === "live") {
        title = (net.canPlay ? "Your turn" : "Opponent’s turn") + check;
        if (net.canPlay) {
          if (s.offers.at(-1) === s.rev)
            control("Accept draw", () => net.submit("accept"), "primary");
          control(offer ? "Cancel offer" : "Offer draw", () => {
            offer = !offer;
            render();
          });
          if (offer) details = "Your next move will offer a draw.";
          control(
            "Resign",
            () =>
              confirmAction(
                "Resign game?",
                "Your opponent will win.",
                "Resign",
                () => net.submit("resign"),
              ),
            "danger",
          );
        }
      } else if (s.phase === "final" && s.reason !== "aborted" && !net.ranked) {
        if (!s.votes.includes(net.seat!))
          control("Rematch", () => net.submit("rematch"), "primary");
        else details = "Waiting for a rematch.";
      }
    }
    if (net.pending && !net.message) title = "Confirming…";
    if (net.ended || s?.phase === "final") control("Local board", leave);
    else if (!s) control(net.ranked ? "Stop search" : "Cancel", leave);
  }
  if (ended) {
    title =
      result === "1-0"
        ? "White wins"
        : result === "0-1"
          ? "Black wins"
          : result === "1/2-1/2"
            ? "Draw"
            : s?.phase === "closed"
              ? "Room closed"
              : "Game stopped";
    const reason =
      s?.reason === "flag"
        ? "Time expired"
        : s?.reason === "resign"
          ? "Resignation"
          : s?.reason === "accepted"
            ? "Draw agreed"
            : rules.check && result !== "*"
              ? "Checkmate"
              : "";
    details = [reason, details].filter(Boolean).join(" · ");
  }
  if (status.textContent !== title) status.textContent = title;
  const away = net && !net.ended && s && !ended && net.opponent !== "online";
  const presence = away
    ? (net.opponent === "left"
        ? "Opponent left the room."
        : "Opponent disconnected. They may reconnect.") +
      (s.phase === "live" && s.initialMs ? " The clock is still running." : "")
    : "";
  if (element("presence").textContent !== presence)
    element("presence").textContent = presence;
  element("details").textContent = details;
  element("mode").textContent = net
    ? net.ranked
      ? "Rated · 5 + 3"
      : "Private room"
    : "Pass and play";
  button("online").lastChild!.textContent = net
    ? " Leave room"
    : " Play online";
  button("online").disabled = false;
  button("new").hidden = !!net;
  button("undo").hidden = !!net;
  button("undo").disabled = !local.length;
  button("export").disabled = net ? s?.phase !== "final" : !local.length;
  for (const [key, color] of [
    ["top", flipped],
    ["bottom", !flipped],
  ] as const) {
    const el = element(key);
    el.className =
      "player" +
      (color ? " white" : "") +
      (color === white && !ended && (!net || s?.phase === "live")
        ? " active"
        : "");
    const label = el.querySelector("strong")!;
    label.textContent =
      (color ? "White" : "Black") + (s && color === mine ? " · You" : "");
    if (away && color !== mine) {
      label.textContent +=
        net.opponent === "left" ? " · Left" : " · Disconnected";
      el.classList.add("absent");
    }
  }
  board.update(
    rules,
    flipped,
    moves.at(-1) ?? "",
    net ? !!net.canPlay : !ended && local.length < maxMoves,
  );
  score();
  scheduleClocks();
}
async function main() {
  const bytes = await fetch("/rules.wasm").then((r) => r.arrayBuffer());
  rules = new Rules(await WebAssembly.compile(bytes));
  try {
    const list = JSON.parse(localStorage.getItem(saved) ?? "[]");
    if (!Array.isArray(list) || list.length > maxMoves || !rules.load(list))
      throw Error();
    local = list;
  } catch {
    rules.load([]);
    alertUser("Could not restore the local game.");
  }
  board = new Board(element("board"), move);
  button("close").onclick = close;
  sheet.oncancel = close;
  button("online").onclick = online;
  button("new").onclick = () => {
    const reset = () => {
      local = [];
      store();
      leave();
    };
    if (local.length)
      confirmAction(
        "Start a new game?",
        "Save the current game as PGN first if you want to keep it.",
        "New game",
        reset,
      );
    else reset();
  };
  button("undo").onclick = () => {
    if (!session) {
      local.pop();
      rules.load(local);
      store();
      render();
    }
  };
  button("flip").onclick = () => {
    flipped = !flipped;
    render();
  };
  button("export").onclick = () => {
    void exportPgn(rules.pgn(session?.state?.result)).catch(() =>
      alertUser("Export cancelled."),
    );
  };
  button("help").onclick = () => {
    dialog(
      "How to play",
      "Tap a piece and then a highlighted square, or drag the piece. Use arrow keys and Enter to play with a keyboard. Press Escape to clear a selection.",
    );
    const text = document.createElement("p");
    text.textContent =
      "Pass and play saves one game on this device. Save PGN to keep a copy. For private play, share a code and confirm both seats. Keep the app open to reconnect. Clocks continue while you are away.";
    options.append(text);
    if (!native) {
      const p = document.createElement("p");
      p.textContent =
        "To install, select Add to Home Screen or Install in your browser menu.";
      options.append(p);
    }
  };
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    button("install").hidden = false;
    button("install").onclick = () => {
      void (e as Event & { prompt: () => Promise<void> }).prompt();
      button("install").hidden = true;
    };
  });
  lifecycle(
    () => session?.refresh(),
    () => {
      if (!sheet.open) return false;
      close();
      return true;
    },
  );
  document.addEventListener("visibilitychange", scheduleClocks);
  render();
}
main().catch(() => {
  status.textContent = "Board unavailable";
  element("details").textContent =
    "Reconnect and reload the page to install the chess rules.";
});
