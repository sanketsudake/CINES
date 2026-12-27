import type { Rules } from "../shared/rules";
export const pieces: Record<string, string> = {
  k: "king",
  q: "queen",
  r: "rook",
  n: "knight",
  b: "bishop",
  p: "pawn",
};
const name = (index: number) =>
  "abcdefgh"[index % 8] + (8 - Math.floor(index / 8));
export function piece(code: string) {
  const img = new Image();
  img.alt = "";
  img.draggable = false;
  img.src =
    "/pieces/" +
    pieces[code.toLowerCase()] +
    "_" +
    (code === code.toUpperCase() ? "white" : "black") +
    ".svg";
  return img;
}
export class Board {
  private selected = "";
  private legal: string[] = [];
  private position = "";
  private last = "";
  private hint = "";
  private flipped = false;
  private check = "";
  private cells: HTMLButtonElement[] = [];
  constructor(
    root: HTMLElement,
    private play: (moves: string[]) => void,
  ) {
    let pressed = -1;
    for (let i = 0; i < 64; i++) {
      const cell = document.createElement("button");
      cell.tabIndex = i === 52 ? 0 : -1;
      cell.onfocus = () => {
        for (const c of this.cells) c.tabIndex = c === cell ? 0 : -1;
      };
      cell.onclick = () => this.select(i);
      cell.onkeydown = (e) => {
        if (e.key === "Escape") {
          this.selected = "";
          this.paint();
          return;
        }
        const delta: Record<string, number> = {
          ArrowUp: -8,
          ArrowDown: 8,
          ArrowLeft: -1,
          ArrowRight: 1,
        };
        if (!Object.hasOwn(delta, e.key)) return;
        e.preventDefault();
        const j = i + delta[e.key];
        if (Math.abs((i % 8) - (j % 8)) <= 1) this.cells[j]?.focus();
      };
      cell.onpointerdown = (e) => {
        if (!e.isPrimary || e.button !== 0) return;
        pressed = i;
        if (cell.hasPointerCapture(e.pointerId))
          cell.releasePointerCapture(e.pointerId);
      };
      cell.onpointercancel = () => {
        pressed = -1;
      };
      this.cells.push(cell);
      root.append(cell);
    }
    root.onpointerup = (e) => {
      const index = this.cells.indexOf(
        document
          .elementFromPoint(e.clientX, e.clientY)
          ?.closest("button") as HTMLButtonElement,
      );
      if (
        pressed !== -1 &&
        index >= 0 &&
        index !== pressed &&
        this.legal.some((m) => m.startsWith(this.square(pressed)))
      ) {
        this.selected = this.square(pressed);
        this.select(index);
      }
      pressed = -1;
    };
  }
  private square(i: number) {
    return name(this.flipped ? 63 - i : i);
  }
  private select(i: number) {
    const dest = this.square(i);
    const choices = this.selected
      ? this.legal.filter((m) => m.startsWith(this.selected + dest))
      : [];
    this.selected =
      this.selected !== dest && this.legal.some((m) => m.startsWith(dest))
        ? dest
        : "";
    this.paint();
    if (choices.length) this.play(choices);
  }
  update(
    engine: Rules,
    flip: boolean,
    last: string,
    enabled: boolean,
    hint = "",
  ) {
    this.hint = hint;
    const [fen, turn] = engine.fen.split(" ");
    const position = fen
      .replaceAll("/", "")
      .replace(/[1-8]/g, (n) => " ".repeat(Number(n)));
    if (position !== this.position || !enabled || this.flipped !== flip)
      this.selected = "";
    this.position = position;
    this.last = last;
    this.flipped = flip;
    this.check = engine.check ? (turn === "w" ? "K" : "k") : "";
    this.legal = enabled ? engine.legal : [];
    this.paint();
  }
  private paint() {
    const targets = new Set(
      this.selected
        ? this.legal
            .filter((m) => m.startsWith(this.selected))
            .map((m) => m.slice(2, 4))
        : [],
    );
    this.cells.forEach((cell, i) => {
      const square = this.square(i),
        code = this.position[this.flipped ? 63 - i : i];
      const label =
        code === " "
          ? "empty"
          : (code === code.toUpperCase() ? "White " : "Black ") +
            pieces[code.toLowerCase()];
      const suggested =
        this.hint.slice(0, 2) === square || this.hint.slice(2, 4) === square;
      cell.className = [
        "cell",
        (i + Math.floor(i / 8)) % 2 ? "dark" : "",
        this.last.slice(0, 2) === square || this.last.slice(2, 4) === square
          ? "last"
          : "",
        this.selected === square ? "selected" : "",
        suggested ? "hint" : "",
        targets.has(square) ? "target" : "",
        code === this.check ? "check" : "",
      ].join(" ");
      cell.setAttribute(
        "aria-label",
        square +
          ", " +
          label +
          (suggested ? ", suggested move" : "") +
          (targets.has(square) ? ", legal destination" : ""),
      );
      cell.setAttribute("aria-pressed", String(this.selected === square));
      if (cell.dataset.content === square + code) return;
      cell.dataset.content = square + code;
      cell.replaceChildren();
      if (code !== " ") cell.append(piece(code));
      for (const [kind, text] of [
        ["rank", i % 8 === 0 ? square[1] : ""],
        ["file", i > 55 ? square[0] : ""],
      ]) {
        if (!text) continue;
        const span = document.createElement("span");
        span.className = kind;
        span.textContent = text;
        cell.append(span);
      }
    });
  }
}
