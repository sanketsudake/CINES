import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { Rules } from "../shared/rules";
import { command, id } from "../shared/protocol";
import { reply, valid } from "../shared/validate";
import { parseStudy } from "../shared/study";
import { lobby, apply, checkedMove, expire, recover } from "../worker/room";

const moduleBytes = readFileSync("dist/rules.wasm");
const engine = () => new Rules(new WebAssembly.Module(moduleBytes));
test("a saved custom position can be imported before the first move", () => {
  const rules = engine();
  const fen = "4k2r/8/8/8/8/8/8/4K3 b k - 0 12";
  expect(rules.load([], fen)).toBe(true);
  expect(parseStudy(engine(), rules.pgn()).main).toMatchObject({
    fen,
    moves: [],
  });
  expect(() => parseStudy(engine(), "*")).toThrow("No moves found");
});
test("the packaged engine handles en passant, castling, repetition and a new game", () => {
  const rules = engine();
  expect(rules.load(["e2e4", "a7a6", "e4e5", "d7d5", "e5d6"])).toBe(true);
  expect(rules.san.at(-1)).toBe("exd6");
  expect(rules.capturedBy(true)).toBe("p"); // en passant
  expect(rules.capturedBy(false)).toBe("");
  expect(rules.materialBalance).toBe(1);
  expect(
    rules.load(["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "a7a6", "e1g1"]),
  ).toBe(true);
  expect(rules.san.at(-1)).toBe("O-O");
  expect(rules.capturedBy(true)).toBe("");
  expect(rules.materialBalance).toBe(0);
  const cycle = ["g1f3", "g8f6", "f3g1", "f6g8"];
  expect(rules.load([...cycle, ...cycle])).toBe(true);
  expect(rules.result).toBe("1/2-1/2");
  expect(rules.load([...cycle, ...cycle, "e2e4"])).toBe(false);
  expect(rules.load([])).toBe(true);
  expect(rules.legal.length).toBe(20);
  expect(rules.pgn()).not.toContain("O-O");
});
test("a received state cannot add a local move or change a clock or colour", () => {
  const rules = engine();
  const { state } = lobby(
    { initialMs: 60000, incrementMs: 0, white: "creator" },
    1,
  );
  state.phase = "live";
  state.assignment = id();
  const next = { ...state, moves: ["e2e4"], rev: 1, serial: 2, whiteMs: 59000 };
  const sent = { type: "move", base: 0, uci: "e2e4", offer: false, id: id() };
  const check = (s: typeof state) =>
    valid(s, state, "creator", true, false, sent, rules);
  expect(check(next)).toBe(true);
  expect(valid(next, state, "creator", true, false, undefined, rules)).toBe(
    false,
  );
  expect(check({ ...next, blackMs: 30000 })).toBe(false);
  expect(check({ ...next, white: "guest" })).toBe(false);
  expect(check({ ...next, moves: ["g1f3"] })).toBe(false);
  expect(check({ ...next, offers: [1] })).toBe(false);
  expect(
    check({ ...next, phase: "final", result: "1-0", reason: "mate" }),
  ).toBe(false);
});
test("the deadline takes precedence over a move and increment", () => {
  const rules = engine();
  const room = lobby(
    { initialMs: 60000, incrementMs: 1000, white: "creator" },
    1000,
  );
  room.state.phase = "live";
  room.state.assignment = id();
  const input = JSON.stringify({
    v: 1,
    type: "move",
    room: room.state.room,
    game: room.state.game,
    id: id(),
    base: 0,
    uci: "e2e4",
    offer: false,
  });
  const move = command(input)!;
  expect(command(input.replace('"base":0', '"base":0,"base":0'))).toBeNull();
  expect(command(input.replace('"base":0', '"base":-1'))).toBeNull();
  for (const token of ["0.0", "0e1", "-0"])
    expect(command(input.replace('"base":0', '"base":' + token))).toBeNull();
  const legal = checkedMove(room, move, "creator", rules);
  expect(legal).toBe("*");
  expect(apply(room, move, "creator", 61000, legal, true)).toBe(false);
  expect(room.state.moves).toEqual([]);
  expect(expire(room, 61000, rules)).toBe(true);
  expect(room.state).toMatchObject({
    rev: 1,
    result: "0-1",
    reason: "flag",
    whiteMs: 0,
    moves: [],
  });
});

test("the operation limit reserves a forced stop without a winner", () => {
  const room = lobby({ initialMs: 0, incrementMs: 0, white: "creator" }, 1);
  const s = room.state;
  s.phase = "live";
  s.assignment = id();
  s.serial = 8191;
  const move = command(
    JSON.stringify({
      v: 1,
      type: "move",
      id: id(),
      room: s.room,
      game: s.game,
      base: 0,
      uci: "e2e4",
      offer: false,
    }),
  )!;
  expect(
    apply(
      room,
      move,
      "creator",
      100,
      checkedMove(room, move, "creator", engine()),
      true,
    ),
  ).toBe(true);
  expect(s).toMatchObject({
    serial: 8193,
    rev: 2,
    phase: "final",
    reason: "aborted",
    result: "*",
    moves: ["e2e4"],
  });
});

test("restoring sockets preserves play and a lost binding stops a recovered clock", () => {
  const room = lobby({ initialMs: 60000, incrementMs: 0, white: "creator" }, 1);
  room.attached = ["creator", "guest"];
  const s = room.state;
  s.assignment = id();
  const rules = engine();
  expect(recover(structuredClone(room), 20, rules, [], 0)).toBe("interrupted");
  Object.assign(s, {
    phase: "live",
    moves: ["e2e4"],
    rev: 1,
    serial: 4,
    whiteMs: 59000,
  });
  expect(recover(room, 21, rules, room.attached, 1)).toBe("ok");
  expect(recover(room, 21, rules, room.attached, 0)).toBe("invalid");
  const broken = structuredClone(room);
  broken.state.moves[0] = "e2e5";
  expect(recover(broken, 21, rules, [], 1)).toBe("invalid");
  expect(recover(room, 22, rules, ["creator"], 1)).toBe("interrupted");
  expect(s).toMatchObject({
    phase: "final",
    reason: "aborted",
    rev: 2,
    result: "*",
  });
  expect(recover(room, 23, rules, [], 1)).toBe("ok");
  expect(s.rev).toBe(2);
});

test("replies use exact fields, flat arrays and unsigned decimal counters", () => {
  const room = lobby({ initialMs: 0, incrementMs: 0, white: "creator" }, 1);
  const state = JSON.stringify(room.state);
  expect(reply(state)).toEqual(room.state);
  for (const invalid of [
    state.replace('"rev":0', '"rev":0.0'),
    state.replace('"ready":[]', '"ready":[[]]'),
    state.replace('"rev":0', '"rev":1,"rev":0'),
    state.replace('"rev":0', '"rev":0,"extra":0'),
    state.replace('"rev":0,', ""),
  ])
    expect(() => reply(invalid)).toThrow();
});

test("position review preserves the full line and resets on load", () => {
  const rules = engine();
  const moves = ["e2e4", "d7d5", "e4d5", "d8d5"];
  expect(rules.load(moves)).toBe(true);
  const pgn = rules.pgn(),
    fen = rules.fen;
  expect(rules.showPosition(3)).toBe(true);
  expect(rules.materialBalance).toBe(1);
  expect(rules.capturedBy(false)).toBe("");
  expect(rules.showPosition(0)).toBe(true);
  expect(rules.capturedBy(true)).toBe("");
  expect(rules.pgn()).toBe(pgn);
  for (const invalid of [NaN, 1.5, -1, 5])
    expect(rules.showPosition(invalid)).toBe(false);
  expect(rules.load(moves)).toBe(true);
  expect(rules.fen).toBe(fen);
  expect(rules.showPosition(1)).toBe(true);
  expect(rules.load([...moves, "b1c3"])).toBe(true);
  expect(rules.san.at(-1)).toBe("Nc3");
});

test("every desktop exercise and opening replays in the packaged web engine", () => {
  const rules = engine();
  for (const [name, count] of [
    ["puzzles", 1200],
    ["openings", 3865],
  ] as const) {
    const rows = readFileSync("dist/" + name + ".tsv", "utf8")
      .trim()
      .split("\n");
    expect(rows).toHaveLength(count);
    for (const row of rows) {
      const fields = row.split("\t");
      if (
        !rules.load([], fields[3]) ||
        !fields
          .at(-1)!
          .split(" ")
          .every((san) => rules.playSan(san))
      )
        throw Error("Invalid " + name + " row " + row);
    }
  }
});
