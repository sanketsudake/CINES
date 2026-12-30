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
async function loadPassAndPlay(page, w, h) {
  await loadComputer(page, w, h);
  await click(page, "Pass and play");
  await expect(page.locator("#status")).toHaveText("White to move");
}
async function startBuiltIn(page) {
  await click(page, "Change settings");
  await click(page, "Built-in");
  await click(page, "Start game");
}
async function loadComputer(page, w = 390, h = 844) {
  await page.setViewportSize({ width: w, height: h });
  await page.goto("/");
  await expect(page.locator("#status")).toHaveText("Your turn");
  await expect(page.locator("#board img")).toHaveCount(32);
  await page
    .locator("#board img")
    .evaluateAll((images) => Promise.all(images.map((i) => i.decode())));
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
  await loadPassAndPlay(page);
  await page.screenshot({ path: info.outputPath("phone.png"), fullPage: true });
  await square(page, "e2").focus();
  for (const key of ["Enter", "ArrowUp", "ArrowUp", "Enter"])
    await page.keyboard.press(key);
  await expect(page.locator("#score")).toContainText("e4");
  await page.keyboard.press("F6");
  await expect(square(page, "e4")).toBeFocused();
  await page.keyboard.press("f");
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
test("captured pieces and material follow flip, undo, saved games and recapture", async ({
  page,
}, info) => {
  await loadPassAndPlay(page);
  const top = page.locator("#top .captures");
  const bottom = page.locator("#bottom .captures");
  await expect(bottom).toBeHidden();
  for (const m of ["e2e4", "d7d5", "e4d5"]) await move(page, m);
  await expect(bottom.locator("img")).toHaveAttribute(
    "src",
    "/pieces/pawn_black.svg",
  );
  await expect(bottom).toHaveAccessibleName(
    "White captured 1 black pawn. White leads by 1 point.",
  );
  await expect(bottom.locator("b")).toHaveText("+1");
  await expect(top).toBeHidden();
  await click(page, "Flip");
  await expect(top.locator("b")).toHaveText("+1");
  await expect(bottom).toBeHidden();
  await click(page, "Undo");
  await expect(top).toBeHidden();
  await move(page, "e4d5");
  await move(page, "c7c6");
  await move(page, "d5c6");
  await page.reload();
  await expect(bottom.locator("span")).toHaveText("×2");
  await expect(bottom.locator("b")).toHaveText("+2");
  await move(page, "b7c6");
  await expect(top.locator("img")).toHaveAttribute(
    "src",
    "/pieces/pawn_white.svg",
  );
  await expect(top.locator("b")).toHaveCount(0);
  await expect(bottom.locator("b")).toHaveText("+1");
  await checkSquares(page);
  await page.screenshot({ path: info.outputPath("captures.png") });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 320, height: 640 });
  await checkSquares(page);
  await page.screenshot({ path: info.outputPath("captures-dark.png") });
});

test("an existing computer game restores captures for the correct side", async ({
  page,
}) => {
  await loadPassAndPlay(page);
  await page.evaluate(() =>
    localStorage.setItem(
      "cines.game.v1",
      JSON.stringify({
        moves: ["e2e4", "a7a6", "e4e5", "d7d5", "e5d6"],
        opponent: { humanWhite: false, level: 1 },
      }),
    ),
  );
  await page.reload();
  await expect(page.locator("#top strong")).toContainText("White · Computer");
  await expect(page.locator("#top .captures b")).toHaveText("+1");
  await move(page, "c7d6");
  await expect(page.locator("#bottom .captures img")).toHaveAttribute(
    "src",
    "/pieces/pawn_white.svg",
  );
  await click(page, "Undo");
  await expect(page.locator("#bottom .captures")).toBeHidden();
  await expect(page.locator("#top .captures b")).toHaveText("+1");
});

test("promotion, underpromotion and game over", async ({ page }) => {
  await loadPassAndPlay(page, 360, 740);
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
  await expect(page.locator("#bottom .captures")).toHaveAccessibleName(
    "White captured 1 black rook, 1 black pawn. White leads by 7 points.",
  );
  await expect(page.locator("#top .captures")).toHaveAccessibleName(
    "Black captured 1 white pawn.",
  );
  await press(page.locator("#new"));
  await press(
    page.locator("dialog").getByRole("button", { name: "Pass and play" }),
  );
  await expect(page.locator(".captures img")).toHaveCount(0);
  for (const m of ["f2f3", "e7e5", "g2g4", "d8h4"]) await move(page, m);
  await expect(page.locator("#status")).toHaveText("Black wins");
  await expect(page.locator("#details")).toHaveText("Checkmate");
  await click(page, "Review");
  await page.keyboard.press("End");
  await expect(page.locator("#status")).toHaveText("Black wins");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator("#status")).toHaveText("After 2. g4");
  await page.keyboard.press("Escape");
  await expect(page.locator("#details")).toHaveText("Checkmate");
});
// Safari can give individual rows extra height even when the outer board is square.
async function checkSquares(page) {
  const metrics = await page.locator("#board").evaluate((board) => {
    const box = board.getBoundingClientRect();
    const size = box.width / 8;
    const cells = Array.from(board.querySelectorAll(".cell"), (cell, i) => {
      const rect = cell.getBoundingClientRect();
      return Math.max(
        Math.abs(rect.width - size),
        Math.abs(rect.height - size),
        Math.abs(rect.left - box.left - (i % 8) * size),
        Math.abs(rect.top - box.top - Math.floor(i / 8) * size),
      );
    });
    return {
      size,
      count: cells.length,
      error: Math.max(Math.abs(box.height - box.width), ...cells),
    };
  });
  expect(metrics.count).toBe(64);
  expect(metrics.size).toBeGreaterThan(0);
  expect(metrics.error).toBeLessThanOrEqual(1);
}

test("ranks stay equal when two squares have intrinsic content", async ({
  page,
}) => {
  await loadPassAndPlay(page);
  await page.locator("#board").evaluate((board) => {
    // Simulate a square of in-flow content in ranks 5 and 1 on a 390px phone.
    for (const index of [24, 56]) {
      const item = document.createElement("i");
      item.style.display = "block";
      item.style.height = board.getBoundingClientRect().width / 8 + "px";
      board.children[index].append(item);
    }
  });
  await checkSquares(page);
});

async function privateGame(browser, { timed = false, phone = false } = {}) {
  const a = await browser.newPage({
      userAgent: "CINES-Test",
      ...(phone
        ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 }
        : {}),
    }),
    b = await browser.newPage({ userAgent: "CINES-Test" });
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
  await a.addInitScript(() => {
    Object.defineProperty(navigator, "share", {
      value: async ({ url }) => {
        window.shared = url;
      },
    });
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text) => {
          if (window.blockCopy) throw new Error("clipboard unavailable");
          window.copied = text;
        },
      },
    });
  });
  if (phone) await loadPassAndPlay(a);
  else await loadPassAndPlay(a, 1280, 800);
  await checkSquares(a);
  await b.setViewportSize({ width: 390, height: 844 });
  await move(a, "d2d4");
  await expect(a.getByText("Rated game")).toHaveCount(0);
  await click(a, "Invite a friend");
  const sides = a.getByRole("group", { name: "Your pieces" });
  await expect(sides.getByRole("radio", { name: "White" })).toBeChecked();
  await expect(sides.getByRole("radio", { name: "Random" })).toBeVisible();
  if (timed)
    await a
      .getByLabel("Time per player")
      .selectOption({ label: "5 minutes + 3 seconds" });
  await click(a, "Create room");
  await expect(a.locator("#status")).toHaveText("Waiting for a friend", {
    timeout: 10000,
  });
  await checkSquares(a);
  await click(a, "Copy link");
  await expect(a.locator("#shareStatus")).toContainText("Link copied");
  const link = await a.evaluate(() => window.copied);
  expect(link.startsWith(new URL(a.url()).origin + "/#join=")).toBe(true);
  await click(a, "Share link");
  await checkSquares(a);
  if (phone) {
    for (const [width, height] of [
      [844, 390],
      [390, 710],
      [390, 844],
    ]) {
      await a.setViewportSize({ width, height });
      await checkSquares(a);
    }
  }
  expect(await a.evaluate(() => window.shared === window.copied)).toBe(true);
  if (timed) {
    await a.evaluate(() => {
      window.blockCopy = true;
    });
    await click(a, "Copy link");
    expect(
      await a.locator("textarea").evaluate((t) => t.value === window.copied),
    ).toBe(true);
    await click(a, "Done");
    await loadPassAndPlay(b);
    await click(a, "Show code");
    const code = await a.locator("textarea").inputValue();
    await click(a, "Done");
    await click(b, "Join game");
    await b.locator("textarea").fill(code);
    await click(b, "Join room");
  } else {
    let opened = false,
      leaked = false;
    b.on("websocket", () => {
      opened = true;
    });
    b.on("request", (r) => {
      if (r.url().includes(link.split(".").at(-1))) leaked = true;
    });
    await b.goto(link);
    await expect(
      b.getByRole("dialog", { name: "Chess invitation" }),
    ).toBeVisible();
    expect(new URL(b.url()).hash).toBe("");
    expect(opened).toBe(false);
    expect(leaked).toBe(false);
    expect(
      await b.evaluate(
        (secret) =>
          JSON.stringify([
            localStorage,
            sessionStorage,
            history.state,
          ]).includes(secret),
        link.split(".").at(-1),
      ),
    ).toBe(false);
    await press(b.locator("dialog").getByRole("button", { name: "Join game" }));
  }
  await expect(b.locator("#details")).toContainText("Compare code");
  await expect(a.locator("#details")).toContainText("Compare code");
  expect(await a.locator("#details").textContent()).toEqual(
    await b.locator("#details").textContent(),
  );
  await expect(a.locator("#details")).toHaveText(
    /Compare code\s+([0-9A-F]{4}\s+){7}[0-9A-F]{4}/,
  );
  await expect(a.getByText("Copy link")).toHaveCount(0);
  await click(a, "Ready");
  await click(b, "Ready");
  await expect(a.locator("#status")).toHaveText("Your turn");
  await expect(a.locator("#more")).toBeHidden();
  await expect(a.locator("#review")).toBeHidden();
  await expect(a.locator("#score button")).toHaveCount(0);
  await expect(b.locator("#status")).toHaveText("Opponent’s turn");
  await checkSquares(a);
  await checkSquares(b);
  return { a, b };
}

test("a delayed clock or a sync at flag fall cannot undo a verified game", async ({
  page,
}) => {
  await page.addInitScript(() => {
    // Control the arrival order without opening a room on the network.
    window.WebSocket = class {
      static OPEN = 1;
      readyState = 1;
      constructor(url, protocol) {
        this.protocol = protocol;
        this.url = url;
        window.seat = this;
        this.sent = [];
        setTimeout(() => this.onopen());
      }
      send(value) {
        this.sent.push(JSON.parse(value));
      }
      close() {
        this.readyState = 3;
      }
      emit(type, fields) {
        this.onmessage({ data: JSON.stringify({ v: 1, type, ...fields }) });
      }
    };
  });
  await loadPassAndPlay(page);
  await click(page, "Invite a friend");
  await click(page, "Create room");
  await page.waitForFunction(() => window.seat?.sent.length);
  await page.evaluate(() => {
    const ws = window.seat;
    const room = "c".repeat(32),
      game = "b".repeat(32);
    ws.emit("bound", { id: ws.sent[0].id, room, seat: "creator" });
    ws.state = {
      room,
      game,
      serial: 2,
      phase: "waiting",
      parent: "",
      assignment: "a".repeat(32),
      white: "creator",
      initialMs: 60000,
      incrementMs: 0,
      whiteMs: 60000,
      blackMs: 60000,
      moves: [],
      rev: 0,
      offers: [],
      ready: [],
      votes: [],
      result: "*",
      reason: "none",
    };
    ws.emit("state", ws.state);
  });
  await click(page, "Ready");
  await page.evaluate(() => {
    const ws = window.seat;
    const { room, game } = ws.state;
    ws.emit("receipt", {
      room,
      game,
      id: ws.sent.at(-1).id,
      serial: 3,
      rev: 0,
    });
    Object.assign(ws.state, { serial: 4, phase: "live" });
    ws.emit("state", ws.state);
    for (const leftMs of [55000, 60000])
      ws.emit("clock", { room, game, rev: 0, leftMs });
  });
  await expect(page.locator("#bottom time")).toHaveText(/0:5[45]/);
  await page.evaluate(() => {
    const ws = window.seat;
    ws.emit("state", { ...ws.state, serial: 5, moves: ["e2e4"], rev: 1 });
  });
  await expect(page.locator("#status")).toHaveText("Checking game…");
  expect(await page.evaluate(() => window.seat.sent.at(-1).type)).toBe("sync");
  await page.evaluate(() => {
    const ws = window.seat;
    ws.emit("state", ws.state);
    document.dispatchEvent(new Event("visibilitychange"));
    ws.emit("error", { code: "closed", id: ws.sent.at(-1).id });
    ws.emit("state", {
      ...ws.state,
      serial: 5,
      phase: "final",
      rev: 1,
      whiteMs: 0,
      reason: "flag",
      result: "0-1",
    });
  });
  await expect(page.locator("#status")).toHaveText("Black wins");
  await expect(page.locator("#details")).toHaveText("Time expired");
});

test("White sees a notice when Black closes the private window", async ({
  browser,
}) => {
  const { a, b } = await privateGame(browser, { phone: true });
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
  await expect(b.locator("#mode")).toHaveText("Stockfish 19 · Casual");
  await expect(a.locator("#status")).toHaveText("Your turn");
  await a.close();
  await b.close();
});

test("Black sees that the clock continues after White leaves", async ({
  browser,
}) => {
  const { a, b } = await privateGame(browser, { timed: true });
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
  await b.evaluate(() => {
    location.hash = "#join=invalid";
  });
  await click(b, "Back to game");
  await expect(b.locator("#status")).toHaveText("Opponent’s turn");
  await b.evaluate(() => window.disconnectSeat());
  await expect(b.locator("#status")).toHaveText("Reconnecting…");
  await expect(a.locator("#presence")).toContainText("Opponent disconnected");
  await move(a, "e2e4");
  await expect(b.locator("#status")).toHaveText("Your turn", {
    timeout: 10000,
  });
  await expect(b.locator("#score")).toContainText("e4");
  await expect(b.locator("#score button")).toHaveCount(0);
  await b.keyboard.press("Control+z");
  await expect(b.locator("#score")).toContainText("e4");
  await expect(a.locator("#presence")).toBeEmpty();
  await expect(a.locator("#top strong")).toHaveText("Black");

  await move(b, "d7d5");
  await expect(a.locator("#status")).toHaveText("Your turn");
  await move(a, "e4d5");
  await expect(a.locator("#bottom .captures b")).toHaveText("+1");
  await expect(b.locator("#top .captures b")).toHaveText("+1");
  await click(b, "Offer draw");
  await move(b, "d8d5");
  await expect(a.locator(".captures img")).toHaveCount(2);
  await expect(b.locator(".captures b")).toHaveCount(0);
  await click(a, "Offer draw");
  await click(a, "Accept draw");
  await expect(b.locator("#status")).toHaveText("Draw");
  await click(a, "Rematch");
  await click(b, "Rematch");
  await expect(b.locator("#status")).toHaveText("Play as White");
  await expect(b.locator(".captures img")).toHaveCount(0);
  await click(a, "Ready");
  await click(b, "Ready");
  await expect(b.locator("#status")).toHaveText("Your turn");
  await click(b, "Mark board");
  await move(b, "d2d4");
  await expect(b.locator("#marks path")).toHaveCount(1);
  await expect(a.locator("#marks path")).toHaveCount(0);
  await click(b, "Done");
  await move(b, "e2e4");
  await expect(a.locator("#status")).toHaveText("Your turn");
  await expect(a.getByRole("button", { name: "Offer draw" })).toBeVisible();
  await move(a, "e7e5");
  await expect(b.locator("#status")).toHaveText("Your turn");
  await expect(b.getByRole("button", { name: "Accept draw" })).toHaveCount(0);
  await click(b, "Resign");
  await b.evaluate(() => window.disconnectSeat());
  await expect(b.locator("#sheet")).not.toBeVisible();
  await expect(b.locator("#status")).toHaveText("Your turn", {
    timeout: 10000,
  });
  await click(b, "Resign");
  await press(b.getByRole("dialog").getByRole("button", { name: "Resign" }));
  await click(b, "Rematch");
  await click(a, "Rematch");
  await expect(a.locator("#status")).toHaveText("Play as White");
  await click(a, "Leave room");
  await expect(b.locator("#status")).toHaveText("Room closed");
  await click(a, "Local board");
  await expect(a.locator("#score")).toContainText("d4");
  await a.close();
  await b.close();
});

test("piece toggle and four-step slider work by touch and keyboard", async ({
  page,
}, info) => {
  await loadPassAndPlay(page, 390, 844);
  await click(page, "Play computer");
  const sides = page.getByRole("group", { name: "Your pieces" });
  const white = sides.getByRole("radio", { name: "White" });
  const black = sides.getByRole("radio", { name: "Black" });
  const slider = page.getByRole("slider", { name: "Difficulty" });
  await expect(sides.getByRole("radio")).toHaveCount(3);
  await expect(white).toBeChecked();
  await expect(slider).toHaveAttribute("aria-valuetext", "Casual");
  await page
    .locator("dialog")
    .screenshot({ path: info.outputPath("computer.png") });
  await white.press("ArrowRight");
  await expect(black).toBeChecked();
  await expect(white).not.toBeChecked();
  await slider.press("Home");
  for (const [i, name] of [
    "Beginner",
    "Casual",
    "Intermediate",
    "Advanced",
  ].entries()) {
    if (i) await slider.press("ArrowRight");
    await expect(slider).toHaveValue(String(i));
    await expect(slider).toHaveAttribute("aria-valuetext", name);
    await expect(page.locator(".difficulty strong")).toHaveText(name);
  }
  const box = await slider.boundingBox();
  await (process.env.CINES_TOUCH === "1"
    ? slider.tap({ position: { x: box.width / 3, y: 24 } })
    : slider.click({ position: { x: box.width / 3, y: 24 } }));
  await expect(slider).toHaveValue("1");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 320, height: 568 });
  await slider.press("ArrowRight");
  await page
    .locator("dialog")
    .screenshot({ path: info.outputPath("computer-dark.png") });
  await expect(
    page.locator("dialog").evaluate((d) => d.scrollWidth <= d.clientWidth),
  ).resolves.toBe(true);
  await click(page, "Close");
  await click(page, "Invite a friend");
  await press(page.getByRole("radio", { name: "Random" }));
  await expect(page.getByRole("radio", { name: "Random" })).toBeChecked();
  await expect(page.getByRole("slider")).toHaveCount(0);
  await page
    .locator("dialog")
    .screenshot({ path: info.outputPath("invite-dark.png") });
});

test("computer plays offline, restores both colours and undoes a turn", async ({
  page,
  context,
}) => {
  await loadComputer(page, 375, 740);
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), {
      timeout: 7000,
    })
    .toBe(true);
  await context.setOffline(true);
  await startBuiltIn(page);
  await expect(page.locator("#bottom")).toContainText("White · You");
  await move(page, "e2e4");
  await expect(page.locator("#score span")).toHaveCount(3);
  await expect(page.locator("#status")).toHaveText("Your turn");
  await page.reload();
  await expect(page.locator("#mode")).toHaveText("Computer · Casual");
  await click(page, "Undo");
  await expect(page.locator("#score")).toBeEmpty();
  await click(page, "Change settings");
  await press(page.getByRole("radio", { name: "Black" }));
  const slider = page.getByRole("slider", { name: "Difficulty" });
  await slider.press("End");
  await expect(slider).toHaveAttribute("aria-valuetext", "Advanced");
  await click(page, "Start game");
  await expect(page.locator("#status")).toHaveText("Your turn");
  await expect(page.locator("#bottom")).toContainText("Black · You");
  await expect(page.locator("#mode")).toHaveText("Computer · Advanced");
  await expect(page.locator("#score span")).toHaveCount(2);
  await expect(page.locator("#undo")).toBeDisabled();
  await move(page, "e7e5");
  await expect(page.locator("#score span")).toHaveCount(5);
  await click(page, "Undo");
  await expect(page.locator("#score span")).toHaveCount(2);
  await click(page, "New game");
  await click(page, "Pass and play");
  await expect(page.locator("#mode")).toHaveText("Pass and play");
  await expect(page.locator("#score")).toBeEmpty();
});

test("malformed and foreign invitations keep the board and never connect", async ({
  page,
}, info) => {
  let opened = false;
  page.on("websocket", () => {
    opened = true;
  });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await loadPassAndPlay(page, 375, 667);
  await page.screenshot({ path: info.outputPath("night.png"), fullPage: true });
  await move(page, "d2d4");
  await page.evaluate(() => {
    location.hash = "#join=incomplete";
  });
  await expect(page.getByText(/link is incomplete/)).toBeVisible();
  expect(new URL(page.url()).hash).toBe("");
  const fragment = "#join=" + "a".repeat(32) + "." + "b".repeat(64);
  await page.locator("textarea").fill("https://example.com/" + fragment);
  await click(page, "Join room");
  expect(
    await page.locator("textarea").evaluate((t) => t.validity.customError),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await page.evaluate((hash) => {
    location.hash = hash;
  }, fragment);
  await click(page, "Decline");
  await expect(page.locator("#score")).toContainText("d4");
  expect(opened).toBe(false);
  await page.setViewportSize({ width: 740, height: 360 });
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
});

test("an old computer reply cannot play after undo", async ({ page }) => {
  await page.addInitScript(() => {
    window.Worker = class {
      terminate() {}
      postMessage() {
        window.lateReply = () => this.onmessage({ data: "d2d4" });
      }
    };
  });
  await loadComputer(page);
  await startBuiltIn(page);
  await move(page, "e2e4");
  await expect(page.locator("#status")).toHaveText("Computer is thinking…");
  await click(page, "Undo");
  await page.evaluate(() => window.lateReply());
  await expect(page.locator("#score")).toBeEmpty();
  await expect(page.locator("#status")).toHaveText("Your turn");
});

async function openRecent(page) {
  await click(page, "More");
  await click(page, "Recent games");
}

test("board controls wait for the chess rules before accepting input", async ({
  page,
}) => {
  let resume;
  const ready = new Promise((resolve) => {
    resume = resolve;
  });
  await page.route("**/rules.wasm*", async (route) => {
    await ready;
    await route.continue();
  });
  await page.goto("/");
  const controls = ["more", "new", "flip", "online", "help"];
  try {
    await expect(page.locator("#status")).toHaveText("Loading board…");
    for (const id of controls)
      await expect(page.locator("#" + id)).toBeDisabled();
  } finally {
    resume();
  }
  await openRecent(page);
  await expect(page.locator("#title")).toHaveText("Recent games");
  await click(page, "Close");
  for (const id of controls) await expect(page.locator("#" + id)).toBeEnabled();
});

test("local results, rematch and earlier games survive a reload", async ({
  page,
}, info) => {
  await loadPassAndPlay(page, 360, 740);
  await move(page, "e2e4");
  await click(page, "More");
  await click(page, "Offer draw");
  await click(page, "Decline");
  await expect(page.locator("#status")).toHaveText("Black to move");
  await click(page, "More");
  await click(page, "Offer draw");
  await click(page, "Accept draw");
  await expect(page.locator("#details")).toHaveText("Draw agreed");
  await page.reload();
  await expect(page.locator("#status")).toHaveText("Draw");
  await click(page, "Rematch");
  await expect(page.locator("#score")).toBeEmpty();
  await click(page, "Play computer");
  await click(page, "Start game");
  await click(page, "More");
  await expect(page.getByText("Offer draw")).toHaveCount(0);
  await click(page, "Resign");
  await click(page, "Keep playing");
  await expect(page.locator("#status")).toHaveText("Your turn");
  await click(page, "More");
  await click(page, "Resign");
  await press(
    page.locator("dialog").getByRole("button", { name: "Resign", exact: true }),
  );
  await expect(page.locator("#status")).toHaveText("Black wins");
  await expect(page.locator("#details")).toHaveText("Resignation");
  await expect(page.locator("#export")).toBeEnabled();
  await page.reload();
  await openRecent(page);
  await expect(page.locator("#options")).toContainText(
    "you won 0, drew 0 and lost 1",
  );
  const rows = page.locator(".recent button");
  await expect(rows).toHaveCount(2);
  await page
    .locator("dialog")
    .screenshot({ path: info.outputPath("recent.png") });
  await press(rows.filter({ hasText: "e4" }));
  await expect(page.locator("#status")).toHaveText("Draw");
  await expect(page.locator("#score")).toContainText("e4");
  await openRecent(page);
  await click(page, "Clear history");
  await click(page, "Clear history");
  await openRecent(page);
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("e4");
});

test("different continuations in two tabs remain available", async ({
  page,
  context,
}) => {
  await loadPassAndPlay(page);
  await move(page, "e2e4");
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.locator("#status")).toHaveText("Black to move");
  await move(page, "e7e5");
  await move(other, "c7c5");
  await openRecent(other);
  await expect(other.locator(".recent button")).toHaveCount(2);
  await press(other.locator(".recent button").filter({ hasText: "e4 e5" }));
  await expect(other.locator("#score")).toContainText("e5");
  await other.reload();
  await openRecent(other);
  await expect(other.locator(".recent button")).toHaveCount(2);
  await expect(other.locator(".recent")).toContainText("e4 c5");
  await other.close();
});

test("a full local store warns before discarding an unsaved game", async ({
  page,
}) => {
  await loadPassAndPlay(page);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error("Storage full");
    };
  });
  await move(page, "d2d4");
  await expect(page.locator("#notice")).toContainText("Storage unavailable");
  await click(page, "New game");
  await press(
    page.locator("dialog").getByRole("button", { name: "Pass and play" }),
  );
  await expect(page.locator("#title")).toHaveText("Replace unsaved game?");
  await click(page, "Keep playing");
  await expect(page.locator("#score")).toContainText("d4");
});

test("review shows the right position and keeps the full PGN and original line", async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value) => {
          window.copied = value;
        },
      },
    });
  });
  await loadPassAndPlay(page, 390, 844);
  for (const uci of ["e2e4", "d7d5", "e4d5", "d8d5"]) await move(page, uci);
  const snapshot = () =>
    page.evaluate(() => localStorage.getItem("cines.game.v1"));
  const original = await snapshot();
  await click(page, "Review");
  await expect(page.locator("#status")).toHaveText("Starting position");
  await expect(page.locator(".captures img")).toHaveCount(0);
  await expect(page.locator("#undo")).toBeDisabled();
  await move(page, "d2d4");
  await expect(page.locator("#status")).toHaveText("Starting position");
  await click(page, "Next move");
  await expect(page.locator("#score [aria-current]")).toHaveText("e4");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#score [aria-current]")).toHaveText("d5");
  await press(page.locator("#score button").filter({ hasText: "exd5" }));
  await expect(page.locator("#bottom .captures b")).toHaveText("+1");
  await expect(page.locator("#top .captures")).toBeHidden();
  await page.screenshot({
    path: info.outputPath("replay.png"),
    fullPage: true,
  });
  await click(page, "More");
  await expect(page.getByText("Hint", { exact: true })).toHaveCount(0);
  await click(page, "Copy FEN");
  await expect
    .poll(() => page.evaluate(() => window.copied))
    .toContain(" b KQkq - 0 2");
  await click(page, "More");
  await click(page, "Copy PGN");
  await expect
    .poll(() => page.evaluate(() => window.copied))
    .toContain("1. e4 d5 2. exd5 Qxd5 *");
  await click(page, "Previous move");
  await click(page, "Back to game");
  await expect(page.locator(".captures img")).toHaveCount(2);
  expect(await snapshot()).toBe(original);
  await click(page, "Undo");
  await click(page, "More");
  await click(page, "Redo");
  await expect(page.locator(".captures img")).toHaveCount(2);
  await page.keyboard.press("Control+z");
  await expect(page.locator("#score")).not.toContainText("Qxd5");
  await page.keyboard.press("Control+Shift+z");
  await expect(page.locator("#score")).toContainText("Qxd5");
  await press(page.locator("#score button").first());
  await click(page, "More");
  await click(page, "Play from here");
  await expect(page.locator("#status")).toHaveText("Black to move");
  await move(page, "c7c5");
  await openRecent(page);
  await expect(page.locator(".recent button")).toHaveCount(2);
  await expect(page.locator(".recent")).toContainText("Qxd5");
  await expect(page.locator(".recent")).toContainText("e4 c5");
});

test("a local hint works offline without playing a move or changing the save", async ({
  page,
  context,
}, info) => {
  await loadComputer(page, 320, 640);
  await startBuiltIn(page);
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await context.setOffline(true);
  await click(page, "More");
  await page
    .locator("dialog")
    .screenshot({ path: info.outputPath("tools.png") });
  await click(page, "Hint");
  await expect(page.locator("#details")).toHaveText(
    /Try [a-h][1-8] to [a-h][1-8]/,
  );
  await expect(page.locator(".cell.hint")).toHaveCount(2);
  await expect(page.locator("#score")).toBeEmpty();
  const suggested = (await page.locator("#details").textContent()).match(
    /[a-h][1-8]/g,
  );
  await move(page, suggested.join(""));
  await expect(page.locator(".cell.hint")).toHaveCount(0);
  await expect(page.locator("#score span")).toHaveCount(3);
  const line = await page.locator("#score").textContent();
  await click(page, "Undo");
  await click(page, "More");
  await click(page, "Redo");
  await expect(page.locator("#score")).toHaveText(line);
  await click(page, "Undo");
  await move(page, "e2e4");
  await expect(page.locator("#status")).toHaveText("Your turn");
  await click(page, "More");
  await expect(page.getByText("Redo", { exact: true })).toHaveCount(0);
});

test("a late hint cannot change a new position and clipboard fallback selects the PGN", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.Worker = class {
      terminate() {}
      postMessage() {
        window.lateHint = () => this.onmessage({ data: "d2d4" });
      }
    };
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });
  });
  await loadPassAndPlay(page);
  await click(page, "More");
  await click(page, "Hint");
  await move(page, "c2c4");
  await page.evaluate(() => window.lateHint());
  await expect(page.locator(".cell.hint")).toHaveCount(0);
  await expect(page.locator("#details")).toBeEmpty();
  await click(page, "More");
  await click(page, "Copy PGN");
  const field = page.getByLabel("PGN", { exact: true });
  await expect(field).toHaveValue(/1\. c4 \*/);
  await expect(
    field.evaluate(
      (t) => t.selectionStart === 0 && t.selectionEnd === t.value.length,
    ),
  ).resolves.toBe(true);
});

test("recent games keep the latest 50 entries and reject illegal saved moves", async ({
  page,
}) => {
  await loadPassAndPlay(page);
  await move(page, "d2d4");
  await page.evaluate(() => {
    const game = JSON.parse(localStorage.getItem("cines.game.v1"));
    localStorage.setItem(
      "cines.recent.v1",
      JSON.stringify(
        Array.from({ length: 50 }, (_, i) => ({
          ...game,
          key: i.toString(16).padStart(32, "0"),
          updated: game.updated - i - 1,
          opening: i ? "e4" : "e5",
          moves: i ? ["e2e4"] : ["e2e5"],
        })),
      ),
    );
  });
  await openRecent(page);
  const rows = page.locator(".recent button");
  await expect(rows).toHaveCount(50);
  await press(rows.nth(1));
  await expect(page.locator("#title")).toHaveText("Cannot open game");
  await click(page, "Close");
  await move(page, "d7d5");
  await expect(page.locator("#score")).toContainText("d5");
  await click(page, "New game");
  await press(
    page.locator("dialog").getByRole("button", { name: "Pass and play" }),
  );
  await move(page, "g1f3");
  await openRecent(page);
  await expect(rows).toHaveCount(50);
  await expect(rows.nth(1)).toContainText("d4 d5");
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("cines.recent.v1")).length,
    ),
  ).toBe(49);
});

test("local clocks add the increment, survive reload and stop on timeout", async ({
  page,
}) => {
  await loadPassAndPlay(page);
  await click(page, "New game");
  await click(page, "3 + 2");
  await click(page, "Pass and play");
  await expect(page.locator("#top time")).toHaveText("3:00");
  await square(page, "e2").focus();
  await page.keyboard.press("t");
  await expect(page.locator("#readout")).toContainText("White to move. White");
  await expect(page.locator("#readout")).toContainText("Black 3:00.");
  await page.keyboard.press("f");
  await expect(page.locator("#board button").first()).toHaveAccessibleName(
    /^h1/,
  );
  await click(page, "Flip");
  await move(page, "e2e4");
  await expect(page.locator("#undo")).toBeDisabled();
  await expect(page.locator("#review")).toBeHidden();
  await expect(page.locator("#score button")).toHaveCount(0);
  const clock = () =>
    page.evaluate(
      () => JSON.parse(localStorage.getItem("cines.game.v1")).clock,
    );
  expect((await clock()).white).toBeGreaterThan(180000);
  await click(page, "More");
  await expect(page.getByText("Hint", { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.locator("#status")).toHaveText("Black to move");
  await click(page, "Flip");
  await expect(page.locator("#top time")).toHaveText(/3:0[12]/);
  await click(page, "New game");
  await click(page, "Custom");
  await page.getByLabel("Start (seconds)").fill("1");
  await press(
    page
      .locator("dialog")
      .getByRole("button", { name: "Pass and play", exact: true }),
  );
  await expect(page.locator("#details")).toHaveText("Time expired");
  await expect(page.locator("#status")).toHaveText("Black wins");
  await expect(page.locator("#bottom time")).toHaveText("0:00");
  await page.reload();
  await expect(page.locator("#status")).toHaveText("Black wins");
  await click(page, "Rematch");
  await expect(page.locator("#details")).toHaveText("Time expired");
  await openRecent(page);
  await expect(page.locator(".recent button")).toHaveCount(3);
});

test("FEN editor starts a black move, restores numbering and protects against bad positions", async ({
  page,
}, info) => {
  await loadPassAndPlay(page);
  await click(page, "Study");
  await click(page, "Set up position");
  const input = page.getByLabel("Position (FEN)");
  await input.fill("8/8/8/8/8/8/8/8 b - - 0 1");
  await click(page, "Play position");
  await expect(page.locator("#options [role=status]")).toContainText(
    "Check the FEN",
  );
  await input.fill("4k2r/8/8/8/8/8/8/4K3 b k - 0 12");
  await click(page, "Update board");
  await expect(page.locator(".diagram img")).toHaveCount(3);
  await page.screenshot({ path: info.outputPath("editor.png") });
  await click(page, "Play position");
  await expect(page.locator("#status")).toHaveText("Black to move");
  await move(page, "e8g8");
  await expect(page.locator("#score")).toContainText("12.…O-O");
  await page.reload();
  await expect(page.locator("#status")).toHaveText("White to move");
  await press(page.locator("#score button").first());
  await expect(page.locator("#status")).toHaveText("After 12… O-O");
  await click(page, "Back to game");
  await click(page, "Undo");
  await expect(page.locator("#score")).toBeEmpty();
  await expect(page.locator("#status")).toHaveText("Black to move");
});
test("a draw with check is not mate and a terminal PGN variation is a study", async ({
  page,
}) => {
  await loadPassAndPlay(page);
  await click(page, "Study");
  await click(page, "Set up position");
  await page
    .getByLabel("Position (FEN)")
    .fill("7k/8/8/8/8/8/R7/K7 w - - 99 51");
  await click(page, "Play position");
  await move(page, "a2a8");
  await expect(page.locator("#status")).toHaveText("Draw");
  await expect(page.locator("#details")).not.toContainText("Checkmate");
  await click(page, "More");
  await click(page, "Study");
  await click(page, "Open PGN");
  await page
    .getByLabel("Game notation")
    .fill("1. e4 (1. f3 e5 2. g4 Qh4#) e5 *");
  await click(page, "Open game");
  await press(page.locator("#options .recent button").last());
  await expect(page.locator("#status")).toHaveText("Starting position");
  await openRecent(page);
  await expect(page.locator("#options")).toContainText("1 completed");
});

test("PGN file and pasted studies keep variations and reject illegal lines", async ({
  page,
}) => {
  await loadPassAndPlay(page);
  await move(page, "d2d4");
  await click(page, "More");
  await click(page, "Study");
  await click(page, "Open PGN");
  const field = page.getByLabel("Game notation");
  await field.fill("1. e4");
  await click(page, "Comment");
  await page.keyboard.insertText("Centre");
  await expect(field).toHaveValue("1. e4 {Centre} ");
  await field.fill("1. e4 e5");
  await click(page, "Variation");
  await page.keyboard.insertText("1... c5 2. Qh9");
  await expect(field).toHaveValue("1. e4 e5 (1... c5 2. Qh9) ");
  await click(page, "Open game");
  await expect(page.locator("#options [role=status]")).toContainText(
    "Cannot play Qh9",
  );
  await expect(page.locator("#score")).toContainText("d4");
  const pgn =
    '[Event "Example"]\n\n1. e4! {Centre} e5 (1... c5 2. Nf3 (2. Nc3)) 2. Nf3 $1 *';
  await page.locator("input[type=file]").setInputFiles({
    name: "study.pgn",
    mimeType: "application/x-chess-pgn",
    buffer: Buffer.from(pgn),
  });
  await expect(field).toHaveValue(pgn);
  await click(page, "Open game");
  await expect(page.locator("#options .recent button")).toHaveCount(3);
  await click(page, "Open main line");
  await expect(page.locator("#status")).toHaveText("Starting position");
  await click(page, "Next move");
  await expect(page.locator("#status")).toHaveText("After 1. e4");
  const download = page.waitForEvent("download");
  await click(page, "Save PGN");
  let text = "";
  for await (const part of await (await download).createReadStream())
    text += part;
  expect(text).toBe(pgn);
  await click(page, "Back to game");
  await click(page, "Play from here");
  await move(page, "b8c6");
  await openRecent(page);
  await expect(page.locator(".recent button")).toHaveCount(3);
});

test("offline practice, progress and opening previews keep the game intact", async ({
  page,
  context,
}, info) => {
  await loadPassAndPlay(page);
  await move(page, "d2d4");
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await context.setOffline(true);
  await click(page, "More");
  await click(page, "Study");
  await click(page, "Puzzles");
  await expect(page.locator("#options")).toContainText("0 of 1200 solved");
  await click(page, "Start puzzle");
  await click(page, "Hint");
  await expect(page.locator(".diagram .hint")).toHaveCount(2);
  await page.screenshot({ path: info.outputPath("puzzle.png") });
  const puzzle = page.locator(".diagram");
  const play = async (s) =>
    press(puzzle.getByRole("button", { name: new RegExp("^" + s + ",") }));
  await play("a7");
  await play("a6");
  await expect(page.locator("#options")).toContainText("Try a different");
  await play("d8");
  await play("h4");
  await expect(page.locator("#options")).toContainText("Solved! 1 of 1200");
  const puzzles = new Set();
  for (let i = 0; i < 3; i++) {
    await click(page, "Next puzzle");
    await click(page, "Hint");
    puzzles.add(await page.locator(".diagram").ariaSnapshot());
  }
  expect(puzzles.size).toBe(3);
  await click(page, "Puzzle list");
  await expect(page.locator("#options")).toContainText("Streak 1");
  await click(page, "Close");
  await page.reload();
  await expect(page.locator("#score")).toContainText("d4");
  await click(page, "More");
  await click(page, "Study");
  await click(page, "Openings");
  await expect(page.locator("#options")).toContainText("3865 lines");
  await click(page, "Continue my moves");
  await page.getByLabel("Name, ECO code or moves").fill("Queen's Gambit");
  await press(page.locator(".recent button").first());
  await click(page, "Previous move");
  await click(page, "Next move");
  await click(page, "Play this position");
  await expect(page.locator("#score")).toContainText("d4");
  await openRecent(page);
  await expect(page.locator(".recent button")).toHaveCount(2);
});

test("analysis compares a blunder and keeps the finished game intact", async ({
  page,
}, info) => {
  await loadPassAndPlay(page);
  for (const m of ["f2f3", "e7e5", "g2g4", "d8h4"]) await move(page, m);
  await click(page, "More");
  await click(page, "Study");
  await click(page, "Analyse game");
  await expect(page.getByLabel("Analysed moves").locator("option")).toHaveCount(
    4,
    { timeout: 10000 },
  );
  await click(page, "Next blunder");
  await expect(page.locator("#options")).toContainText("Blunder");
  await click(page, "Show best move");
  await expect(page.locator("#options")).toContainText("Best move");
  await page.screenshot({ path: info.outputPath("analysis.png") });
  await click(page, "Close");
  await expect(page.locator("#details")).toHaveText("Checkmate");
  await expect(page.locator("#score")).toContainText("Qh4#");
});

test("board marks follow flips and clear on moves, settings survive reload", async ({
  page,
}, info) => {
  await loadPassAndPlay(page, 360, 800);
  await click(page, "More");
  await click(page, "Board settings");
  await click(page, "Dark");
  await click(page, "Move sound off");
  await expect(page.locator("html")).toHaveAttribute("data-palette", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-palette", "dark");
  await click(page, "More");
  await click(page, "Board settings");
  await expect(
    page.getByRole("button", { name: "Move sound on" }),
  ).toHaveAttribute("aria-pressed", "true");
  await click(page, "Close");
  await click(page, "More");
  await click(page, "Mark board");
  await move(page, "e2e4");
  await move(page, "d4d4");
  await expect(page.locator("#marks path")).toHaveCount(1);
  await expect(page.locator("#marks circle")).toHaveAttribute("cx", "350");
  await expect(page.locator("#score")).toBeEmpty();
  await click(page, "Done");
  await click(page, "Flip");
  await expect(page.locator("#marks circle")).toHaveAttribute("cx", "450");
  await page.screenshot({ path: info.outputPath("marks.png") });
  await move(page, "d2d4");
  await expect(page.locator("#marks > *")).toHaveCount(0);
  if (process.env.CINES_TOUCH !== "1") {
    await square(page, "b8").click({ button: "right" });
    await expect(page.locator("#marks circle")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.locator("#marks circle")).toHaveCount(0);
  }
});

test("Stockfish Lite loads on demand and plays from the cached worker offline", async ({
  page,
  context,
}, info) => {
  const resources = [];
  context.on("request", (r) => {
    if (r.url().includes("/engines/")) resources.push(r.url());
  });
  await loadComputer(page);
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await click(page, "Change settings");
  await expect(
    page.getByRole("button", { name: "Stockfish 19" }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(resources).toEqual([]);
  await press(page.getByRole("radio", { name: "Black" }));
  await page.screenshot({ path: info.outputPath("stockfish.png") });
  await click(page, "Start game");
  await expect(page.locator("#status")).toHaveText("Your turn", {
    timeout: 15000,
  });
  await expect(page.locator("#mode")).toContainText("Stockfish 19");
  await expect(page.locator("#score button")).toHaveCount(1);
  await expect
    .poll(() =>
      page.evaluate(
        async () =>
          !!(await caches.match(
            "/engines/19.0.2/stockfish-19-lite-single.wasm",
          )),
      ),
    )
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#status")).toHaveText("Your turn");
  await move(page, "a7a6");
  await expect(page.locator("#score button")).toHaveCount(3);
  await expect(page.locator("#mode")).toContainText("Stockfish 19");
});

test("an unavailable Stockfish engine falls back to the built-in worker", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const WorkerImpl = window.Worker;
    let unavailable = true;
    window.Worker = class extends WorkerImpl {
      constructor(url, options) {
        if (unavailable && String(url).includes("/engines/")) {
          unavailable = false;
          throw Error("Simulated load failure");
        }
        super(url, options);
      }
    };
  });
  await loadComputer(page);
  await move(page, "d2d4");
  await expect(page.locator("#score button")).toHaveCount(2);
  await expect(page.locator("#details")).toContainText(
    "Using the built-in engine",
  );
  await click(page, "More");
  await click(page, "Resign");
  await press(
    page.locator("dialog").getByRole("button", { name: "Resign", exact: true }),
  );
  await click(page, "Rematch");
  await move(page, "e2e4");
  await expect(page.locator("#score button")).toHaveCount(2);
  await expect(page.locator("#mode")).toHaveText("Stockfish 19 · Casual");
});

test("verification loads only on a creation challenge and leaves local play available", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.requests = [];
    window.WebSocket = class {
      static OPEN = 1;
      constructor(url, protocol) {
        this.url = url;
        this.protocol = protocol;
        this.readyState = 1;
        setTimeout(() => this.onopen());
      }
      send(raw) {
        const request = JSON.parse(raw);
        window.requests.push(request);
        const frame = request.proof
          ? { type: "error", code: "busy" }
          : { type: "challenge", sitekey: "test" };
        setTimeout(() =>
          this.onmessage({
            data: JSON.stringify({ v: 1, id: request.id, ...frame }),
          }),
        );
      }
      close() {
        this.readyState = 3;
      }
    };
  });
  // WebKit can serve a real script before request interception. Provide
  // the API before navigation so the test never contacts the provider.
  await page.addInitScript(() => {
    window.rendered = 0;
    window.turnstile = {
      render(node, config) {
        window.rendered++;
        const button = document.createElement("button");
        button.textContent = "Complete check";
        button.onclick = () => config.callback(config.cData);
        node.append(button);
        return "widget";
      },
      remove() {},
    };
  });
  await loadPassAndPlay(page, 320, 640);
  await move(page, "e2e4");
  await click(page, "Invite a friend");
  expect(await page.evaluate(() => window.rendered)).toBe(0);
  await click(page, "Create room");
  const modal = page.getByRole("dialog", { name: "Verify to create a room" });
  await expect(modal).toBeVisible();
  await expect(modal.getByText("Complete check")).toBeVisible();
  expect(await modal.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(
    true,
  );
  await click(page, "Complete check");
  await expect(page.locator("#status")).toContainText("Private rooms are busy");
  expect(await page.evaluate(() => window.rendered)).toBe(1);
  expect(
    await page.evaluate(() => {
      const [first, retry] = window.requests;
      return (
        window.requests.length === 2 &&
        first.id === retry.id &&
        first.invite === retry.invite &&
        retry.proof === first.id
      );
    }),
  ).toBe(true);
  await click(page, "Local board");
  await expect(page.locator("#score")).toContainText("e4");
  await click(page, "Invite a friend");
  await click(page, "Create room");
  await expect(modal).toBeVisible();
  await press(modal.getByRole("button", { name: "Cancel" }));
  await expect(page.locator("#status")).toHaveText("Room creation cancelled.");
  expect(await page.evaluate(() => window.requests.length)).toBe(3);
});

test("a fresh board plays Stockfish on the first move and respects an explicit engine choice", async ({
  page,
}, info) => {
  await loadComputer(page, 390, 844);
  await expect(page.locator("#mode")).toHaveText("Stockfish 19 · Casual");
  await expect(page.locator("#bottom")).toContainText("White · You");
  await page.screenshot({
    path: info.outputPath("solo-start.png"),
    fullPage: true,
  });
  await move(page, "e2e4");
  await expect(page.locator("#score button")).toHaveCount(2, {
    timeout: 15000,
  });
  await expect(page.locator("#mode")).toHaveText("Stockfish 19 · Casual");
  await click(page, "New game");
  const primary = page.locator("#options > button.primary");
  await expect(primary).toHaveText("Play computer");
  await press(primary);
  await expect(
    page.getByRole("button", { name: "Stockfish 19" }),
  ).toHaveAttribute("aria-pressed", "true");
  await click(page, "Built-in");
  await click(page, "Start game");
  await page.reload();
  await expect(page.locator("#mode")).toHaveText("Computer · Casual");
  await click(page, "Pass and play");
  await page.reload();
  await expect(page.locator("#mode")).toHaveText("Pass and play");
  await click(page, "Play computer");
  await expect(page.getByRole("button", { name: "Built-in" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("a fresh offline board can play before Stockfish is cached", async ({
  page,
  context,
}) => {
  await loadComputer(page);
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await context.setOffline(true);
  await move(page, "e2e4");
  await expect(page.locator("#score button")).toHaveCount(2);
  await expect(page.locator("#mode")).toHaveText("Computer · Casual");
  await expect(page.locator("#details")).toContainText("Stockfish unavailable");
  await click(page, "New game");
  await click(page, "Play computer");
  await expect(
    page.getByRole("button", { name: "Stockfish 19" }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("an immediate first move caches Stockfish after a late offline install", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const sw = navigator.serviceWorker;
    const register = sw.register.bind(sw);
    sw.register = (...args) =>
      new Promise((resolve) => {
        window.installOffline = () => resolve(register(...args));
      });
  });
  await loadComputer(page);
  await move(page, "e2e4");
  await expect(page.locator("#score button")).toHaveCount(2);
  await expect(page.locator("#mode")).toHaveText("Stockfish 19 · Casual");
  await page.evaluate(() => window.installOffline());
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const key = "/engines/19.0.2/stockfish-19-lite-single";
        return (
          !!(await caches.match(key + ".js")) &&
          !!(await caches.match(key + ".wasm"))
        );
      }),
    )
    .toBe(true);
});
