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
  define: { RANKED: JSON.stringify(process.env.CINES_RANKED === "on") },
});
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
const revision = hash.update(worker).update(html).digest("hex").slice(0, 16);
const versioned = (path) =>
  /\.(js|css|wasm|tsv)$/.test(path) ? path + "?v=" + revision : path;
writeFileSync("dist/index.html", html.replace(/\/play\.(js|css)/g, versioned));
writeFileSync(
  "dist/sw.js",
  'const version="cines-' +
    revision +
    '",files=' +
    JSON.stringify(["/", ...files.map(versioned)]) +
    ";\n" +
    worker,
);
