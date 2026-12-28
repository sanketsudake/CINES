import { expect, test } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { Admission, policy, socketAvailable } from "../worker/admission";
import { deadline, lobby } from "../worker/room";
import { command, id } from "../shared/protocol";
import { verifyCreation } from "../worker/verify";

function storage() {
  const db = new DatabaseSync(":memory:");
  return {
    exec(sql: string, ...args: (string | number | null)[]) {
      if (sql.includes("CREATE TABLE")) return db.exec(sql);
      const statement = db.prepare(sql);
      if (statement.columns().length) {
        const rows = statement.all(...args);
        return { toArray: () => rows, one: () => rows[0] };
      }
      return { rowsWritten: statement.run(...args).changes };
    },
    close: () => db.close(),
  };
}

test("admission reserves space for existing seats and bounds pending connections", () => {
  expect(socketAvailable(127, 15)).toBe(true);
  expect(socketAvailable(128, 0)).toBe(false);
  expect(socketAvailable(5, 16)).toBe(false);
  expect(socketAvailable(122, 16, true)).toBe(true);
  expect(socketAvailable(122, 24, true)).toBe(false);
  const nearLimit = {
    used: 69999,
    connected: 112,
    active: 47,
    waiting: 11,
    sameSource: 1,
    recent: 3,
    total: 19,
  };
  expect(policy(nearLimit)).toBe("allow");
  for (const limit of [
    { used: 70000 },
    { connected: 113 },
    { active: 48 },
    { waiting: 16 },
    { sameSource: 2 },
    { recent: 8 },
    { total: 32 },
  ])
    expect(policy({ ...nearLimit, ...limit })).toBe("busy");
  for (const limit of [{ recent: 4 }, { total: 20 }, { waiting: 12 }])
    expect(policy({ ...nearLimit, ...limit })).toBe("verify");
});

test("room credits survive sleep, expire at UTC midnight and retain a reserve", () => {
  const sql = storage();
  try {
    const meter = new Admission(sql);
    const now = 86400000 - 1000;
    const room = lobby({ initialMs: 0, incrementMs: 0, white: "creator" }, now);
    const used = () => sql.exec("SELECT used FROM capacity").one().used;
    room.state.phase = "live";
    meter.save(room, now, { receipt: true });
    const initial = used();
    const wake = new Admission(sql);
    wake.save(JSON.parse(JSON.stringify(room)), now, { receipt: true });
    expect(used()).toBe(initial);
    wake.charge(70000, now);
    expect(wake.check(now, 1)).toBe("busy");
    wake.save(room, now, { receipt: true });
    expect(wake.check(now + 1000, 1)).toBe("allow");
    wake.save(room, now + 1000, { receipt: true });
    expect(used()).toBe(initial);
  } finally {
    sql.close();
  }
});

test("limits apply to repeated creation without retaining addresses or clear invites", () => {
  const sql = storage();
  try {
    const gate = new Admission(sql);
    const now = 1000,
      address = "192.0.2.1",
      invite = id(32);
    const source = gate.source(address, now);
    gate.start("first", now, source, invite);
    expect(gate.check(now, 1, "other", invite)).toBe("busy");
    gate.start("second", now, source, id(32));
    expect(gate.check(now, 1, source, id(32))).toBe("busy");
    expect(gate.check(now, 1, "other", id(32))).toBe("allow");
    const rows = JSON.stringify(
      ["capacity", "seats"].map((t) =>
        sql.exec("SELECT * FROM " + t).toArray(),
      ),
    );
    expect(rows).not.toContain(address);
    expect(rows).not.toContain(invite);
    gate.paired("first", now);
    gate.release("second", now);
    expect(gate.check(now, 1, source, id(32))).toBe("allow");
    gate.start("third", now, source, id(32));
    gate.release("third", now);
    gate.start("fourth", now, source, id(32));
    expect(gate.check(now, 1, source, id(32))).toBe("verify");
    expect(gate.check(now + 60000, 1, source, id(32))).toBe("allow");
    expect(gate.source(address, 86400000)).not.toBe(source);
  } finally {
    sql.close();
  }
});

test("only abandoned unclaimed invitations have a shortened deadline", () => {
  const room = lobby({ white: "creator", initialMs: 0, incrementMs: 0 }, 1000);
  expect(deadline(room)).toBe(601000);
  room.abandoned = 70000;
  expect(deadline(room)).toBe(70000);
  room.state.assignment = id();
  expect(deadline(room)).toBe(601000);
});

test("only a bounded room creation can carry verification", () => {
  const create = {
    v: 1,
    type: "create",
    id: id(),
    invite: id(32),
    nextSecret: id(32),
    white: "creator",
    initialMs: 0,
    incrementMs: 0,
  };
  const proof = "a".repeat(2048);
  expect(command(JSON.stringify({ ...create, proof }), true)).toBeTruthy();
  expect(command(JSON.stringify({ ...create, proof: "a" }))).toBeNull();
  expect(command(JSON.stringify({ ...create, proof }))).toBeNull();
  expect(
    command(JSON.stringify({ ...create, proof: proof + "a" }), true),
  ).toBeNull();
  expect(command(JSON.stringify({ ...create, proof: "" }), true)).toBeNull();
  expect(
    command(
      JSON.stringify({
        v: 1,
        type: "sync",
        room: id(),
        game: id(),
        id: id(),
        proof,
      }),
    ),
  ).toBeNull();
  expect(command(" ".repeat(1024) + JSON.stringify(create))).toBeNull();
});

test("verification checks the site, the action and the request, and fails closed", async () => {
  const valid = {
    success: true,
    hostname: "example.org",
    action: "create_room",
    cdata: id(),
  };
  const check = (data: object) =>
    verifyCreation(id(), id(), valid.hostname, valid.cdata, async () =>
      Response.json(data),
    );
  expect(await check(valid)).toBe(true);
  for (const wrong of [
    { success: false },
    { hostname: "example.net" },
    { action: "join" },
    { cdata: id() },
  ])
    expect(await check({ ...valid, ...wrong })).toBe(false);
  expect(
    await verifyCreation(id(), id(), valid.hostname, valid.cdata, async () => {
      throw Error();
    }),
  ).toBe(false);
});

test("upgrading counts previous rooms once and tolerates a corrupt record", () => {
  const sql = storage();
  try {
    sql.exec("CREATE TABLE rooms(room TEXT,data TEXT)");
    const gate = new Admission(sql);
    for (const phase of ["waiting", "live", "closed", "final"])
      sql.exec(
        "INSERT INTO rooms VALUES(?,?)",
        phase,
        JSON.stringify({ state: { phase, assignment: "" } }),
      );
    sql.exec("INSERT INTO rooms VALUES(?,?)", "broken", "{");
    gate.importRooms(1000);
    const rows = () =>
      sql
        .exec("SELECT room FROM seats ORDER BY room")
        .toArray()
        .map((r) => r.room);
    expect(rows()).toEqual(["live", "waiting"]);
    gate.release("live", 1000);
    new Admission(sql).importRooms(1001);
    expect(rows()).toEqual(["waiting"]);
  } finally {
    sql.close();
  }
});
