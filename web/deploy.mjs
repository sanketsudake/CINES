import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const domain = "playcines.ssudake.com";
// Public web stream ID. Local builds and native packages have no destination.
process.env.CINES_GA_STREAM ??= "G-3F22H9WC2G";
const run = (tool, args) =>
  execFileSync(tool, args, {
    stdio: "inherit",
    env: { ...process.env, CINES_RANKED: "off" },
  });
run("npm", ["run", "build"]);
run("npm", ["test"]);
if (readFileSync("dist/play.js", "utf8").includes("Rated game"))
  throw Error("Ranked controls in test build");
if (process.env.CINES_GA_STREAM)
  run("wrangler", ["deploy", "--config", "metrics.jsonc"]);
run("wrangler", [
  "deploy",
  "--domain",
  domain,
  "--route",
  domain + "/*",
  "--var",
  "SITE:https://" + domain,
  "--var",
  "RANKED:off",
]);
