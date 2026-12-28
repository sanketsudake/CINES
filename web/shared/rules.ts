export const results = ["*", "1-0", "0-1", "1/2-1/2"] as const;
export type Result = (typeof results)[number];
export const uci = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const square = (m: string, i: number) =>
  m.charCodeAt(i) - 97 + (Number(m[i + 1]) - 1) * 8;

interface Core {
  memory: WebAssembly.Memory;
  _initialize(): void;
  resetGame(): void;
  notationInput(): number;
  startFen(): number;
  readSan(): number;
  goToPly(ply: number): number;
  playMove(from: number, to: number, promotion: number): number;
  positionFen(): number;
  legalMoves(): number;
  lastSan(): number;
  capturedBy(white: number): number;
  materialBalance(): number;
  computerMove(level: number, seed: number): number;
  result(): number;
  check(): number;
  flagResult(): number;
  reviewPly(index: number): number;
  exportGame(result: number): number;
}

// Synchronous calls only. Keep the common prefix for a turn or reconnect.
// Each runtime uses the same compiled C++ module and no host I/O.
export class Rules {
  private core: Core;
  private moves: string[] = [];
  private notation: string[] = [];
  private decoder = new TextDecoder();
  private reviewing = false;
  private start = "";
  private encoder = new TextEncoder();
  private input(value: string) {
    if (!value || value.length >= 512 || value.includes("\0")) return false;
    const bytes = this.encoder.encode(value + "\0");
    if (bytes.length > 512) return false;
    new Uint8Array(this.core.memory.buffer).set(
      bytes,
      this.core.notationInput(),
    );
    return true;
  }
  // Importers run in their own instance. Never parse into a live board.
  playSan(value: string) {
    if (this.reviewing || !this.input(value)) return "";
    const move = this.read(this.core.readSan());
    if (move) {
      this.moves.push(move);
      this.notation.push(this.read(this.core.lastSan()));
    }
    return move;
  }
  constructor(module: WebAssembly.Module) {
    const unsupported = () => {
      throw new Error("Unexpected file access");
    };
    this.core = new WebAssembly.Instance(module, {
      wasi_snapshot_preview1: {
        fd_close: unsupported,
        fd_write: unsupported,
        fd_seek: unsupported,
      },
    }).exports as unknown as Core;
    this.core._initialize();
  }
  private read(start: number) {
    const bytes = new Uint8Array(this.core.memory.buffer);
    return this.decoder.decode(bytes.subarray(start, bytes.indexOf(0, start)));
  }
  // Only the displayed position changes. The SAN list and PGN keep the full game.
  showPosition(ply: number) {
    if (
      !Number.isInteger(ply) ||
      ply < 0 ||
      ply > this.moves.length ||
      !this.core.goToPly(ply)
    )
      return false;
    this.reviewing = ply !== this.moves.length;
    return true;
  }
  load(moves: readonly string[], start = "") {
    if (this.reviewing) this.showPosition(this.moves.length);
    if (
      this.start !== start ||
      this.moves.length > moves.length ||
      this.moves.some((m, i) => m !== moves[i])
    ) {
      if (start) {
        if (!this.input(start) || !this.core.startFen()) return false;
      } else this.core.resetGame();
      this.start = start;
      this.moves = [];
      this.notation = [];
    }
    for (let i = this.moves.length; i < moves.length; i++) {
      const m = moves[i];
      if (
        typeof m !== "string" ||
        !uci.test(m) ||
        !this.core.playMove(
          square(m, 0),
          square(m, 2),
          m[4] ? " qrbn".indexOf(m[4]) : 0,
        )
      )
        return false;
      this.moves.push(m);
      this.notation.push(this.read(this.core.lastSan()));
    }
    return true;
  }
  review(index: number) {
    if (!Number.isInteger(index) || index < 0 || index >= this.moves.length)
      throw Error("Invalid review index");
    const [best, san, score, loss] = this.read(
      this.core.reviewPly(index),
    ).split(" ");
    this.reviewing = true;
    return {
      index,
      best,
      san,
      score: Number(score),
      loss: Number(loss),
      fen: this.fen,
      move: this.moves[index],
      played: this.notation[index],
    };
  }
  computerMove(level: number) {
    return this.read(
      this.core.computerMove(
        level,
        crypto.getRandomValues(new Uint32Array(1))[0],
      ),
    );
  }
  get result() {
    return results[this.core.result()];
  }
  get flag() {
    return results[this.core.flagResult()];
  }
  get san(): readonly string[] {
    return this.notation;
  }
  capturedBy(white: boolean) {
    return this.read(this.core.capturedBy(white ? 1 : 0));
  }
  get materialBalance() {
    return this.core.materialBalance();
  }
  get fen() {
    return this.read(this.core.positionFen());
  }
  get check() {
    return !!this.core.check();
  }
  get legal() {
    return this.read(this.core.legalMoves()).trim().split(" ").filter(Boolean);
  }
  pgn(result: Result = this.result) {
    return this.read(this.core.exportGame(results.indexOf(result)));
  }
}
