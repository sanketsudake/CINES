import { uci, type Result } from "./rules";
// Only clients that negotiate this protocol receive presence frames.
// Game messages and the native v1 protocol stay unchanged.
export const presenceProtocol = "cines.presence.v1";
export const leaveCode = 4001;
export type Presence = "online" | "offline" | "left";
export const seatNames = ["creator", "guest"] as const;
export type Seat = (typeof seatNames)[number];
export const other = (seat: Seat): Seat =>
  seat === "creator" ? "guest" : "creator";
export const turn = (s: State) =>
  s.moves.length % 2 ? other(s.white) : s.white;
export const active = (s: State) =>
  s.moves.length % 2 ? "blackMs" : "whiteMs";
export const id = (bytes = 16) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
export const hex = (s: unknown, n = 32): s is string =>
  typeof s === "string" && s.length === n && /^[0-9a-f]+$/.test(s);
export const count = (n: unknown, max = Number.MAX_SAFE_INTEGER): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= max;
export const maxMoves = 4096;
export interface State {
  v: 1;
  type: "state";
  room: string;
  game: string;
  parent: string;
  assignment: string;
  serial: number;
  phase: "waiting" | "live" | "final" | "closed";
  white: Seat;
  initialMs: number;
  incrementMs: number;
  ready: Seat[];
  votes: Seat[];
  rev: number;
  moves: string[];
  offers: number[];
  whiteMs: number;
  blackMs: number;
  result: Result;
  reason:
    | "mate"
    | "draw"
    | "flag"
    | "resign"
    | "accepted"
    | "aborted"
    | "cancelled"
    | "none";
}
const fields = {
  create: "invite nextSecret white initialMs incrementMs",
  claim: "room invite nextSecret",
  resume: "room secret nextSecret",
  ready: "room game assignment",
  cancel: "room game",
  sync: "room game",
  move: "room game base uci offer",
  accept: "room game base",
  resign: "room game base",
  rematch: "room game base",
  queue: "secret nextSecret",
  profile: "secret",
};
export type Command = {
  v: 1;
  id: string;
  type: keyof typeof fields;
  room: string;
  game: string;
  secret: string;
  nextSecret: string;
  invite: string;
  white: Seat;
  initialMs: number;
  incrementMs: number;
  assignment: string;
  base: number;
  uci: string;
  offer: boolean;
};
export function command(raw: string): Command | null {
  // Limit the grammar before JSON.parse can discard duplicate keys.
  if (raw.length > 1024 || /[^ -~]|[\\[\]]/.test(raw)) return null;
  let m: Command;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (
    !m ||
    m.v !== 1 ||
    typeof m.type !== "string" ||
    !Object.hasOwn(fields, m.type)
  )
    return null;
  const keys = ["id", ...fields[m.type].split(" ")];
  if (
    Object.keys(m).length !== keys.length + 2 ||
    raw.split(":").length !== keys.length + 3
  )
    return null;
  for (const k of keys) {
    const val = m[k as keyof Command];
    if (
      k === "white"
        ? !seatNames.includes(m.white)
        : k === "initialMs" || k === "incrementMs"
          ? !count(val, k === "initialMs" ? 86400000 : 3600000) ||
            val % 1000 !== 0
          : k === "base"
            ? !count(val, maxMoves + 1)
            : k === "offer"
              ? typeof val !== "boolean"
              : k === "uci"
                ? typeof val !== "string" || !uci.test(val)
                : !hex(
                    val,
                    ["invite", "secret", "nextSecret"].includes(k) ? 64 : 32,
                  )
    )
      return null;
  }
  if (
    (m.nextSecret &&
      (m.nextSecret === m.invite || m.nextSecret === m.secret)) ||
    (!m.initialMs && m.incrementMs)
  )
    return null;
  return m;
}
