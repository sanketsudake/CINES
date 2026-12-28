import { rulesUrl } from "./assets";
import { Rules } from "../shared/rules";

// One instance per local computer game. Only the moves cross the worker boundary.
const engine = fetch(rulesUrl)
  .then((r) => r.arrayBuffer())
  .then((bytes) => WebAssembly.compile(bytes))
  .then((module) => new Rules(module));
self.onmessage = async ({
  data,
}: MessageEvent<{ moves: string[]; level: number; fen?: string }>) => {
  try {
    const rules = await engine;
    self.postMessage(
      rules.load(data.moves, data.fen) ? rules.computerMove(data.level) : "",
    );
  } catch {
    self.postMessage("");
  }
};
