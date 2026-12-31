import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";
import { hosting } from "./hosting.mjs";
const touch = process.env.CINES_TOUCH === "1";
const live = process.env.CINES_LIVE === "1";
// Wrangler keeps admission counters in SQLite across server restarts.
// Isolate each suite without changing the public connection limit.
function testServer() {
  const dir = mkdtempSync(join(tmpdir(), "cines-test-"));
  process.once("exit", () => rmSync(dir, { force: true, recursive: true }));
  return {
    command: 'npm run dev -- --persist-to "' + dir + '"',
    port: 8787,
    timeout: 60000,
    env: { WRANGLER_SEND_METRICS: "false" },
  };
}
export default defineConfig({
  testDir: "./tests",
  workers: 1,
  timeout: live ? 45000 : 20000,
  use: {
    baseURL: live ? hosting.play.origin : "http://127.0.0.1:8787",
    ...(live ? { userAgent: "CINES-Test" } : {}),
    browserName: touch ? "webkit" : "chromium",
    isMobile: touch,
    hasTouch: touch,
  },
  testIgnore: live ? ["**/service.spec.mjs"] : [],
  webServer: live ? undefined : testServer(),
});
