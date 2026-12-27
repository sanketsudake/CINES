import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
mkdirSync("dist", { recursive: true });
const sources = readdirSync("../src/core/src")
  .filter((name) => name.endsWith(".cpp"))
  .map((name) => "../src/core/src/" + name);
execFileSync(
  "em++",
  [
    "-std=c++20",
    "-O3",
    "-flto",
    "-fno-exceptions",
    "-I../src/core/include",
    ...sources,
    "bridge.cpp",
    "--no-entry",
    "-sFILESYSTEM=0",
    "-sINITIAL_MEMORY=8388608",
    "-o",
    "dist/rules.wasm",
  ],
  { stdio: "inherit" },
);
