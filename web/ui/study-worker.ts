import { Rules } from "../shared/rules";
import { parseStudy } from "../shared/study";
import { rulesUrl } from "./assets";

self.onmessage = async ({ data }) => {
  try {
    const bytes = await fetch(rulesUrl).then((r) => r.arrayBuffer());
    const rules = new Rules(await WebAssembly.compile(bytes));
    self.postMessage({ study: parseStudy(rules, data.source) });
  } catch (error) {
    self.postMessage({
      error:
        error instanceof Error ? error.message : "Could not read this game.",
    });
  }
};
