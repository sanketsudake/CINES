import { expect, test } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFileSync, statSync } from "node:fs";
import { extname } from "node:path";

// Reproduce a tab controlled by the original cache-first worker. Even a
// network-loaded index would get stale scripts and rules at unversioned URLs.
const legacy = `
  self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
  self.addEventListener("fetch", e => {
    const url = new URL(e.request.url);
    if (url.search) return;
    if (url.pathname === "/") e.respondWith(new Response("<button>Share invitation</button>",
      {headers: {"Content-Type":"text/html"}}));
    if (["/play.js", "/rules.wasm", "/play.css"].includes(url.pathname))
      e.respondWith(Response.error());
  });
`;

test("a fresh board replaces the old offline cache without reloading another tab", async ({
  page,
  context,
}) => {
  let phase = "legacy";
  const types = {
    ".js": "text/javascript",
    ".css": "text/css",
    ".html": "text/html",
    ".svg": "image/svg+xml",
    ".wasm": "application/wasm",
  };
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    const file = "dist" + (path === "/" ? "/index.html" : path);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Type",
      types[extname(file)] || "application/octet-stream",
    );
    if (path === "/sw.js" && phase === "legacy") return res.end(legacy);
    if (path === "/" && phase === "legacy")
      return res.end(
        '<script>navigator.serviceWorker.register("/sw.js")</script>',
      );
    if (phase === "interrupted" || phase === "complete") {
      if (path === "/" || (phase === "complete" && path === "/sw.js"))
        return res.end(
          readFileSync(file, "utf8")
            .replace("<title>", "<title>Complete ")
            .replaceAll(/(cines-|\?v=)[0-9a-f]{16}/g, "$1aaaaaaaaaaaaaaaa"),
        );
      if (phase === "interrupted" && req.url.includes("aaaaaaaaaaaaaaaa"))
        return res.writeHead(503).end();
    }
    if (path === "/" && phase === "next")
      return res.end(
        readFileSync(file, "utf8").replace("<title>", "<title>Updated "),
      );
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.end(readFileSync(file));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const base = "http://127.0.0.1:" + server.address().port + "/";
    await page.goto(base);
    await expect
      .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
      .toBe(true);
    await page.reload();
    await expect(page.getByText("Share invitation")).toBeVisible();
    await page.evaluate(() => {
      window.seatStillOpen = true;
      window.upgraded = false;
      navigator.serviceWorker.oncontrollerchange = () => {
        window.upgraded = true;
      };
    });
    phase = "current";
    const fresh = await context.newPage();
    await fresh.goto(base + "?update");
    await expect(fresh.getByText("Invite a friend")).toBeVisible();
    await expect(fresh).toHaveURL(base);
    await expect.poll(() => page.evaluate(() => window.upgraded)).toBe(true);
    expect(await page.evaluate(() => window.seatStillOpen)).toBe(true);

    phase = "next";
    await fresh.reload();
    await expect(fresh).toHaveTitle(/^Updated /);
    phase = "interrupted";
    await fresh.reload();
    await expect(fresh.locator("#mode")).toHaveText("Stockfish 19 · Casual");
    await expect(fresh).not.toHaveTitle(/^Complete /);
    phase = "complete";
    await fresh.evaluate(async () => {
      const sw = navigator.serviceWorker;
      const change = new Promise((resolve) =>
        sw.addEventListener("controllerchange", () => resolve(), {
          once: true,
        }),
      );
      await (await sw.ready).update();
      await change;
    });
    expect(await page.evaluate(() => window.seatStillOpen)).toBe(true);
    await context.setOffline(true);
    await fresh.reload();
    await expect(fresh).toHaveTitle(/^Complete /);
    await expect(fresh.locator("#mode")).toHaveText("Stockfish 19 · Casual");
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
