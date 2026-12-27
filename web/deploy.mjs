import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const domain = "playcines.ssudake.com";
const run = (tool, args) =>
  execFileSync(tool, args, {
    stdio: "inherit",
    env: { ...process.env, CINES_RANKED: "off" },
  });
run("npm", ["run", "build"]);
run("npm", ["test"]);
if (readFileSync("dist/play.js", "utf8").includes("Rated game"))
  throw Error("Ranked controls in test build");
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
