import {
  frame,
  type Seat,
  type State,
  turn,
  seatNames,
  hex,
  count,
  maxMoves,
  active,
} from "./protocol";
import type { Rules } from "./rules";

const replyFields = new Map(
  Object.entries({
    bound: "id room seat",
    challenge: "id sitekey",
    receipt: "id room game serial rev",
    error: "id code",
    presence: "room game status",
    clock: "room game rev leftMs",
    queued: "id elo games",
    profile: "id elo games",
    state:
      "room game parent assignment serial phase white initialMs incrementMs ready votes rev moves offers whiteMs blackMs result reason",
  }).map(([type, names]) => [type, names.split(" ")]),
);
export function reply(raw: unknown) {
  const m = frame(raw, 65536);
  const expected = m && replyFields.get(m.type);
  if (
    !expected ||
    Object.keys(m).length !== expected.length + 2 ||
    !expected.every((name: string) => Object.hasOwn(m, name)) ||
    ("id" in m && !hex(m.id)) ||
    ("sitekey" in m &&
      (typeof m.sitekey !== "string" ||
        !/^[A-Za-z0-9_-]{1,64}$/.test(m.sitekey))) ||
    ("code" in m &&
      !["unavailable", "busy", "conflict", "illegal", "closed"].includes(
        m.code,
      )) ||
    ("games" in m && (!count(m.games) || !Number.isSafeInteger(m.elo)))
  )
    throw Error("Invalid reply");
  return m;
}

export type Intent = {
  type: string;
  base?: number;
  uci?: string;
  offer?: boolean;
  id: string;
};
function prefix<T>(a: T[], b: T[]) {
  return a.every((value, i) => value === b[i]);
}
export function valid(
  s: State,
  prev: State | undefined,
  seat: Seat,
  approved: boolean,
  voted: boolean,
  pending: Intent | undefined,
  engine: Rules,
) {
  return validate(s, prev, seat, approved, voted, pending, engine);
}

// Recovery has no client intent. Replay the full board and check the same
// result, clock, phase and revision constraints as a newly received state.
export function validRecord(s: State, engine: Rules) {
  return (
    s.v === 1 &&
    s.type === "state" &&
    validate(s, undefined, undefined, true, true, undefined, engine)
  );
}

function validate(
  s: State,
  prev: State | undefined,
  seat: Seat | undefined,
  approved: boolean,
  voted: boolean,
  pending: Intent | undefined,
  engine: Rules,
) {
  if (
    !hex(s.room) ||
    !hex(s.game) ||
    s.parent === s.game ||
    (s.parent !== "" && !hex(s.parent)) ||
    (s.assignment !== "" && !hex(s.assignment)) ||
    !seatNames.includes(s.white) ||
    ![s.ready, s.votes].every(
      (a) =>
        Array.isArray(a) &&
        a.length <= 1 &&
        a.every((v) => seatNames.includes(v)),
    ) ||
    !count(s.initialMs, 86400000) ||
    !count(s.incrementMs, 3600000) ||
    s.initialMs % 1000 ||
    s.incrementMs % 1000 ||
    (!s.initialMs && s.incrementMs) ||
    !count(s.serial) ||
    !s.serial ||
    !Array.isArray(s.moves) ||
    s.moves.length > maxMoves ||
    !Array.isArray(s.offers) ||
    s.offers.some(
      (n, i) => !count(n, s.moves.length) || n <= (s.offers[i - 1] ?? 0),
    )
  )
    return false;
  const n = s.moves.length;
  if (!count(s.rev, maxMoves + 1) || s.serial < s.rev) return false;
  if (
    (s.phase !== "waiting" && s.ready.length) ||
    (s.phase !== "final" && s.votes.length) ||
    (seat && s.ready.includes(seat) && !approved) ||
    (seat && s.votes.includes(seat) && !voted)
  )
    return false;
  const waiting = s.phase === "waiting" || s.phase === "closed";
  if (
    (!s.assignment && (!waiting || s.ready.length)) ||
    (!waiting && seat && (!approved || s.game !== prev?.game))
  )
    return false;
  if (prev) {
    if (
      prev.room !== s.room ||
      s.serial < prev.serial ||
      prev.initialMs !== s.initialMs ||
      prev.incrementMs !== s.incrementMs
    )
      return false;
    if (s.serial === prev.serial)
      return JSON.stringify(s) === JSON.stringify(prev);
    if (s.game !== prev.game) {
      if (
        !voted ||
        prev.phase !== "final" ||
        s.phase !== "waiting" ||
        s.parent !== prev.game ||
        s.white === prev.white ||
        !s.assignment ||
        s.assignment === prev.assignment
      )
        return false;
    } else {
      if (
        prev.white !== s.white ||
        prev.parent !== s.parent ||
        (prev.assignment && s.assignment !== prev.assignment) ||
        !prefix(prev.moves, s.moves) ||
        !prefix(prev.offers, s.offers) ||
        s.offers
          .slice(prev.offers.length)
          .some((i) => i <= prev.moves.length) ||
        (prev.phase === "live" && waiting)
      )
        return false;
      if (prev.phase === "final" || prev.phase === "closed") {
        if (
          !prefix(prev.votes, s.votes) ||
          JSON.stringify({ ...prev, serial: s.serial, votes: s.votes }) !==
            JSON.stringify(s)
        )
          return false;
      }
      for (let i = prev.moves.length; i < n; i++) {
        if ((i % 2 === 0) !== (s.white === seat)) continue;
        if (
          pending?.type !== "move" ||
          pending.base !== i ||
          pending.uci !== s.moves[i] ||
          (!(i + 1 === n && ["mate", "draw"].includes(s.reason)) &&
            !!pending.offer !== s.offers.includes(i + 1))
        )
          return false;
      }
      if (
        prev.phase !== "final" &&
        turn(s) === seat &&
        ((s.reason === "resign" && pending?.type !== "resign") ||
          (s.reason === "accepted" && pending?.type !== "accept"))
      )
        return false;
    }
  }
  for (const field of ["whiteMs", "blackMs"] as const) {
    const plies = (p: number) =>
      Math.floor((p + (field === "whiteMs" ? 1 : 0)) / 2);
    const charged =
      active(s) === field && ["flag", "accepted", "resign"].includes(s.reason);
    const left = s[field];
    if (
      !count(left, s.initialMs + plies(n) * s.incrementMs) ||
      (waiting && left !== s.initialMs) ||
      (!plies(n) && !charged && left !== s.initialMs) ||
      (s.initialMs && !left && !(charged && s.reason === "flag"))
    )
      return false;
    if (prev?.game === s.game) {
      const turns = plies(n) - plies(prev.moves.length);
      if (
        left > prev[field] + turns * s.incrementMs ||
        (!turns && !charged && left !== prev[field])
      )
        return false;
    }
  }
  if (!engine.load(s.moves)) return false;
  if (waiting)
    return (
      !n &&
      !s.rev &&
      s.result === "*" &&
      s.reason === (s.phase === "closed" ? "cancelled" : "none")
    );
  if (s.phase === "live")
    return (
      s.rev === n &&
      s.reason === "none" &&
      s.result === "*" &&
      engine.result === "*"
    );
  if (s.phase !== "final") return false;
  if (engine.result !== "*")
    return (
      s.rev === n &&
      s.result === engine.result &&
      s.reason === (s.result === "1/2-1/2" ? "draw" : "mate") &&
      s.offers.at(-1) !== n
    );
  if (s.rev !== n + 1) return false;
  if (s.reason === "resign") return s.result === (n % 2 ? "1-0" : "0-1");
  if (s.reason === "accepted")
    return s.result === "1/2-1/2" && s.offers.at(-1) === n;
  if (s.reason === "flag")
    return !!s.initialMs && !s[active(s)] && s.result === engine.flag;
  return s.reason === "aborted" && s.result === "*" && !s.votes.length;
}
