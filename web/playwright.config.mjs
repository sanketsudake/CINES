import { defineConfig } from "@playwright/test";
const touch = process.env.CINES_TOUCH === "1";
const live = process.env.CINES_LIVE === "1";
export default defineConfig({
  testDir: "./tests",
  workers: 1,
  timeout: live ? 45000 : 20000,
  use: {
    baseURL: live ? "https://playcines.ssudake.com" : "http://127.0.0.1:8787",
    browserName: touch ? "webkit" : "chromium",
    isMobile: touch,
    hasTouch: touch,
  },
  testIgnore: live ? ["**/service.spec.mjs"] : [],
  webServer: live
    ? undefined
    : {
        command: "npm run dev",
        port: 8787,
        reuseExistingServer: !process.env.CI,
        timeout: 60000,
        env: { WRANGLER_SEND_METRICS: "false" },
      },
});
