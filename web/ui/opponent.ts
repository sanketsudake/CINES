import { computerUrl } from "./assets";
export const levels = ["Beginner", "Casual", "Intermediate", "Advanced"];
export type Opponent = { humanWhite: boolean; level: number };

export function validOpponent(value: Opponent) {
  return (
    typeof value?.humanWhite === "boolean" &&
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
  ) {
    if (this.timer || this.failed) return;
    const fail = () => {
      this.cancel();
      this.failed = true;
      render();
    };
    try {
      const worker = (this.worker ??= new Worker(computerUrl, {
        type: "module",
      }));
      this.timer = window.setTimeout(fail, 15000);
      worker.onmessage = ({ data }) => {
        if (worker !== this.worker) return;
        clearTimeout(this.timer);
        this.timer = 0;
        if (!apply(data)) fail();
      };
      worker.onerror = () => {
        if (worker === this.worker) fail();
      };
      worker.postMessage({ moves, level, fen });
    } catch {
      fail();
    }
  }
}
