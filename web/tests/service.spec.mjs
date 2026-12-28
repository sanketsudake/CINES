import { test, expect } from "@playwright/test";
import WebSocket from "ws";
import { randomBytes } from "node:crypto";
const site = "http://127.0.0.1:8787";
const id = (n = 16) => randomBytes(n).toString("hex");
const key = () => id(32);
const sockets = [];
test.afterEach(() => {
  for (const ws of sockets.splice(0)) ws.terminate();
});
async function open(
  path = "web/v1",
  origin = site,
  headers = {},
  protocol = "cines.v1",
) {
  const ws = new WebSocket(
    site.replace("http", "ws") + "/cines/" + path,
    protocol,
    { origin, headers },
  );
  sockets.push(ws);
  const queue = [];
  ws.on("message", (m) => queue.push(JSON.parse(m)));
  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  return {
    ws,
    send: (type, args = {}, token = id()) => {
      ws.send(JSON.stringify({ v: 1, type, id: token, ...args }));
      return token;
    },
    async take(type) {
      await expect
        .poll(() => queue.some((m) => m.type === type), {
          intervals: [5, 20, 50],
          timeout: 3000,
          message: "Waiting for " + type,
        })
        .toBe(true);
      return queue.splice(
        queue.findIndex((m) => m.type === type),
        1,
      )[0];
    },
  };
}
async function ready(a, b) {
  const { room, game, assignment } = await b.take("state");
  const fields = { room, game, assignment };
  for (const client of [a, b]) {
    client.send("ready", fields);
    await client.take("receipt");
  }
  let state;
  do {
    state = await a.take("state");
  } while (state.phase !== "live");
  return { room, game };
}
test("desktop and browser share a game, reject a replay and rotate a seat", async () => {
  const a = await open("v1", null),
    b = await open("web/v1", site, {}, "cines.presence.v1");
  const invite = key(),
    secret = key();
  a.send("create", {
    invite,
    nextSecret: secret,
    white: "creator",
    initialMs: 0,
    incrementMs: 0,
  });
  const { room } = await a.take("bound");
  b.send("claim", { room, invite, nextSecret: key() });
  expect((await b.take("bound")).seat).toBe("guest");
  const thief = await open();
  thief.send("claim", { room, invite, nextSecret: key() });
  expect((await thief.take("error")).code).toBe("unavailable");
  const game = await ready(a, b);
  expect((await b.take("presence")).status).toBe("online");
  const move = { ...game, base: 0, uci: "e2e4", offer: true };
  b.send("move", move);
  expect((await b.take("error")).code).toBe("illegal");
  const token = a.send("move", move);
  const receipt = await a.take("receipt");
  expect(receipt.rev).toBe(1);
  a.send("move", move);
  expect((await a.take("error")).code).toBe("conflict");
  a.send("move", move, token);
  expect(await a.take("receipt")).toEqual(receipt);
  a.send("move", { ...move, uci: "d2d4" }, token);
  expect((await a.take("error")).code).toBe("conflict");
  const resume = await open();
  resume.send("resume", { room, secret, nextSecret: key() });
  expect((await resume.take("state")).moves).toEqual(["e2e4"]);
  expect((await b.take("presence")).status).toBe("online");
  b.send("sync", game);
  expect((await b.take("presence")).status).toBe("online");
  const stale = await open();
  stale.send("resume", { room, secret, nextSecret: key() });
  expect((await stale.take("error")).code).toBe("unavailable");
  b.send("accept", { ...game, base: 1 });
  expect((await resume.take("state")).result).toBe("1/2-1/2");
});
test("foreign origins, desktop origins, cookie authentication and URL data fail closed", async () => {
  for (const req of [
    () => open("web/v1", "https://invalid.example"),
    () => open("v1"),
    () => open("web/v1", site, { Cookie: "session=example" }),
    () => open("web/v1?join=1"),
    () => open("web/v1", null),
    () => open("v1", null, {}, "cines.presence.v1"),
  ])
    await expect(req()).rejects.toThrow(/403/);
});
test("one player per seat and one Elo update per finished game", async () => {
  const a = await open(),
    b = await open(),
    duplicate = await open();
  const alice = key(),
    bob = key();
  a.send("queue", { secret: alice, nextSecret: key() });
  expect((await a.take("queued")).elo).toBe(1200);
  duplicate.send("queue", { secret: alice, nextSecret: key() });
  expect((await duplicate.take("error")).code).toBe("unavailable");
  b.send("queue", { secret: bob, nextSecret: key() });
  const white = (await a.take("state")).white === "creator" ? a : b;
  const game = await ready(a, b);
  const token = white.send("resign", { ...game, base: 0 });
  await white.take("receipt");
  white.send("resign", { ...game, base: 0 }, token);
  await white.take("receipt");
  for (const [seat, secret] of [
    [a, alice],
    [b, bob],
  ]) {
    const status = await open();
    status.send("profile", { secret });
    expect(await status.take("profile")).toMatchObject({
      games: 1,
      elo: seat === white ? 1188 : 1212,
    });
  }
});
test("a sleeping room wakes at flag fall without another move", async () => {
  const a = await open(),
    b = await open(),
    invite = key();
  a.send("create", {
    invite,
    nextSecret: key(),
    white: "creator",
    initialMs: 2000,
    incrementMs: 0,
  });
  const { room } = await a.take("bound");
  b.send("claim", { room, invite, nextSecret: key() });
  const game = await ready(a, b);
  a.send("move", { ...game, base: 0, uci: "e2e4", offer: false });
  await a.take("receipt");
  const afterMove = await a.take("state");
  expect(afterMove.moves).toEqual(["e2e4"]);
  expect(afterMove.whiteMs).toBeLessThan(2000);
  expect(await a.take("state")).toMatchObject({
    phase: "final",
    reason: "flag",
    result: "1-0",
    blackMs: 0,
  });
});

test("duplicate and excess open invitations do not cost the host a reconnect", async () => {
  const settings = () => ({
    invite: key(),
    nextSecret: key(),
    white: "creator",
    initialMs: 0,
    incrementMs: 0,
  });
  const first = settings();
  const a = await open();
  a.send("create", first);
  const { room } = await a.take("bound");
  const duplicate = await open();
  duplicate.send("create", { ...settings(), invite: first.invite });
  expect((await duplicate.take("error")).code).toBe("busy");
  const second = await open();
  second.send("create", settings());
  expect((await second.take("bound")).room).not.toBe(room);
  const excess = await open();
  excess.send("create", settings());
  expect((await excess.take("error")).code).toBe("busy");
  a.ws.terminate();
  const resume = await open("web/v1", site, {}, "cines.resume.v1");
  resume.send("resume", { room, secret: first.nextSecret, nextSecret: key() });
  expect((await resume.take("bound")).room).toBe(room);
  const guest = await open();
  guest.send("claim", { room, invite: first.invite, nextSecret: key() });
  expect((await guest.take("bound")).seat).toBe("guest");
});

test("desktop sockets reject proof fields and the reconnect channel needs a seat", async () => {
  for (const [path, origin, protocol] of [
    ["v1", null, "cines.v1"],
    ["web/v1", site, "cines.resume.v1"],
  ]) {
    const client = await open(path, origin, {}, protocol);
    const closed = new Promise((resolve) => client.ws.once("close", resolve));
    client.send("create", {
      invite: key(),
      nextSecret: key(),
      white: "creator",
      initialMs: 0,
      incrementMs: 0,
      ...(protocol === "cines.v1" ? { proof: "a" } : {}),
    });
    expect(await closed).toBe(1008);
  }
});
