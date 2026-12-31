import { build } from "esbuild";
import sharp from "sharp";
import {
  appendFileSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  cpSync,
  rmSync,
} from "node:fs";
import { createHash } from "node:crypto";
import {
  hosting,
  browserDefines,
  renderHeaders,
  publicStream,
} from "./hosting.mjs";

const stream = process.argv.includes("--hosted")
  ? publicStream(process.env.CINES_GA_STREAM)
  : "";

rmSync("dist", { recursive: true, force: true });
await import("./compile.mjs");
cpSync("public", "dist", { recursive: true });
cpSync("../assets/openings.tsv", "dist/openings.tsv");
writeFileSync(
  "dist/puzzles.tsv",
  ["mates", "tactics"]
    .map((name) => readFileSync("../assets/" + name + ".tsv", "utf8").trimEnd())
    .join("\n") + "\n",
);
cpSync("../assets/pieces", "dist/pieces", { recursive: true });
for (const size of [180, 192, 512])
  await sharp("../packaging/cines-icon.svg", { density: 300 })
    .resize(size, size)
    .png()
    .toFile("dist/icon-" + size + ".png");
for (const file of ["LICENSE", "NOTICE"])
  cpSync("../" + file, "dist/" + file + ".txt");
for (const lib of ["core", "app", "share", "haptics", "ios", "android"]) {
  const license = "node_modules/@capacitor/" + lib + "/LICENSE";
  appendFileSync(
    "dist/NOTICE.txt",
    "\n@capacitor/" + lib + "\n" + readFileSync(license, "utf8"),
  );
}
// Keep the upstream worker and WASM together, outside the initial offline download.
for (const ext of ["js", "wasm"]) {
  const file = "stockfish-19-lite-single." + ext;
  cpSync("node_modules/stockfish/bin/" + file, "dist/engines/19.0.2/" + file);
}
appendFileSync(
  "dist/NOTICE.txt",
  [
    "",
    "Stockfish.js 19 Lite single-thread engine (npm stockfish 19.0.2)",
    "Copyright 2026 Chess.com, LLC and the Stockfish contributors. GNU GPL v3.",
    "Unmodified engine and WebAssembly worker. Corresponding source and build instructions",
    "https://github.com/nmrugg/stockfish.js/tree/6ab3d63f7fe06d609b113f1caff2eac039542843",
    "Neural network by Chris Bao (sscg13)",
    "https://tests.stockfishchess.org/nns?network_name=nn-61e7af4bb97d",
    readFileSync("node_modules/stockfish/Copying.txt", "utf8"),
  ].join("\n"),
);
await build({
  entryPoints: {
    play: "ui/app.ts",
    computer: "ui/computer.ts",
    study: "ui/study-worker.ts",
  },
  outdir: "dist",
  bundle: true,
  minify: true,
  target: "es2022",
  format: "esm",
  define: {
    ...browserDefines(hosting),
    RANKED: JSON.stringify(process.env.CINES_RANKED === "on"),
    ANALYTICS_ENABLED: JSON.stringify(!!stream),
  },
});
rmSync("dist-metrics", { recursive: true, force: true });
cpSync("insights", "dist-metrics", { recursive: true });
await build({
  entryPoints: ["ui/insights.ts"],
  outdir: "dist-metrics",
  bundle: true,
  minify: true,
  target: "es2022",
  format: "esm",
  define: { ...browserDefines(hosting), GA_STREAM: JSON.stringify(stream) },
});
for (const path of ["dist/_headers", "dist-metrics/_headers"])
  writeFileSync(path, renderHeaders(readFileSync(path, "utf8"), hosting));
const files = readdirSync("dist", { recursive: true, withFileTypes: true })
  .filter(
    (entry) =>
      entry.isFile() && !["_headers", "index.html"].includes(entry.name),
  )
  .map((entry) => entry.parentPath.slice(4) + "/" + entry.name)
  .sort();
const hash = createHash("sha256");
for (const name of files) hash.update(name).update(readFileSync("dist" + name));
const worker = readFileSync("offline.js", "utf8");
const html = readFileSync("dist/index.html", "utf8");
const frame = readFileSync("dist-metrics/index.html", "utf8");
hash.update(readFileSync("dist-metrics/insights.js"));
const revision = hash
  .update(worker)
  .update(html)
  .update(frame)
  .digest("hex")
  .slice(0, 16);
const versioned = (path) =>
  /\.(js|css|wasm|tsv)$/.test(path) ? path + "?v=" + revision : path;
writeFileSync("dist/index.html", html.replace(/\/play\.(js|css)/g, versioned));
writeFileSync(
  "dist-metrics/index.html",
  frame.replace("/insights.js", versioned),
);
writeFileSync(
  "dist/sw.js",
  'const version="cines-' +
    revision +
    '",files=' +
    JSON.stringify([
      "/",
      ...files.filter((f) => !f.startsWith("/engines/")).map(versioned),
    ]) +
    ";\n" +
    worker,
);
