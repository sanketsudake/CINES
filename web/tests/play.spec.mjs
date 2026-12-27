import { expect, test } from "@playwright/test";
const press = (target) =>
  process.env.CINES_TOUCH === "1" ? target.tap() : target.click();
const square = (page, s) =>
  page.getByRole("button", { name: new RegExp("^" + s + ",") });
const click = (page, label) =>
  press(page.getByRole("button", { name: label, exact: true }));
async function move(page, uci) {
  await press(square(page, uci.slice(0, 2)));
  await press(square(page, uci.slice(2, 4)));
}
async function load(page, w = 390, h = 844) {
  await page.setViewportSize({ width: w, height: h });
  await page.goto("/");
  await expect(page.locator("#status")).toHaveText("White to move");
  await expect(page.locator("#board img")).toHaveCount(32);
  await expect
    .poll(() => page.evaluate(() => document.body.scrollWidth <= innerWidth))
    .toBe(true);
}
test("phone and desktop layout, keyboard, flip, undo, local archive and offline", async ({
  page,
  context,
}, info) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await load(page);
  await page.screenshot({ path: info.outputPath("phone.png"), fullPage: true });
  await square(page, "e2").focus();
  for (const key of ["Enter", "ArrowUp", "ArrowUp", "Enter"])
    await page.keyboard.press(key);
  await expect(page.locator("#score")).toContainText("e4");
  await click(page, "Flip");
  await expect(page.locator("#board button").first()).toHaveAccessibleName(
    /^h1/,
  );
  await click(page, "Undo");
  await move(page, "d2d4");
  await page.setViewportSize({ width: 1280, height: 880 });
  await page.screenshot({
    path: info.outputPath("desktop.png"),
    fullPage: true,
  });
  await expect
    .poll(
      () => page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
      { timeout: 7000 },
    )
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#score")).toContainText("d4");
  await move(page, "d7d5");
  const download = page.waitForEvent("download");
  await click(page, "Save PGN");
  const data = await (await download).createReadStream();
  let text = "";
  for await (const part of data) text += part;
  expect(text).toContain("1. d4 d5 *");
  expect(errors).toEqual([]);
});
test("promotion, underpromotion and game over", async ({ page }) => {
  await load(page, 360, 740);
  for (const m of [
    "a2a4",
    "h7h5",
    "a4a5",
    "h5h4",
    "a5a6",
    "h4h3",
    "a6b7",
    "h3g2",
    "b7a8",
  ])
    await move(page, m);
  await click(page, "Knight");
  await expect(square(page, "a8")).toHaveAccessibleName(/White knight/);
  await press(page.locator("#new"));
  await press(page.locator("dialog").getByRole("button", { name: "New game" }));
  for (const m of ["f2f3", "e7e5", "g2g4", "d8h4"]) await move(page, m);
  await expect(page.locator("#status")).toHaveText("Black wins");
  await expect(page.locator("#details")).toHaveText("Checkmate");
});
async function privateGame(browser, timed = false) {
  const a = await browser.newPage(),
    b = await browser.newPage();
  await b.addInitScript(() => {
    const WebSocketImpl = window.WebSocket;
    window.WebSocket = class extends WebSocketImpl {
      constructor(...args) {
        super(...args);
        if (String(args[0]).endsWith("/cines/web/v1"))
          window.disconnectSeat = () => this.close();
      }
    };
  });
  await load(a, 1280, 800);
  await load(b);
  await move(a, "d2d4");
  await click(a, "Play online");
  await expect(a.getByText("Rated game")).toHaveCount(0);
  await click(a, "Invite a friend");
  if (timed)
    await a
      .getByLabel("Time per player")
      .selectOption({ label: "5 minutes + 3 seconds" });
  await click(a, "Create room");
  await expect(a.locator("#status")).toHaveText("Waiting for a friend", {
    timeout: 10000,
  });
  await click(a, "Share invitation");
  const invite = await a.locator("textarea").inputValue();
  await press(a.locator("#close"));
  await click(b, "Play online");
  await click(b, "Join with invitation");
  await b.locator("textarea").fill(invite);
  await click(b, "Join room");
  await expect(b.locator("#details")).toContainText("Compare code");
  await expect(a.locator("#details")).toContainText("Compare code");
  expect(await a.locator("#details").textContent()).toEqual(
    await b.locator("#details").textContent(),
  );
  await click(a, "Ready");
  await click(b, "Ready");
  await expect(a.locator("#status")).toHaveText("Your turn");
  await expect(b.locator("#status")).toHaveText("Opponent’s turn");
  return { a, b };
}

test("White sees a notice when Black closes the private window", async ({
  browser,
}) => {
  const { a, b } = await privateGame(browser);
  await b.context().close();
  await expect(
    a.getByRole("status").filter({ hasText: "Opponent disconnected" }),
  ).toBeVisible();
  await expect(a.locator("#status")).toHaveText("Your turn");
  await move(a, "e2e4");
  await expect(a.locator("#status")).toHaveText("Opponent’s turn");
  await expect(a.locator("#presence")).toContainText("Opponent disconnected");
  await expect(a.locator("#top strong")).toHaveText("Black · Disconnected");
  await a.close();
});

test("White sees when Black confirms Leave room", async ({ browser }) => {
  const { a, b } = await privateGame(browser);
  await click(b, "Leave room");
  await press(
    b
      .locator("dialog")
      .getByRole("button", { name: "Leave room", exact: true }),
  );
  await expect(a.locator("#presence")).toContainText("Opponent left the room");
  await expect(b.locator("#mode")).toHaveText("Pass and play");
  await expect(a.locator("#status")).toHaveText("Your turn");
  await a.close();
  await b.close();
});

test("Black sees that the clock continues after White leaves", async ({
  browser,
}) => {
  const { a, b } = await privateGame(browser, true);
  await a.context().close();
  await expect(b.locator("#presence")).toContainText(
    "The clock is still running.",
  );
  await expect(b.locator("#top strong")).toHaveText("White · Disconnected");
  await click(b, "Flip");
  await expect(b.locator("#bottom strong")).toHaveText("White · Disconnected");
  await expect(b.locator("#bottom time")).not.toHaveText("5:00");
  await b.close();
});
test("two screens pair, reconnect, agree a draw and swap colours", async ({
  browser,
}) => {
  const { a, b } = await privateGame(browser);
  await b.evaluate(() => window.disconnectSeat());
  await expect(b.locator("#status")).toHaveText("Reconnecting…");
  await expect(a.locator("#presence")).toContainText("Opponent disconnected");
  await move(a, "e2e4");
  await expect(b.locator("#status")).toHaveText("Your turn", {
    timeout: 10000,
  });
  await expect(b.locator("#score")).toContainText("e4");
  await expect(a.locator("#presence")).toBeEmpty();
  await expect(a.locator("#top strong")).toHaveText("Black");

  await click(b, "Offer draw");
  await move(b, "e7e5");
  await click(a, "Accept draw");
  await expect(b.locator("#status")).toHaveText("Draw");
  await click(a, "Rematch");
  await click(b, "Rematch");
  await expect(b.locator("#status")).toHaveText("Play as White");
  await click(a, "Leave room");
  await expect(b.locator("#status")).toHaveText("Room closed");
  await click(a, "Local board");
  await expect(a.locator("#score")).toContainText("d4");
  await a.close();
  await b.close();
});
