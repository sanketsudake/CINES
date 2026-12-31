import {
  action,
  alertUser,
  button,
  close,
  confirmAction,
  copyText,
  dialog,
  element,
  input,
  options,
  select,
  sheet,
} from "./dialog";
import { timePicker, formatTime, LocalTimer, type Control } from "./clock";
import {
  initAnalytics,
  boardLoaded,
  track,
  localProgress,
  opponentFields,
} from "./analytics";
import { limits } from "./measurement";
import { openings, puzzles } from "./practice";
import { analyse } from "./analysis";
import { preferences } from "./preferences";
import { Marks } from "./marks";
import { historyDialog } from "./recent";
import { rulesUrl } from "./assets";
import { chooseSide, chooseLevel } from "./setup";
import { Board, piece, pieces } from "./board";
import { bindReplay, score } from "./score";
import { showCaptures } from "./captures";
import { Rules } from "../shared/rules";
import { hex, id, maxMoves, type Seat } from "../shared/protocol";
import { Session, profile } from "./session";
import { parseInvite, takeInvitation, site } from "./invitations";
import {
  Search,
  levels,
  defaultOpponent,
  preferStockfish,
  rememberEngine,
} from "./opponent";
import { editor, grid, positionEditor } from "./study";
import {
  newGame,
  outcome,
  restore,
  save,
  whiteTurn,
  recordPgn,
  type LocalGame,
} from "./games";
import {
  native,
  canShare,
  feedback,
  exportPgn,
  lifecycle,
  share,
} from "./platform";
declare const RANKED: boolean;
const status = element("status");
let game = newGame(defaultOpponent());
let marks: Marks;
let module: WebAssembly.Module;
let rules: Rules, board: Board;
let flipped = false,
  offer = false,
  playerKey = "";
const search = new Search();
let session: Session | undefined;
let current = "";
let unsaved = false;
let engineNotice = "";
function fallback() {
  track("engine_fallback");
  if (game.opponent) game.opponent.stockfish = false;
  engineNotice = "Stockfish unavailable. Using the built-in engine.";
}
let reviewing: number | undefined;
let hint = "";
const undone: string[][] = [];
const timer = new LocalTimer();
const timed = () => !session && !!game.clock && game.result === "*";
function expired() {
  if (!timed() || !timer.tick(whiteTurn(game))) return false;
  timer.stop();
  cancelAnalysis();
  game.finish = "flag";
  close();
  store();
  render();
  return true;
}
function pauseClock() {
  if (timed() && !expired()) store();
  timer.stop();
}
function visibility() {
  if (session || !timed()) {
    scheduleClocks();
    return;
  }
  if (document.hidden) {
    pauseClock();
    cancelAnalysis();
    clearInterval(clockTimer);
  } else render();
}

function cancelAnalysis() {
  search.cancel();
  hint = "";
}

function review(ply?: number) {
  if (session || timed() || !rules.showPosition(ply ?? game.moves.length))
    return;
  cancelAnalysis();
  const entering = reviewing === undefined;
  reviewing = ply;
  render();
  // On a phone the move list may be a full screen below the position.
  if (entering && element("table").getBoundingClientRect().top < 0)
    element("table").scrollIntoView({ block: "nearest" });
}

function takeBack(redo: boolean) {
  if (
    session ||
    game.study ||
    game.clock ||
    reviewing !== undefined ||
    game.finish
  )
    return;
  if (redo) {
    const turn = undone.pop();
    if (!turn) return;
    game.moves.push(...turn);
  } else {
    if (button("undo").disabled) return;
    const pair = game.opponent && game.opponent.humanWhite === whiteTurn(game);
    undone.push(game.moves.splice(pair ? -2 : -1));
  }
  cancelAnalysis();
  rules.load(game.moves, game.fen);
  store();
  render();
}

function suggest() {
  if (
    session ||
    timed() ||
    reviewing !== undefined ||
    game.result !== "*" ||
    (game.opponent && game.opponent.humanWhite !== whiteTurn(game))
  )
    return;
  close();
  if (hint) {
    cancelAnalysis();
    render();
    return;
  }
  hint = "pending";
  render();
  search.request(
    game.moves,
    levels.length - 1,
    (move) => {
      if (!rules.legal.includes(move)) return false;
      hint = move;
      render();
      return true;
    },
    () => {
      cancelAnalysis();
      alertUser("Hint unavailable. Try again.");
      render();
    },
    game.fen,
    game.opponent ? game.opponent.stockfish : preferStockfish(),
    fallback,
  );
}

function store() {
  const playing = game.result === "*";
  game.result = outcome(game, rules);
  if (playing && game.result !== "*") localProgress(game);
  try {
    save(game, rules);
    unsaved = false;
    alertUser("");
  } catch {
    if (!unsaved) track("storage_error");
    unsaved = true;
    alertUser("Storage unavailable. Save a PGN before closing.");
  }
}

function switchGame(next: LocalGame, onStart?: () => void, discard = false) {
  if (session) return;
  if (
    !discard &&
    unsaved &&
    (game.moves.length || game.finish || game.fen || game.study || game.clock)
  ) {
    confirmAction(
      "Replace unsaved game?",
      "This device could not save the game. Save a PGN first to keep a copy.",
      "Replace game",
      () => switchGame(next, onStart, true),
    );
    return;
  }
  if (timed() && expired()) return;
  if (timed()) store();
  if (!rules.load(next.moves, next.fen)) {
    rules.load(game.moves, game.fen);
    if (reviewing !== undefined) rules.showPosition(reviewing);
    dialog(
      "Cannot open game",
      "The saved moves are invalid. Your board is unchanged.",
    );
    return;
  }
  cancelAnalysis();
  reviewing = undefined;
  undone.length = 0;
  engineNotice = "";
  game = next;
  store();
  onStart?.();
  leave();
}

function playHere() {
  const copy = newGame();
  copy.fen = game.fen;
  copy.moves = game.moves.slice(0, reviewing);
  switchGame(copy);
}
function studyTools() {
  if (session || timed()) return;
  dialog("Study and practice");
  const group = grid();
  action("Puzzles", () => puzzles(new Rules(module)), "primary", group);
  action(
    "Openings",
    () =>
      openings(
        new Rules(module),
        game.fen ? "" : rules.san.slice(0, reviewing).join(" "),
        switchGame,
      ),
    "",
    group,
  );
  action("Open PGN", () => editor(switchGame), "", group);
  action(
    "Set up position",
    () => positionEditor(rules.fen, new Rules(module), switchGame),
    "",
    group,
  );
  if (game.moves.length) {
    action(
      "Analyse game",
      () => analyse(new Rules(module), game, flipped),
      "",
      group,
    );
    const ply = reviewing ?? game.moves.length;
    if (ply)
      action(
        "Review move",
        () => analyse(new Rules(module), game, flipped, ply - 1),
        "",
        group,
      );
  }
  if (game.moves.length || game.study)
    action("Edit study", () => editor(switchGame, recordPgn(game, rules)));
}
function tools() {
  if (session) return;
  dialog("Game tools");
  const group = grid();
  action(
    "Recent games",
    () => historyDialog(game, switchGame),
    "primary",
    group,
  );
  if (!timed()) action("Study", studyTools, "", group);
  action("Board settings", preferences, "", group);
  if (!timed()) action("Mark board", () => marks.begin(), "", group);
  if (reviewing !== undefined && rules.result === "*") {
    action("Play from here", playHere);
  } else if (reviewing === undefined && undone.length && !game.finish) {
    action("Redo", () => {
      close();
      takeBack(true);
    });
  }
  const copies = document.createElement("div");
  copies.className = "row copies";
  options.append(copies);
  action("Copy FEN", () => void copyText("FEN", rules.fen), "", copies);
  action(
    "Copy PGN",
    () => void copyText("PGN", recordPgn(game, rules)),
    "",
    copies,
  );
  if (reviewing !== undefined || game.study || game.result !== "*") return;
  const white = whiteTurn(game);
  if (game.opponent && game.opponent.humanWhite !== white) return;
  if (!timed() && game.moves.length < maxMoves)
    action(hint ? "Hide hint" : "Hint", suggest);
  const player = white ? "White" : "Black";
  const other = white ? "Black" : "White";
  const finish = (reason: "accepted" | "resign") => {
    if (expired()) return;
    cancelAnalysis();
    game.finish = reason;
    store();
    render();
  };
  if (!game.opponent)
    action("Offer draw", () => {
      dialog(
        "Draw offer",
        player + " offers a draw. Does " + other + " accept?",
      );
      action("Decline", close);
      action(
        "Accept draw",
        () => {
          close();
          finish("accepted");
        },
        "primary",
      );
    });
  action(
    "Resign",
    () =>
      confirmAction(
        "Resign as " + player + "?",
        other + " will win.",
        "Resign",
        () => finish("resign"),
      ),
    "danger",
  );
}
function leave() {
  session?.stop(true);
  session = undefined;
  flipped = game.opponent?.humanWhite === false;
  offer = false;
  current = "";
  close();
  rules.load(game.moves, game.fen);
  if (game.study && game.moves.length) {
    reviewing = 0;
    rules.showPosition(0);
  }
  render();
}
function start(setup: (s: Session) => void) {
  pauseClock();
  close();
  alertUser("");
  cancelAnalysis();
  reviewing = undefined;
  const s = (session = new Session(rules, render));
  flipped = offer = false;
  rules.load([]);
  setup(s);
  render();
}
function computer(control?: Control) {
  dialog(
    "Play computer",
    game.moves.length
      ? "You can return to this game in More → Recent games. Save a PGN for a separate copy."
      : "Play offline. Choose a side, level and time control.",
  );
  const side = chooseSide(
    options,
    game.opponent?.humanWhite === false ? "Black" : "White",
  );
  const level = chooseLevel(options, game.opponent?.level ?? 1);
  const engines = grid();
  engines.setAttribute("role", "group");
  engines.setAttribute("aria-label", "Engine");
  const initialEngine = preferStockfish();
  let strong = initialEngine;
  const fish = action("Stockfish 19", () => choose(true), "choice", engines);
  const builtIn = action("Built-in", () => choose(false), "choice", engines);
  const notice = document.createElement("p");
  notice.textContent = native
    ? "Stockfish Lite is included on this device."
    : "Stockfish Lite runs on this device. The first use needs a 1.9 MB download in the browser.";
  options.append(notice);
  function choose(value: boolean) {
    strong = value;
    builtIn.setAttribute("aria-pressed", String(!value));
    fish.setAttribute("aria-pressed", String(value));
    notice.hidden = !value;
  }
  choose(strong);
  const getTime = timePicker(options, control);
  action(
    "Start game",
    () => {
      const clock = getTime();
      if (clock === false) return;
      const choice = side();
      switchGame(
        newGame(
          {
            humanWhite:
              choice === "Random" ? Math.random() < 0.5 : choice === "White",
            level: level.valueAsNumber,
            stockfish: strong,
          },
          clock,
        ),
        () => {
          if (strong !== initialEngine) rememberEngine(strong);
        },
      );
    },
    "primary",
  );
}
const retention =
  " The server sees your moves. Rooms expire within seven days and finished games after ten minutes. Cleanup can take longer.";
function create() {
  dialog(
    "Invite a friend",
    "Create a private link on " +
      new URL(site).host +
      ". Keep this window open. Your local game stays on this device." +
      retention,
  );
  const side = chooseSide(options, "White");
  const control = select("Time per player", [
    "No clock",
    "5 minutes + 3 seconds",
    "10 minutes",
    "15 minutes + 10 seconds",
  ]);
  action(
    "Create room",
    () => {
      const choice = side();
      const guestIsWhite =
        choice === "Random"
          ? crypto.getRandomValues(new Uint8Array(1))[0] % 2 === 1
          : choice === "Black";
      const white: Seat = guestIsWhite ? "guest" : "creator";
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
function showInvitation(label: string, value: string) {
  dialog(label, "Share privately with one friend. This invitation works once.");
  const field = input(label, value, true);
  field.focus();
  field.select();
  action("Done", close);
}
async function sendLink(useShare: boolean) {
  const link = session?.invitation?.link;
  if (!link) return;
  try {
    if (useShare) await share(link);
    else await navigator.clipboard.writeText(link);
    if (session?.invitation?.link === link && !useShare)
      element("shareStatus").textContent =
        "Link copied. Send it to your friend.";
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") return;
    if (session?.invitation?.link === link)
      showInvitation("Copy this link", link);
  }
}
function openInvitation(card: ReturnType<typeof takeInvitation>) {
  if (card === undefined) return;
  if (session) {
    dialog(
      "Already in a room",
      "Leave this room before opening another invitation.",
    );
    action("Back to game", close, "primary");
  } else if (!card) {
    join(
      "This link is incomplete. Ask your friend for a new link or paste a code.",
    );
  } else {
    dialog(
      "Chess invitation",
      "Join a private game on " +
        new URL(site).host +
        ". You both choose Ready before play starts. Your local game stays on this device." +
        retention,
    );
    action("Join game", () => start((s) => s.join(card)), "primary").focus();
    action("Decline", close);
  }
}
function join(
  message = "Use the link or code your friend sent from " +
    new URL(site).host +
    ".",
) {
  dialog("Join a friend", message + retention);
  const t = input("Paste link or invitation code");
  t.maxLength = 8192;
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
function localMove(uci: string) {
  if (
    session ||
    reviewing !== undefined ||
    game.result !== "*" ||
    game.study ||
    game.moves.length >= maxMoves ||
    expired() ||
    !rules.load([...game.moves, uci], game.fen)
  )
    return false;
  if (hint) cancelAnalysis();
  undone.length = 0;
  if (game.clock) {
    game.clock[whiteTurn(game) ? "white" : "black"] += game.clock.increment;
    timer.stop();
  }
  game.moves.push(uci);
  if (!game.opponent || game.opponent.humanWhite !== whiteTurn(game))
    localProgress(game, true);
  feedback();
  store();
  render();
  return true;
}
function move(choices: string[]) {
  const play = (uci: string) => {
    close();
    if (session) {
      if (session.canPlay) session.submit("move", uci, offer);
      offer = false;
      return;
    }
    if (!game.opponent || game.opponent.humanWhite === whiteTurn(game))
      localMove(uci);
  };
  if (choices.length === 1) {
    play(choices[0]);
    return;
  }
  dialog("Promote pawn");
  sheet.dataset.promotion = current;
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
    b.append(
      piece(rules.fen.split(" ")[1] === "b" ? move[4] : move[4].toUpperCase()),
    );
  }
}
let clockTimer = 0;
function scheduleClocks() {
  clearInterval(clockTimer);
  if (timed() && !document.hidden) timer.start(game.clock!);
  else timer.stop();
  clocks();
  const s = session?.state;
  if ((timed() || (s?.phase === "live" && s.initialMs)) && !document.hidden)
    clockTimer = window.setInterval(() => {
      if (!expired()) clocks();
    }, 200);
}
function clocks() {
  for (const [key, white] of [
    ["top", flipped],
    ["bottom", !flipped],
  ] as const) {
    const t = element(key).querySelector("time")!;
    const left =
      !session && game.clock
        ? game.clock[white ? "white" : "black"]
        : undefined;
    const label =
      session?.time(white) ?? (left === undefined ? "" : formatTime(left));
    t.classList.toggle("low", left !== undefined && left <= 10000);
    if (t.textContent !== label) t.textContent = label;
  }
}
function render() {
  const { moves: local, opponent } = game;
  const net = session,
    s = net?.state;
  const moves = net ? (s?.moves ?? []) : local;
  const rev = (s?.game ?? "local") + "-" + moves.length;
  const promotion = sheet.dataset.promotion;
  if (promotion && (promotion !== rev || (net && !net.canPlay))) close();
  if (net && (!net.canPlay || current !== rev)) {
    offer = false;
    if (sheet.dataset.decision) close();
  }
  if (s && current.split("-")[0] !== s.game) flipped = s.white !== net?.seat;
  if (s && current !== rev && moves.length) feedback();
  current = rev;
  const ply = reviewing ?? moves.length;
  const white = net ? ply % 2 === 0 : whiteTurn(game, ply),
    mine = s?.white === net?.seat;
  const result = net
    ? (s?.result ?? rules.result)
    : reviewing !== undefined && ply < moves.length
      ? "*"
      : game.result;
  const ended = result !== "*" || s?.phase === "final" || s?.phase === "closed";
  const localTurn = (white ? "White" : "Black") + " to move";
  const check = rules.check ? " · Check" : "";
  let title = localTurn + check,
    details = "";
  const thinking =
    !net &&
    !(timed() && document.hidden) &&
    reviewing === undefined &&
    opponent &&
    opponent.humanWhite !== white &&
    !ended &&
    local.length < maxMoves;
  const area = element("actions");
  element("shareStatus").textContent = "";
  if (
    sheet.open &&
    net &&
    options.querySelector("textarea[readonly]") &&
    !net?.invitation
  )
    close();
  area.replaceChildren();
  const control = (text: string, run: () => void, kind = "") =>
    action(text, run, kind, area);
  if (net) {
    title = net.message || "Connecting…";
    if (s && net.ready) {
      if (s.phase === "waiting") {
        if (!s.assignment) {
          title = "Waiting for a friend";
          details =
            "Send a private link. It works once for up to 10 minutes. Stay here until your friend joins. Messages, clipboard history and browser sync can keep copies.";
          if (canShare)
            control("Share link", () => void sendLink(true), "primary");
          control(
            "Copy link",
            () => void sendLink(false),
            canShare ? "" : "primary",
          );
          control(
            "Show code",
            () => {
              if (net.invitation)
                showInvitation("Invitation code", net.invitation.code);
            },
            "text",
          );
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
              : " · Compare code\n" +
                s.assignment.toUpperCase().match(/.{4}/g)!.join(" "));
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
            () => {
              confirmAction(
                "Resign game?",
                "Your opponent will win.",
                "Resign",
                () => net.submit("resign"),
              );
              sheet.dataset.decision = rev;
            },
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
  } else if (reviewing !== undefined) {
    title = ply
      ? "After " +
        (Number(rules.fen.split(" ")[5]) - Number(white)) +
        (white ? "… " : ". ") +
        rules.san[ply - 1] +
        check
      : "Starting position";
  } else if (game.study) {
    title = "Study";
    if (rules.result === "*") control("Play from here", playHere, "primary");
    control("Edit study", () => editor(switchGame, game.study));
  } else if (thinking) {
    title = search.failed ? "Computer unavailable" : "Computer is thinking…";
    if (search.failed) {
      control(
        "Retry",
        () => {
          search.cancel();
          render();
        },
        "primary",
      );
      control("Pass and play", () => {
        search.cancel();
        game.opponent = undefined;
        store();
        render();
      });
    }
  } else {
    if (opponent && !ended) title = "Your turn" + check;
    if (hint)
      details =
        hint === "pending"
          ? "Finding a move…"
          : "Try " +
            hint.slice(0, 2) +
            " to " +
            hint.slice(2, 4) +
            (hint[4] ? " and promote to " + pieces[hint[4]] : "") +
            ".";
    if (ended) {
      control(
        "Rematch",
        () => {
          const next = opponent && {
            ...opponent,
            stockfish: preferStockfish(),
          };
          switchGame({ ...newGame(next, game.clock), fen: game.fen }, () =>
            track("rematch", opponentFields(next)),
          );
        },
        "primary",
      );
      control("Invite a friend", create);
    } else if (!opponent || !local.length) {
      control(
        opponent ? "Change settings" : "Play computer",
        () => computer(),
        "primary",
      );
      control("Invite a friend", create);
      if (opponent && !game.clock && !game.fen)
        control("Pass and play", () => switchGame(newGame()));
      if (RANKED) control("Rated game", ranked);
    }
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
    const cause = net ? s?.reason : game.finish;
    const reason =
      cause === "flag"
        ? "Time expired"
        : cause === "resign"
          ? "Resignation"
          : cause === "accepted"
            ? "Draw agreed"
            : rules.check && (rules.result === "1-0" || rules.result === "0-1")
              ? "Checkmate"
              : "";
    details = [reason, net?.message, details].filter(Boolean).join(" · ");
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
  if (engineNotice && !net && !ended && reviewing === undefined)
    details = [details, engineNotice].filter(Boolean).join(" ");
  if (element("details").textContent !== details)
    element("details").textContent = details;
  element("mode").textContent =
    reviewing !== undefined
      ? "Review · " + ply + " of " + local.length
      : net
        ? net.ranked
          ? "Rated · 5 + 3"
          : "Private room"
        : opponent
          ? (opponent.stockfish ? "Stockfish 19 · " : "Computer · ") +
            levels[opponent.level]
          : "Pass and play";
  button("online").lastChild!.textContent = net ? " Leave room" : " Join game";
  button("study").hidden =
    !!net || timed() || (!!local.length && reviewing === undefined);
  button("review").hidden =
    !!net || timed() || !local.length || reviewing !== undefined;
  element("replay").hidden = reviewing === undefined;
  button("first").disabled = button("prev").disabled = !ply;
  button("next").disabled = ply === local.length;
  button("new").hidden = !!net;
  button("undo").hidden = button("more").hidden = !!net;
  button("undo").disabled =
    !!game.study ||
    !!game.clock ||
    reviewing !== undefined ||
    !!game.finish ||
    local.length <= (opponent?.humanWhite === false ? 1 : 0);
  button("export").disabled = net
    ? s?.phase !== "final"
    : !local.length && !ended && !game.fen && !game.study;
  const balance = rules.materialBalance;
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
    showCaptures(
      el.querySelector<HTMLElement>(".captures")!,
      color,
      rules.capturedBy(color),
      balance,
    );
    const label = el.querySelector("strong")!;
    label.textContent =
      (color ? "White" : "Black") +
      (net
        ? s && color === mine
          ? " · You"
          : ""
        : opponent
          ? color === opponent.humanWhite
            ? " · You"
            : " · Computer"
          : "");
    if (away && color !== mine) {
      label.textContent +=
        net.opponent === "left" ? " · Left" : " · Disconnected";
      el.classList.add("absent");
    }
  }
  const roomMarks = !!net?.ready && s?.phase === "live";
  button("mark").hidden = !roomMarks;
  marks.update(
    roomMarks || (!net && !timed()),
    flipped,
    net ? rev : game.key + "-" + ply,
  );
  board.update(
    rules,
    flipped,
    moves[ply - 1] ?? "",
    net
      ? !!net.canPlay
      : reviewing === undefined &&
          !game.study &&
          !ended &&
          !thinking &&
          local.length < maxMoves,
    hint === "pending" ? "" : hint,
  );
  score(
    element("score"),
    rules.san,
    ply,
    net || timed() ? undefined : review,
    net ? undefined : game.fen,
  );
  scheduleClocks();
  if (thinking && opponent) {
    const began = performance.now();
    search.request(
      local,
      opponent.level,
      (move) => {
        const first = local.length < 2;
        const elapsed = Math.round(performance.now() - began);
        const played = localMove(move);
        if (first && played)
          track("engine_reply", {
            ...opponentFields(opponent),
            reply_ms: Math.min(elapsed, limits.reply_ms),
          });
        return played;
      },
      () => {
        track("engine_error");
        render();
      },
      game.fen,
      opponent.stockfish,
      fallback,
    );
  }
}
async function main() {
  // The recovery link bypasses pre-versioned caches. Keep reloads on the offline start URL.
  if (location.search === "?update" && !location.hash)
    history.replaceState(history.state, "", "/");
  let incoming = takeInvitation();
  initAnalytics();
  window.addEventListener("hashchange", () => {
    const card = takeInvitation();
    if (board) openInvitation(card);
    else incoming = card;
  });
  const bytes = await fetch(rulesUrl).then((r) => r.arrayBuffer());
  module = await WebAssembly.compile(bytes);
  rules = new Rules(module);
  try {
    game = restore(rules);
    flipped = game.opponent?.humanWhite === false;
    if (!game.updated && game.moves.length) store();
  } catch {
    rules.load([]);
    alertUser("Could not restore the local game.");
  }
  board = new Board(element("board"), move);
  marks = new Marks(element("board"));
  element("board").addEventListener("keydown", (event) => {
    if (
      event.key.toLowerCase() !== "t" ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return;
    event.preventDefault();
    const turn = element("status").textContent;
    const time = (white: boolean) =>
      element(white === flipped ? "top" : "bottom").querySelector("time")!
        .textContent;
    const readout = time(true)
      ? "White " + time(true) + ". Black " + time(false) + "."
      : "No clock.";
    const output = element("readout");
    output.textContent = "";
    requestAnimationFrame(() => {
      output.textContent = turn + ". " + readout;
    });
  });
  button("close").onclick = close;
  sheet.oncancel = close;
  button("online").onclick = () => (session ? leavePrompt() : join());
  button("more").onclick = tools;
  button("study").onclick = studyTools;
  button("mark").onclick = () => marks.begin();
  button("new").onclick = () => {
    const replacing = game.moves.length > 0;
    dialog(
      "New game",
      replacing ? "You can return to this game in More → Recent games." : "",
    );
    const getTime = timePicker(options);
    const withClock = (run: (clock?: Control) => void) => () => {
      const control = getTime();
      if (control !== false) run(control);
    };
    action("Play computer", withClock(computer), "primary");
    action(
      "Pass and play",
      withClock((clock) => switchGame(newGame(undefined, clock))),
    );
    action("Invite a friend", create);
  };
  bindReplay(
    () =>
      session || timed()
        ? undefined
        : { ply: reviewing, length: game.moves.length },
    review,
    takeBack,
  );
  button("flip").onclick = () => {
    flipped = !flipped;
    render();
  };
  button("export").onclick = () => {
    void exportPgn(
      session ? rules.pgn(session.state?.result) : recordPgn(game, rules),
    ).catch(() => alertUser("Export cancelled."));
  };
  button("help").onclick = () => {
    dialog(
      "How to play",
      "Tap a piece and then a highlighted square, or drag the piece. Press F6 to focus the board. Use arrow keys and Enter to play. Press T for the turn and clocks. Press Escape to clear a selection.",
    );
    const text = document.createElement("p");
    text.textContent =
      "Move a white piece to play the computer. Choose New game to adjust difficulty or play both sides. Save PGN to keep a copy. To play online, send a private link and compare the pairing code before you both select Ready. Keep the app open to reconnect. Clocks continue while you are away.";
    options.append(text);
    const tools = document.createElement("p");
    tools.textContent =
      "Use More for hints, results and recent local games. Select a move to review it. Use the arrows to step through the game. Choose Back to game to resume or More → Play from here to try a line on a copy.";
    options.append(tools);
    const studyHelp = document.createElement("p");
    studyHelp.textContent =
      "Choose Study for puzzles, openings, game analysis and the position editor. In timed local games, hints, study and takebacks are off. The local clock pauses when you switch tabs. Use More for board settings and markings.";
    options.append(studyHelp);
    const captures = document.createElement("p");
    captures.textContent =
      "Each player’s row shows the pieces they captured. A plus sign shows how many points that player is ahead. A pawn is worth 1, a knight or bishop 3, a rook 5 and a queen 9.";
    options.append(captures);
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
  document.addEventListener("visibilitychange", visibility);
  window.addEventListener("pagehide", () => {
    if (!document.hidden) pauseClock();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) visibility();
  });
  render();
  for (const id of ["online", "flip", "new", "more", "help"])
    button(id).disabled = false;
  openInvitation(incoming);
  incoming = undefined;
  boardLoaded(true);
}
main().catch(() => {
  boardLoaded(false);
  status.textContent = "Board unavailable";
  element("details").textContent =
    "Reconnect and reload the page to install the chess rules.";
});
