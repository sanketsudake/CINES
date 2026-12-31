import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

// The public hosts must be distinct, direct children of one DNS zone.
// Only validated names reach CSP headers, Worker routes and GraphQL filters.
const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
export function parseHosting({
  zone,
  playLabel,
  metricsLabel,
  playWorker,
  metricsWorker,
}) {
  const valid = (name) => typeof name === "string" && label.test(name);
  if (
    typeof zone !== "string" ||
    !zone.includes(".") ||
    !zone.split(".").every(valid) ||
    !/[a-z]$/.test(zone) ||
    ![playLabel, metricsLabel, playWorker, metricsWorker].every(valid) ||
    playLabel === metricsLabel ||
    playWorker === metricsWorker
  )
    throw Error(
      "Invalid hosting configuration. Use distinct DNS labels and Worker names.",
    );
  function target(subdomain, worker) {
    const host = subdomain + "." + zone;
    if (host.length > 253) throw Error("CINES hostname is too long");
    return { host, worker, origin: "https://" + host };
  }
  return {
    zone,
    play: target(playLabel, playWorker),
    metrics: target(metricsLabel, metricsWorker),
  };
}

export const hosting = parseHosting(
  JSON.parse(
    readFileSync(
      process.env.CINES_HOSTING_CONFIG ||
        new URL("../hosting.json", import.meta.url),
      "utf8",
    ),
  ),
);

export function browserDefines({ zone, play, metrics }) {
  return {
    CINES_SITE: JSON.stringify(play.origin),
    CINES_METRICS: JSON.stringify(metrics.origin),
    CINES_ZONE: JSON.stringify(zone),
  };
}

export function renderHeaders(template, { play, metrics }) {
  return template
    .replaceAll("{{PLAY_HOST}}", play.host)
    .replaceAll("{{METRICS_HOST}}", metrics.host);
}

export function publicStream(value = "") {
  if (value !== "" && !/^G-[A-Z0-9]{6,15}$/.test(value))
    throw Error("Invalid public Google Analytics stream ID");
  return value;
}

// Load only the public stream setting. Never import an operator's environment
// into the browser bundle. An explicit empty value disables the tag.
export function deploymentStream(
  host,
  env = process.env,
  file = new URL("./.env.deploy.local", import.meta.url),
) {
  if (env.CINES_GA_STREAM !== undefined)
    return publicStream(env.CINES_GA_STREAM);
  let local;
  try {
    local = parseEnv(readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return "";
    throw error;
  }
  return local.CINES_GA_HOST === host
    ? publicStream(local.CINES_GA_STREAM)
    : "";
}
