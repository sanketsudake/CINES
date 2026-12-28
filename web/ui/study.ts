import { action, dialog, input, onDismiss, options, sheet } from "./dialog";
import { newGame, type LocalGame } from "./games";
import { maxStudy, type Study, type Line } from "../shared/study";
import { revision } from "./assets";
import { piece, pieces } from "./board";
import type { Rules } from "../shared/rules";

export type Open = (game: LocalGame) => void;
export function message() {
  const status = document.createElement("p");
  status.role = "status";
  options.append(status);
  return status;
}
export function grid() {
  const row = document.createElement("div");
  row.className = "tool-grid";
  options.append(row);
  return row;
}
export function openLine(line: Line, open: Open, source?: string) {
  open({
    ...newGame(),
    fen: line.fen,
    moves: line.moves,
    result: line.result,
    study: source ?? line.pgn,
  });
}

export function editor(open: Open, original = "") {
  dialog(
    original ? "Edit study" : "Open PGN",
    "Paste one game or choose a PGN file up to 1 MB. The moves and variations are checked on this device.",
  );
  sheet.dataset.wide = "";
  const file = document.createElement("input");
  file.type = "file";
  file.accept = ".pgn,application/x-chess-pgn,text/plain";
  file.setAttribute("aria-label", "PGN file");
  options.append(file);
  const field = input("Game notation", original);
  field.rows = 6;
  const edits = grid();
  function enclose(left: string, right: string) {
    reset();
    const from = field.selectionStart,
      to = field.selectionEnd;
    const selection = field.value.slice(from, to);
    field.setRangeText(" " + left + selection + right + " ", from, to);
    field.focus();
    field.setSelectionRange(from + 2, from + 2 + selection.length);
  }
  action("Comment", () => enclose("{", "}"), "", edits);
  action("Variation", () => enclose("(", ")"), "", edits);
  const status = message();
  const lines = document.createElement("div");
  lines.className = "recent";
  let worker: Worker | undefined;
  const cancel = () => {
    worker?.terminate();
    worker = undefined;
  };
  const reset = () => {
    cancel();
    lines.replaceChildren();
    status.textContent = "";
  };
  onDismiss(cancel);
  const submit = action(
    original ? "Check edited copy" : "Open game",
    () => {
      reset();
      const source = field.value.trim();
      if (!source || new Blob([source]).size > maxStudy) {
        status.textContent = "Enter one game up to 1 MB.";
        return;
      }
      status.textContent = "Checking moves…";
      function failed() {
        cancel();
        status.textContent =
          "Could not load the chess rules. Reopen the board while online.";
      }
      try {
        const task = new Worker("/study.js" + revision, { type: "module" });
        worker = task;
        task.onerror = () => {
          if (task === worker) failed();
        };
        task.onmessage = ({
          data,
        }: {
          data: { study?: Study; error?: string };
        }) => {
          if (worker !== task) return;
          cancel();
          if (!data.study) {
            status.textContent = data.error ?? "Check your game.";
            return;
          }
          const { main, branches } = data.study;
          const accept = () => openLine(main, open, source);
          if (!branches.length && !original) {
            accept();
            return;
          }
          status.textContent =
            "Choose the whole study or open a variation as a separate position.";
          action("Open main line", accept, "primary", lines);
          for (const line of branches)
            action(line.name, () => openLine(line, open), "", lines);
          lines.scrollIntoView({ block: "nearest" });
        };
        task.postMessage({ source });
      } catch {
        failed();
      }
    },
    "primary",
  );
  options.append(lines);
  field.oninput = reset;
  file.onchange = async () => {
    const selected = file.files?.[0];
    if (!selected) return;
    reset();
    if (selected.size > maxStudy) {
      status.textContent = "Choose a file up to 1 MB.";
      return;
    }
    submit.disabled = true;
    try {
      const text = await selected.text();
      if (file.files?.[0] === selected) field.value = text;
    } catch {
      status.textContent = "Could not read the selected file.";
    } finally {
      submit.disabled = false;
    }
  };
}

export function positionEditor(fen: string, engine: Rules, open: Open) {
  dialog("Set up position", "Paste a FEN or choose a piece and tap the board.");
  const field = input("Position (FEN)", fen);
  field.rows = 2;
  const status = message();
  const apply = (run: (valid: string) => void) => {
    const text = field.value.trim();
    if (!text || !engine.load([], text)) {
      status.textContent =
        "Check the FEN. Use one king per side and a legal position.";
      field.focus();
      return;
    }
    status.textContent = "";
    run(engine.fen);
  };
  const row = grid();
  const board = document.createElement("div");
  board.className = "diagram";
  const palette = document.createElement("div");
  palette.className = "palette";
  const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  let cells: string[] = [],
    tool = "K";
  const describe = (c: string) =>
    c === " "
      ? "empty"
      : (c === c.toUpperCase() ? "White " : "Black ") + pieces[c.toLowerCase()];
  action("Update board", () => apply(load), "", row);
  action(
    "Play position",
    () => apply((value) => open({ ...newGame(), fen: value })),
    "primary",
    row,
  );
  options.append(board, palette);
  const tools = grid();
  const erase = action("Erase", () => choose(" "), "choice", tools);
  action("Clear board", () => load("8/8/8/8/8/8/8/8 w - - 0 1"), "", tools);
  action("Start position", () => load(start), "", tools);
  action("Reset", () => load(fen), "", tools);

  const settings = grid();
  function setting(label: string, values?: string[]) {
    const title = document.createElement("label");
    title.textContent = label;
    const entry = values
      ? document.createElement("select")
      : document.createElement("input");
    if (values && entry instanceof HTMLSelectElement)
      for (const value of values) entry.append(new Option(value));
    entry.oninput = update;
    title.append(entry);
    settings.append(title);
    return entry;
  }
  const turn = setting("Side to move", ["White", "Black"]);
  const rights = setting("Castling (KQkq)");
  const ep = setting("En passant");
  const half = setting("Half-move clock");
  const full = setting("Move number");
  function update() {
    const ranks = [];
    for (let j = 0; j < 64; j += 8)
      ranks.push(
        cells
          .slice(j, j + 8)
          .join("")
          .replace(/ +/g, (s) => String(s.length)),
      );
    field.value = [
      ranks.join("/"),
      turn.value === "White" ? "w" : "b",
      rights.value || "-",
      ep.value || "-",
      half.value,
      full.value,
    ].join(" ");
    status.textContent = "";
  }
  function choose(c: string) {
    tool = c;
    for (const b of palette.querySelectorAll("button"))
      b.setAttribute("aria-pressed", String(b.dataset.code === tool));
    erase.setAttribute("aria-pressed", String(tool === " "));
  }
  for (const code of "KQRBNPkqrbnp") {
    const b = action("", () => choose(code), "choice", palette);
    b.setAttribute("aria-label", "Place " + describe(code));
    b.dataset.code = code;
    b.append(piece(code));
  }
  function paint(i: number) {
    const b = board.children[i];
    const square = "abcdefgh"[i % 8] + (8 - Math.floor(i / 8));
    b.setAttribute("aria-label", square + ", " + describe(cells[i]));
    b.replaceChildren();
    if (cells[i] !== " ") b.append(piece(cells[i]));
  }
  for (let i = 0; i < 64; i++) {
    const place = (c: string) => {
      cells[i] = c;
      if ([0, 4, 7, 56, 60, 63].includes(i)) {
        const rightsAt: Record<number, RegExp> = {
          0: /q/,
          4: /[kq]/g,
          7: /k/,
          56: /Q/,
          60: /[KQ]/g,
          63: /K/,
        };
        rights.value = rights.value.replace(rightsAt[i], "") || "-";
      }
      ep.value = "-";
      paint(i);
      update();
    };
    const b = action(
      "",
      () => place(tool),
      "cell" + ((i + Math.floor(i / 8)) % 2 ? " dark" : ""),
      board,
    );
    b.oncontextmenu = (e) => {
      e.preventDefault();
      place(" ");
    };
  }
  function load(value: string) {
    const parts = value.split(" ");
    cells = parts[0]
      .replaceAll("/", "")
      .replace(/[1-8]/g, (n) => " ".repeat(Number(n)))
      .split("");
    turn.value = parts[1] === "b" ? "Black" : "White";
    [rights.value, ep.value, half.value, full.value] = parts.slice(2);
    cells.forEach((_, i) => paint(i));
    update();
  }
  choose(tool);
  load(fen);
}
