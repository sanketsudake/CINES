import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { RoomMetrics } from "../worker/metrics";
import { lobby } from "../worker/room";

function counters() {
  const db = new DatabaseSync(":memory:");
  const metrics = new RoomMetrics({
    exec(sql: string, ...args: (string | number)[]) {
      const result = db.prepare(sql).run(...args);
      return { rowsWritten: result.changes };
    },
  } as any);
  const totals = () =>
    db.prepare("SELECT * FROM cines_daily ORDER BY day").all();
  return { db, metrics, totals };
}
const settings = { white: "creator", initialMs: 0, incrementMs: 0 } as const;
test("private totals track a room once across moves, retries and rematches", () => {
  const { db, metrics, totals } = counters();
  const room = lobby(settings, 0);
  expect(metrics.record(room, 0, "created")).toBe(0);
  expect(totals()).toEqual([]);
  room.metrics = { match: 1 };
  expect(metrics.record(room, 0, "created")).toBe(1);
  room.state.assignment = "paired";
  metrics.record(room, 250, "joined");
  room.state.phase = "live";
  metrics.record(room, 500);
  expect(metrics.record(room, 520)).toBe(0);
  metrics.record(room, 530, "disconnected");
  metrics.record(room, 540, "resumed");
  metrics.record(room, 570, "left");
  room.state.phase = "final";
  room.state.reason = "resign";
  room.state.result = "1-0";
  metrics.record(room, 1000);
  expect(metrics.record(room, 1001)).toBe(0);
  const rematch = lobby(settings, 1010, room);
  metrics.record(rematch, 1010);
  rematch.state.phase = "live";
  metrics.record(rematch, 1100);
  rematch.state.phase = "final";
  rematch.state.reason = "aborted";
  metrics.record(rematch, 2000);
  expect(metrics.record(rematch, 2300, "expired")).toBe(0);
  expect(totals()).toEqual([
    {
      day: "1970-01-01",
      created: 1,
      joined: 1,
      join_ms: 250,
      expired: 0,
      cancelled: 0,
      started: 2,
      completed: 1,
      duration_ms: 500,
      rematches: 1,
      aborted: 1,
      white_wins: 1,
      black_wins: 0,
      draws: 0,
      disconnected: 1,
      resumed: 1,
      left: 1,
    },
  ]);
  db.close();
});
test("rollbacks, expiration and cleanup preserve daily aggregate boundaries", () => {
  const { db, metrics, totals } = counters();
  const day = 86400000;
  const room = lobby(settings, 0);
  room.metrics = { match: 1 };
  db.exec("BEGIN");
  metrics.record(room, 0, "created");
  db.exec("ROLLBACK");
  expect(totals()).toEqual([]);
  metrics.record(room, 0, "created");
  metrics.record(room, 200, "expired");
  const next = lobby(settings, day);
  next.metrics = { match: 1 };
  metrics.record(next, day, "created");
  next.state.phase = "closed";
  metrics.record(next, day + 100);
  expect(metrics.record(next, day + 101, "expired")).toBe(0);
  expect(totals()).toMatchObject([
    { expired: 1, cancelled: 0 },
    { expired: 0, cancelled: 1 },
  ]);
  const latest = lobby(settings, day * 400);
  latest.metrics = { match: 1 };
  expect(metrics.record(latest, day * 400, "created")).toBe(2);
  expect(totals()).toMatchObject([{ day: "1970-01-02" }, { created: 1 }]);
  db.close();
});

test("weekly report counts final results once in the last seven full UTC days", () => {
  const { db } = counters();
  const query = db.prepare(readFileSync("weekly.sql", "utf8"));
  expect(query.get()).toMatchObject({ games_completed: 0, mean_minutes: null });
  db.exec(`INSERT INTO cines_daily(day,completed,duration_ms) VALUES
    (date('now','-8 days'),5,0),(date('now','-7 days'),1,60000),
    (date('now','-1 day'),2,300000),(date('now'),4,0)`);
  expect(query.get()).toMatchObject({ games_completed: 3, mean_minutes: 2 });
  db.close();
});
