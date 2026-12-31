import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { hosting, deploymentStream } from "./hosting.mjs";

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== "--dry-run"))
  throw Error("Only --dry-run is supported");
const dryRun = args.length === 1;
const stream = deploymentStream(hosting.play.host);

function run(tool, args, extra = {}) {
  execFileSync(tool, args, {
    stdio: "inherit",
    env: { ...process.env, CINES_RANKED: "off", ...extra },
  });
}
function publish({ host, worker }, config, vars = []) {
  run("wrangler", [
    "deploy",
    "--config",
    config,
    "--name",
    worker,
    "--domain",
    host,
    "--route",
    host + "/*",
    ...vars,
    ...(dryRun ? ["--dry-run"] : []),
  ]);
}

run("npm", ["run", "build", "--", "--hosted"], { CINES_GA_STREAM: stream });
run("npm", ["test"]);
if (readFileSync("dist/play.js", "utf8").includes("Rated game"))
  throw Error("Ranked controls in test build");
if (stream || dryRun) publish(hosting.metrics, "metrics.jsonc");
publish(hosting.play, "wrangler.jsonc", [
  "--var",
  "SITE:" + hosting.play.origin,
  "--var",
  "RANKED:off",
]);
