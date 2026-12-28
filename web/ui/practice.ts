import { Board, pieces } from "./board";
import { action, dialog, options, select, sheet } from "./dialog";
import { grid, message, type Open } from "./study";
import { newGame } from "./games";
import { revision } from "./assets";
import type { Rules } from "../shared/rules";

// The service worker keeps both tables offline. Parse only the requested library.
async function library(title: string, name: string) {
  dialog(title);
  const info = message();
  info.textContent = "Loading…";
  try {
    const response = await fetch("/" + name + ".tsv" + revision);
    if (!response.ok) throw Error();
    const rows = (await response.text())
      .trimEnd()
      .split("\n")
      .map((s) => s.split("\t"));
    if (!info.isConnected) return;
    info.remove();
    return rows;
  } catch {
    info.textContent = "Library unavailable. Open the board once while online.";
  }
}

export function diagram(play: (choices: string[]) => void = () => {}) {
  const root = document.createElement("div");
  root.className = "diagram";
  root.role = "group";
  root.setAttribute("aria-label", "Practice board");
  options.append(root);
  return new Board(root, play);
}

export async function openings(engine: Rules, played: string, open: Open) {
  const rows = await library("Opening explorer", "openings");
  if (!rows) return;
  const book = rows;
  let query = "",
    follow = false,
    limit = 25;
  function list() {
    dialog("Opening explorer");
    const label = document.createElement("label");
    label.textContent = "Name, ECO code or moves";
    const field = document.createElement("input");
    field.type = "search";
    field.value = query;
    field.autocomplete = "off";
    label.append(field);
    options.append(label);
    const filter = action(
      "Continue my moves",
      () => {
        follow = !follow;
        update();
      },
      "choice",
    );
    filter.hidden = !played;
    const count = message();
    const matches = document.createElement("div");
    matches.className = "recent";
    options.append(matches);
    function update() {
      matches.replaceChildren();
      filter.setAttribute("aria-pressed", String(follow));
      const needle = query.trim().toLowerCase();
      const items = book.filter(
        ([code, name, line]) =>
          (!follow || (line + " ").startsWith(played + " ")) &&
          (code + " " + name + " " + line).toLowerCase().includes(needle),
      );
      count.textContent =
        items.length + (items.length === 1 ? " line" : " lines");
      for (const row of items.slice(0, limit)) {
        const [code, name, line] = row;
        const button = action("", () => preview(name, line), "", matches);
        const title = document.createElement("strong");
        title.textContent = name;
        const eco = document.createElement("b");
        eco.textContent = code;
        const moves = document.createElement("span");
        moves.textContent = line;
        button.append(title, eco, moves);
      }
      if (items.length > limit)
        action(
          "Show more",
          () => {
            limit += 25;
            update();
          },
          "",
          matches,
        );
    }
    field.oninput = () => {
      query = field.value;
      limit = 25;
      update();
    };
    update();
  }
  function preview(name: string, line: string) {
    dialog(name, line);
    engine.load([]);
    const moves = line.split(" ").map((san) => engine.playSan(san));
    if (moves.some((m) => !m)) {
      message().textContent = "This line is unavailable.";
      return;
    }
    const board = diagram();
    const controls = grid();
    let ply = moves.length;
    const back = action("Previous move", () => show(ply - 1), "", controls);
    const next = action("Next move", () => show(ply + 1), "", controls);
    const current = message();
    function show(n: number) {
      ply = n;
      engine.showPosition(n);
      board.update(engine, false, moves[n - 1] ?? "", false);
      current.textContent = n
        ? "Move " + Math.ceil(n / 2) + (n % 2 ? ". " : "… ") + engine.san[n - 1]
        : "Starting position";
      back.disabled = n === 0;
      next.disabled = n === moves.length;
    }
    show(ply);
    action(
      "Play this position",
      () => open({ ...newGame(), moves: moves.slice(0, ply) }),
      "primary",
    );
    action("Back to openings", list);
  }
  list();
}

const progressKey = "cines.puzzles.v1";
const today = () => {
  const d = new Date();
  return (
    Math.floor(
      Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000,
    ) + 2440588
  );
};
function progress() {
  try {
    const saved = JSON.parse(localStorage.getItem(progressKey) ?? "null");
    if (
      Array.isArray(saved.solved) &&
      [saved.day, saved.streak, saved.best].every(Number.isSafeInteger)
    )
      return {
        solved: new Set<string>(saved.solved),
        day: saved.day,
        streak: saved.streak,
        best: saved.best,
      };
  } catch {
    /* Private browsing can disable storage. */
  }
  return { solved: new Set<string>(), day: 0, streak: 0, best: 0 };
}

export async function puzzles(engine: Rules) {
  const data = await library("Puzzles", "puzzles");
  if (!data) return;
  const all = data.map(([rating, theme, id, fen, san]) => ({
    theme,
    id,
    fen,
    solution: san.split(" "),
    level: +rating
      ? +rating < 1300
        ? 0
        : +rating < 1750
          ? 1
          : 2
      : san.includes(" ")
        ? 1
        : 0,
  }));
  const levels = ["Beginner", "Intermediate", "Advanced"];
  const themes = ["All themes", ...new Set(all.map((p) => p.theme))];
  const stats = progress();
  const streak = () =>
    today() === stats.day || today() === stats.day + 1 ? stats.streak : 0;
  const report = () =>
    stats.solved.size +
    " of " +
    all.length +
    " solved · Streak " +
    streak() +
    " · Best " +
    stats.best;
  const guided = () =>
    [0, 1].find(
      (n) =>
        all.filter((p) => p.level === n && stats.solved.has(p.id)).length < 10,
    ) ?? 2;
  let level = guided(),
    theme = 0,
    guidedMode = false;
  function setup() {
    dialog("Puzzles", report());
    action(
      "Today’s puzzle",
      () => play(all[(today() * 397) % all.length]),
      "primary",
    );
    action("Practise my level", () => {
      guidedMode = true;
      level = guided();
      theme = 0;
      next();
    });
    const difficulty = select("Level", levels);
    const topics = select("Theme", themes);
    difficulty.selectedIndex = level;
    topics.selectedIndex = theme;
    const count = message();
    const start = action(
      "Start puzzle",
      () => {
        guidedMode = false;
        next();
      },
      "primary",
    );
    function update() {
      level = difficulty.selectedIndex;
      theme = topics.selectedIndex;
      const total = matches().length;
      count.textContent = total + " available";
      start.disabled = !total;
    }
    difficulty.onchange = topics.onchange = update;
    update();
  }
  const matches = () =>
    all.filter(
      (p) => p.level === level && (!theme || p.theme === themes[theme]),
    );
  function next(previous = "") {
    if (guidedMode) level = guided();
    const list = matches();
    const start = list.findIndex((p) => p.id === previous) + 1;
    const ordered = list.slice(start).concat(list.slice(0, start));
    play(
      ordered.find((p) => p.id !== previous && !stats.solved.has(p.id)) ??
        ordered[0],
    );
  }
  function play(p: (typeof all)[number]) {
    dialog(
      p.theme,
      levels[p.level] +
        " · " +
        (p.fen.includes(" w ") ? "White" : "Black") +
        " to move",
    );
    const status = message();
    if (!engine.load([], p.fen)) {
      status.textContent = "Puzzle unavailable.";
      return;
    }
    const solution = p.solution.map((san) => engine.playSan(san));
    if (solution.some((m) => !m)) {
      status.textContent = "Puzzle unavailable.";
      return;
    }
    const moves: string[] = [];
    engine.load([], p.fen);
    let solved = false;
    const board = diagram((choices) => {
      if (choices.length === 1) tryMove(choices[0]);
      else {
        promotion.replaceChildren();
        for (const choice of choices)
          action(pieces[choice[4]], () => tryMove(choice), "", promotion);
      }
    });
    const promotion = grid();
    const controls = grid();
    const hint = action(
      "Hint",
      () => {
        status.textContent = "Try " + p.solution[moves.length] + ".";
        paint(solution[moves.length]);
      },
      "",
      controls,
    );
    action("Retry", () => play(p), "", controls);
    action("Next puzzle", () => next(p.id), "primary", controls);
    action("Puzzle list", setup, "", controls);
    function paint(suggestion = "") {
      board.update(
        engine,
        p.fen.includes(" b "),
        moves.at(-1) ?? "",
        !solved,
        suggestion,
      );
    }
    function tryMove(move: string) {
      promotion.replaceChildren();
      if (solved || !engine.load([...moves, move], p.fen)) return;
      const mate =
        engine.check && (engine.result === "1-0" || engine.result === "0-1");
      if (!mate && solution[moves.length] !== move) {
        engine.load(moves, p.fen);
        status.textContent = "Try a different move.";
        paint();
        return;
      }
      moves.push(move);
      if (!mate && moves.length < solution.length) {
        moves.push(solution[moves.length]);
        engine.load(moves, p.fen);
        status.textContent = "Correct. Find the next move.";
      } else {
        solved = true;
        hint.disabled = true;
        stats.solved.add(p.id);
        const day = today();
        if (day !== stats.day) {
          stats.streak = streak() + 1;
          stats.day = day;
        }
        stats.best = Math.max(stats.best, stats.streak);
        status.textContent = "Solved! " + report();
        try {
          localStorage.setItem(
            progressKey,
            JSON.stringify({ ...stats, solved: Array.from(stats.solved) }),
          );
        } catch {
          status.textContent += " Progress could not be saved.";
        }
      }
      paint();
    }
    paint();
    sheet.scrollTop = 0;
  }
  setup();
}
