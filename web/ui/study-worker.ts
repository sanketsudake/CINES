import { Rules } from "../shared/rules";
import { parseStudy } from "../shared/study";
import { rulesUrl } from "./assets";

self.onmessage = async ({ data }) => {
  try {
    const bytes = await fetch(rulesUrl).then((r) => r.arrayBuffer());
    const rules = new Rules(await WebAssembly.compile(bytes));
    if (data.source !== undefined) {
      self.postMessage({ study: parseStudy(rules, data.source) });
      return;
    }
    if (!rules.load(data.moves, data.fen)) throw Error("Invalid game");
    const start = data.index ?? 0;
    const end = data.index === undefined ? data.moves.length : start + 1;
    for (let i = start; i < end; i++)
      self.postMessage({ row: rules.review(i) });
  } catch (error) {
    self.postMessage({
      error:
        error instanceof Error ? error.message : "Could not read this game.",
    });
  }
};
