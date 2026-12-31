import { expect, test } from "@playwright/test";
import { buildSync } from "esbuild";
import { browserDefines } from "../hosting.mjs";

const press = (target) =>
  process.env.CINES_TOUCH === "1" ? target.tap() : target.click();
const site = "https://cines.test";
const metrics = "https://metrics.cines.test";
const tag = "https://www.googletagmanager.com/gtag/js?id=G-TEST000000";
test.use({ serviceWorkers: "block", viewport: { width: 360, height: 780 } });

// Exercise the opt-in branch only in a local fixture. No real destinations.
function fixture(entry) {
  return buildSync({
    entryPoints: ["ui/" + entry + ".ts"],
    write: false,
    bundle: true,
    format: "esm",
    define: {
      ...browserDefines({
        zone: "cines.test",
        play: { origin: site },
        metrics: { origin: metrics },
      }),
      ANALYTICS_ENABLED: "true",
      RANKED: "false",
      GA_STREAM: JSON.stringify("G-TEST000000"),
      "navigator.webdriver": "false",
    },
  }).outputFiles[0].text;
}

async function isolated(page) {
  const external = [];
  const scripts = {
    "/play.js": fixture("app"),
    "/insights.js": fixture("insights"),
  };
  await page.context().route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== site && url.origin !== metrics) {
      external.push(url.href);
      return url.href === tag
        ? route.fulfill({ contentType: "text/javascript", body: "" })
        : route.abort();
    }
    if (scripts[url.pathname])
      return route.fulfill({
        contentType: "text/javascript",
        body: scripts[url.pathname],
      });
    const path =
      (url.origin === metrics ? "dist-metrics" : "dist") +
      url.pathname +
      (url.pathname.endsWith("/") ? "index.html" : "");
    return route.fulfill({ path });
  });
  return external;
}
async function commands(page) {
  const frame = page.frame({ url: metrics + "/" });
  return (
    frame?.evaluate(() => window.dataLayer?.map((args) => Array.from(args))) ??
    []
  );
}
test("consent is optional, persists and can be withdrawn without clearing games", async ({
  page,
}, info) => {
  const requests = await isolated(page);
  await page.goto(site + "/?private=discard");
  await expect(page.locator("#status")).toHaveText("Your turn");
  await expect(page.locator("#privacy")).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("choice.png"),
    fullPage: true,
  });
  await press(page.locator("#declineAnalytics"));
  await page.reload();
  await expect(page.locator("#privacy")).toBeHidden();
  expect(requests).toEqual([]);
  await press(page.locator("#analyticsSettings"));
  await press(page.locator("#allowAnalytics"));
  await expect.poll(() => requests).toEqual([tag]);
  const frame = page.frame({ url: metrics + "/" });
  expect(
    await frame.evaluate(() => {
      try {
        return parent.document.title;
      } catch (e) {
        return e.name;
      }
    }),
  ).toBe("SecurityError");
  const data = await commands(page);
  expect(data[0]).toMatchObject([
    "consent",
    "default",
    {
      analytics_storage: "granted",
      ad_storage: "denied",
      ad_personalization: "denied",
      ad_user_data: "denied",
    },
  ]);
  const settings = {
    page_location: site + "/",
    page_referrer: "",
    cookie_domain: "none",
    allow_google_signals: false,
    send_page_view: false,
  };
  expect(data[1]).toMatchObject(["set", settings]);
  expect(data[2][0]).toBe("js");
  expect(data[3]).toMatchObject(["config", "G-TEST000000", settings]);
  await press(page.getByRole("button", { name: "Pass and play", exact: true }));
  for (const square of ["f2", "f3", "e7", "e5", "g2", "g4", "d8", "h4"])
    await press(
      page.getByRole("button", { name: new RegExp("^" + square + ",") }),
    );
  await expect(page.locator("#details")).toHaveText("Checkmate");
  const events = async () =>
    (await commands(page)).filter((c) => c[0] === "event");
  await expect
    .poll(async () => (await events()).map((e) => e[1]))
    .toEqual(["page_view", "board_ready", "game_start", "game_complete"]);
  expect((await events()).at(-1)[2]).toMatchObject({
    game_mode: "shared",
    outcome: "black",
    duration_sec: expect.any(Number),
  });
  await page.evaluate(() => {
    const target = document.querySelector(
      'iframe[title="Optional analytics"]',
    ).contentWindow;
    target.postMessage(
      { name: "secret", fields: { private: "discard" } },
      "https://metrics.cines.test",
    );
    target.postMessage(
      {
        name: "engine_reply",
        fields: {
          engine: "stockfish",
          difficulty: "discard",
          reply_ms: 21,
          moves: "f2f3",
        },
      },
      "https://metrics.cines.test",
    );
  });
  await expect
    .poll(async () => (await events()).at(-1))
    .toEqual(["event", "engine_reply", { engine: "stockfish", reply_ms: 21 }]);
  expect(JSON.stringify(await commands(page))).not.toMatch(
    /discard|secret|f2f3/,
  );
  await page.goto(site + "/#join=" + "a".repeat(32) + "." + "b".repeat(64));
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Decline" })
    .click();
  await expect.poll(() => requests.length).toBe(2);
  await expect(page.locator("#details")).toHaveText("Checkmate");
  expect(JSON.stringify(await commands(page))).not.toMatch(
    /join=|a{32}|b{64}|game_complete/,
  );
  await press(page.locator("#analyticsSettings"));
  await press(page.locator("#declineAnalytics"));
  await expect(page.locator('iframe[title="Optional analytics"]')).toHaveCount(
    0,
  );
  await page.reload();
  await expect(page.locator("#details")).toHaveText("Checkmate");
  expect(requests.length).toBe(2);
});
test("a privacy signal overrides stored permission", async ({ page }) => {
  const requests = await isolated(page);
  await page.addInitScript(() => {
    localStorage.setItem("cines.analytics.v1", "yes");
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true });
  });
  await page.goto(site);
  await expect(page.locator("#status")).toHaveText("Your turn");
  await expect(page.locator("#analyticsSettings")).toBeHidden();
  expect(requests).toEqual([]);
});

test("a game finished with analytics off stays unreported when reopened", async ({
  page,
}) => {
  const external = await isolated(page);
  const click = (name) =>
    press(page.getByRole("button", { name, exact: true }));
  await page.goto(site);
  await press(page.locator("#allowAnalytics"));
  await expect.poll(() => external.length).toBe(1);
  await click("Pass and play");
  for (const square of ["e2", "e4"])
    await press(
      page.getByRole("button", { name: new RegExp("^" + square + ",") }),
    );
  await expect
    .poll(async () => (await commands(page)).at(-1)?.[1])
    .toBe("game_start");
  await press(page.locator("#analyticsSettings"));
  await press(page.locator("#declineAnalytics"));
  await click("More");
  await click("Offer draw");
  await click("Accept draw");
  await expect(page.locator("#status")).toHaveText("Draw");
  await click("Rematch");
  await press(page.locator("#analyticsSettings"));
  await press(page.locator("#allowAnalytics"));
  await expect.poll(() => external.length).toBe(2);
  await click("More");
  await click("Recent games");
  await press(page.locator(".recent button").filter({ hasText: "e4" }));
  await expect(page.locator("#status")).toHaveText("Draw");
  expect(JSON.stringify(await commands(page))).not.toContain("game_complete");
});
