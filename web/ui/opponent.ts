import { computerUrl } from "./assets";
export const levels = ["Beginner", "Casual", "Intermediate", "Advanced"];
export type Opponent = {
  humanWhite: boolean;
  level: number;
  stockfish?: boolean;
};

export function validOpponent(value: Opponent) {
  return (
    typeof value?.humanWhite === "boolean" &&
    (value.stockfish === undefined || typeof value.stockfish === "boolean") &&
    Number.isInteger(value.level) &&
    !!levels[value.level]
  );
}

// Reuse one worker across turns. Cancelling also discards replies already queued
// by the browser, even if the next game reaches exactly the same position.
export class Search {
  private worker?: Worker;
  private timer = 0;
  failed = false;

  cancel() {
    clearTimeout(this.timer);
    this.timer = 0;
    this.worker?.terminate();
    this.worker = undefined;
    this.failed = false;
  }

  request(
    moves: string[],
    level: number,
    apply: (move: string) => boolean,
    render: () => void,
    fen?: string,
    strong = false,
    fallback?: () => void,
  ) {
    if (this.timer || this.failed) return;
    const fail = () => {
      this.cancel();
      if (strong) {
        fallback?.();
        this.request(moves, level, apply, render, fen);
        return;
      }
      this.failed = true;
      render();
    };
    try {
      const fresh = !this.worker;
      const worker = (this.worker ??= strong
        ? new Worker("/engines/19.0.2/stockfish-19-lite-single.js")
        : new Worker(computerUrl, { type: "module" }));
      this.timer = window.setTimeout(fail, 15000);
      worker.onmessage = ({ data }) => {
        if (worker !== this.worker || !this.timer) return;
        if (strong) {
          if (data === "uciok") {
            worker.postMessage("isready");
            return;
          }
          if (data === "readyok") {
            play();
            return;
          }
          if (typeof data !== "string" || !data.startsWith("bestmove ")) return;
          data = data.split(" ")[1];
        }
        clearTimeout(this.timer);
        this.timer = 0;
        if (!apply(data) && this.worker === worker) fail();
      };
      worker.onerror = () => {
        if (worker !== this.worker) return;
        if (this.timer) fail();
        else this.cancel();
      };
      function play() {
        worker.postMessage(
          "setoption name Skill Level value " + [0, 5, 12, 20][level],
        );
        worker.postMessage(
          "position " +
            (fen ? "fen " + fen : "startpos") +
            (moves.length ? " moves " + moves.join(" ") : ""),
        );
        worker.postMessage(
          "go depth " +
            [5, 8, 12, 16][level] +
            " movetime " +
            [100, 200, 450, 900][level],
        );
      }
      if (!strong) worker.postMessage({ moves, level, fen });
      else if (fresh) worker.postMessage("uci");
      else play();
    } catch {
      fail();
    }
  }
}
