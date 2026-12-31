import {
  active,
  id,
  maxMoves,
  other,
  turn,
  type Command,
  type Seat,
  type State,
} from "../shared/protocol";
import type { Rules, Result } from "../shared/rules";
import { validRecord } from "../shared/validate";

export interface Room {
  state: State;
  created: number;
  since: number;
  matches: number;
  firstSerial?: number;
  metrics?: { match: number; start?: number; ended?: boolean };
  credit?: { day: number; left: number };
  abandoned?: number;
  scoped?: boolean;
  attached?: Seat[];
  invite?: string;
  creator?: string;
  guest?: string;
  left?: Seat;
  players?: Record<Seat, string>;
}
const day = 86400000;
export function lobby(
  settings: Pick<State, "white" | "initialMs" | "incrementMs">,
  now: number,
  parent?: Room,
): Room {
  const { white, initialMs, incrementMs } = settings;
  return {
    ...parent,
    created: parent?.created ?? now,
    since: now,
    matches: (parent?.matches ?? 0) + 1,
    firstSerial: (parent?.state.serial ?? 0) + 1,
    scoped: true,
    state: {
      v: 1,
      type: "state",
      room: parent?.state.room ?? id(),
      game: id(),
      parent: parent?.state.game ?? "",
      assignment: parent ? id() : "",
      serial: (parent?.state.serial ?? 0) + 1,
      phase: "waiting",
      white: parent ? other(white) : white,
      initialMs,
      incrementMs,
      ready: [],
      votes: [],
      rev: 0,
      moves: [],
      offers: [],
      whiteMs: initialMs,
      blackMs: initialMs,
      result: "*",
      reason: "none",
    },
  };
}

export function deadline(r: Room) {
  const s = r.state;
  const duration =
    s.phase === "live"
      ? s[active(s)] || day
      : s.phase === "closed"
        ? 0
        : 600000;
  return Math.min(
    r.created + 7 * day,
    r.since + duration,
    s.phase === "waiting" && !s.assignment
      ? (r.abandoned ?? Infinity)
      : Infinity,
  );
}
function end(s: State, reason: State["reason"], result: Result = "*") {
  s.phase = "final";
  s.reason = reason;
  s.result = result;
}
export function limitReached(r: Room) {
  return r.state.serial - (r.firstSerial ?? 1) + 1 >= 8192;
}

export function interrupt(r: Room, now: number) {
  const s = r.state;
  if (s.phase === "waiting") {
    s.phase = "closed";
    s.reason = "cancelled";
    s.ready = [];
  } else if (s.phase === "live") {
    end(s, "aborted");
    s.rev++;
  } else return false;
  s.serial++;
  r.since = Math.max(r.created, now);
  return true;
}

// Hibernation restores the sockets. An unexplained loss of a bound seat
// during recovery leaves the authority unable to vouch for the live clock.
export function recover(
  r: Room,
  now: number,
  engine: Rules,
  restored: Seat[],
  committedPlies: number,
) {
  if (
    !Number.isSafeInteger(r.since) ||
    !Number.isSafeInteger(r.created) ||
    r.created > r.since ||
    committedPlies !== r.state.moves.length ||
    !validRecord(r.state, engine)
  )
    return "invalid";
  const lost = r.attached?.some((seat) => !restored.includes(seat));
  if ((lost || now < r.since) && interrupt(r, now)) {
    r.attached = restored;
    return "interrupted";
  }
  return "ok";
}

export function checkedMove(r: Room, c: Command, seat: Seat, engine: Rules) {
  const s = r.state;
  if (
    c.type === "move" &&
    c.game === s.game &&
    s.phase === "live" &&
    c.base === s.rev &&
    seat === turn(s) &&
    engine.load([...s.moves, c.uci])
  )
    return engine.result;
}
export function expire(r: Room, now: number, engine: Rules) {
  const s = r.state;
  if (s.phase !== "live") return false;
  const absolute = now >= r.created + 7 * day;
  if (s.initialMs && !absolute && engine.load(s.moves)) {
    s[active(s)] = 0;
    end(s, "flag", engine.flag);
  } else end(s, "aborted");
  s.rev++;
  s.serial++;
  r.since = now;
  return true;
}

// Operate on a fresh record. The caller persists a successful change and
// its receipt together. Failed requests must leave the record unchanged.
export function apply(
  r: Room,
  c: Command,
  seat: Seat,
  now: number,
  moveResult: Result | undefined,
  both: boolean,
) {
  const s = r.state,
    op = c.type;
  if (
    s.game !== c.game ||
    now >= deadline(r) ||
    now < r.since ||
    limitReached(r)
  )
    return false;
  if (s.phase === "waiting") {
    if (op === "cancel") {
      s.phase = "closed";
      s.reason = "cancelled";
      s.ready = [];
    } else if (
      op === "ready" &&
      s.assignment &&
      s.assignment === c.assignment &&
      !s.ready.includes(seat)
    ) {
      if (!s.ready.length) s.ready = [seat];
      else if (both) {
        s.ready = [];
        s.phase = "live";
        r.since = now;
      } else return false;
    } else return false;
  } else if (c.base !== s.rev) return false;
  else if (
    s.phase === "final" &&
    op === "rematch" &&
    !r.players &&
    r.matches <= 32 &&
    s.reason !== "aborted" &&
    !s.votes.includes(seat)
  ) {
    if (s.votes.length) {
      Object.assign(r, lobby(s, now, r));
      return true;
    }
    s.votes = [seat];
  } else if (s.phase === "live" && turn(s) === seat) {
    const field = active(s);
    if (op === "move") {
      if (moveResult === undefined) return false;
      s.moves.push(c.uci);
      if (moveResult !== "*")
        end(s, moveResult === "1/2-1/2" ? "draw" : "mate", moveResult);
      else if (c.offer) s.offers.push(s.rev + 1);
    } else if (op === "accept" && s.offers.at(-1) === s.rev)
      end(s, "accepted", "1/2-1/2");
    else if (op === "resign")
      end(s, "resign", seat === s.white ? "0-1" : "1-0");
    else return false;
    if (s.initialMs)
      s[field] += r.since - now + (op === "move" ? s.incrementMs : 0);
    r.since = now;
    s.rev++;
    if (s.phase === "live" && s.moves.length >= maxMoves) {
      end(s, "aborted");
      s.rev++;
    }
  } else return false;
  s.serial++;
  if (limitReached(r)) interrupt(r, now);
  return true;
}
