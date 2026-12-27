import {
  active,
  presenceProtocol,
  leaveCode,
  type Presence,
  hex,
  id,
  seatNames,
  turn,
  count,
  type Seat,
  type State,
} from "../shared/protocol";
import type { Rules } from "../shared/rules";
import { valid, type Intent } from "./validate";
const local = location.origin === "http://127.0.0.1:8787";
export const site = local ? location.origin : "https://playcines.ssudake.com";
const url = site.replace(/^http/, "ws") + "/cines/web/v1";
const host = new URL(site);
const prefix = "CINES1|" + host.hostname + "|" + (host.port || 443) + "|";
export function parseInvite(value: string) {
  const text = value.trim();
  if (!text.startsWith(prefix)) return;
  const [room, invite, end, pin, ...extra] = text
    .slice(prefix.length)
    .split("|");
  if (hex(room) && hex(invite, 64) && end === "" && pin === "" && !extra.length)
    return { room, invite };
}
export class Session {
  state?: State;
  seat?: Seat;
  room = "";
  private secret = "";
  private fallback = "";
  private invite = "";
  private socket?: WebSocket;
  private timer = 0;
  private attempt = 0;
  private approved = false;
  private voted = false;
  private ack = 0;
  private stopped = false;
  private synced = false;
  private measured = 0;
  private left = 0;
  pending?: Intent;
  opponent: Presence = "online";
  message = "Connecting…";
  ranked = false;
  constructor(
    private engine: Rules,
    private update: () => void,
  ) {}
  create(white: Seat, seconds: number, increment: number) {
    this.invite = id(32);
    this.seat = "creator";
    this.connect({
      type: "create",
      invite: this.invite,
      white,
      initialMs: seconds * 1000,
      incrementMs: increment * 1000,
    });
  }
  join(card: { room: string; invite: string }) {
    this.room = card.room;
    this.seat = "guest";
    this.connect({ type: "claim", ...card });
  }
  queue(key: string) {
    this.ranked = true;
    this.connect({ type: "queue", secret: key });
  }
  get card() {
    return this.invite &&
      this.room &&
      this.state?.phase === "waiting" &&
      !this.state.assignment
      ? prefix + this.room + "|" + this.invite + "||"
      : "";
  }
  get ready() {
    return this.synced && !this.pending && !this.stopped;
  }
  get canPlay() {
    return (
      this.ready &&
      this.state?.phase === "live" &&
      turn(this.state) === this.seat
    );
  }
  get ended() {
    return this.stopped;
  }
  time(white: boolean) {
    const s = this.state;
    if (!s?.initialMs) return "";
    const field = white ? "whiteMs" : "blackMs";
    const ms =
      s.phase === "live" && field === active(s)
        ? Math.max(0, this.left - (performance.now() - this.measured))
        : s[field];
    const seconds = Math.ceil(ms / 1000);
    return (
      Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0")
    );
  }
  private watchdog(ms = 10000) {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.socket?.close(), ms);
  }
  stop(leaving = false) {
    this.stopped = true;
    this.synced = false;
    clearTimeout(this.timer);
    if (
      leaving &&
      this.state?.phase === "live" &&
      this.socket?.readyState === WebSocket.OPEN
    )
      this.socket.close(leaveCode);
    else this.socket?.close();
    this.socket = undefined;
    this.secret = this.fallback = this.invite = "";
  }
  private fail(message: string) {
    this.stop();
    this.message = message;
    this.update();
  }
  refresh() {
    if (this.stopped) return;
    if (
      this.socket?.readyState === WebSocket.OPEN &&
      this.synced &&
      this.state
    ) {
      const { room, game } = this.state;
      this.socket.send(
        JSON.stringify({ v: 1, type: "sync", room, game, id: id() }),
      );
      this.watchdog();
    }
  }
  private resume() {
    this.connect({ type: "resume", room: this.room, secret: this.secret });
  }
  private connect(login: { type: string; [key: string]: unknown }) {
    const ws = (this.socket = new WebSocket(url, presenceProtocol));
    const token = id(),
      proposed = id(32);
    let bound = false,
      sent = false;
    this.watchdog();
    ws.onopen = () => {
      if (this.socket !== ws) return;
      if (ws.protocol !== presenceProtocol || ws.url !== url) {
        this.fail("Unexpected server.");
        return;
      }
      ws.send(
        JSON.stringify({ ...login, v: 1, id: token, nextSecret: proposed }),
      );
      sent = true;
    };
    ws.onmessage = (e) => {
      if (this.socket !== ws) return;
      try {
        if (typeof e.data !== "string" || e.data.length > 65536) throw Error();
        const m = JSON.parse(e.data);
        if (m.v !== 1) throw Error();
        if (!bound) {
          if (m.id !== token) throw Error();
          if (m.type === "queued" && login.type === "queue") {
            this.message = "Finding a player…";
            this.watchdog(65000);
            this.update();
            return;
          }
          if (m.type === "error") {
            if (this.fallback) {
              this.secret = this.fallback;
              this.fallback = "";
              ws.close();
              this.resume();
              return;
            }
            this.fail("Room or player key unavailable.");
            return;
          }
          if (
            m.type !== "bound" ||
            !hex(m.room) ||
            !seatNames.includes(m.seat) ||
            (this.seat && m.seat !== this.seat) ||
            (this.room && m.room !== this.room)
          )
            throw Error();
          this.room = m.room;
          this.seat = m.seat;
          this.secret = proposed;
          this.fallback = "";
          bound = true;
          this.watchdog();
          return;
        }
        if (!this.seat) throw Error();
        if (m.type === "error" && this.pending?.id === m.id) {
          if (this.pending?.type === "ready") this.approved = false;
          if (this.pending?.type === "rematch") this.voted = false;
          this.pending = undefined;
          this.ack = 0;
          this.message = "Action declined. Check the board.";
          this.update();
          return;
        }
        if (m.room !== this.room) throw Error();
        const prev = this.state;
        if (m.type === "presence") {
          if (
            !prev ||
            m.game !== prev.game ||
            !["online", "offline", "left"].includes(m.status)
          )
            throw Error();
          if (this.opponent !== m.status) {
            this.opponent = m.status;
            this.update();
          }
          return;
        }
        if (
          m.type === "receipt" &&
          m.id === this.pending?.id &&
          m.game === prev?.game &&
          count(m.serial)
        ) {
          this.ack = m.serial;
          return;
        }
        if (
          m.type === "clock" &&
          prev &&
          m.game === prev.game &&
          prev.rev === m.rev &&
          count(m.leftMs, prev[active(prev)])
        ) {
          this.left = m.leftMs;
          this.measured = performance.now();
          return;
        }
        if (
          m.type !== "state" ||
          !valid(
            m,
            prev,
            this.seat,
            this.approved,
            this.voted,
            this.pending,
            this.engine,
          )
        )
          throw Error();
        if (!this.synced || (this.ack && m.serial >= this.ack)) {
          this.pending = undefined;
          this.ack = 0;
        }
        if (!this.pending) clearTimeout(this.timer);
        if (m.game !== prev?.game) {
          this.approved = this.voted = false;
          this.opponent = "online";
        }
        if (m.assignment) this.invite = "";
        if (
          m.phase === "waiting" &&
          !m.ready.includes(this.seat) &&
          !this.pending
        )
          this.approved = false;
        if (
          !this.synced ||
          prev?.game !== m.game ||
          prev?.rev !== m.rev ||
          prev?.phase !== m.phase
        ) {
          this.left = m[active(m)];
          this.measured = performance.now();
        }
        this.state = m;
        this.message = "";
        this.attempt = 0;
        this.synced = true;
        if (m.phase === "closed") this.stop();
        this.update();
      } catch {
        this.engine.load(this.state?.moves ?? []);
        this.fail("Game verification failed. Play stopped.");
      }
    };
    ws.onclose = () => {
      if (this.socket !== ws || this.stopped) return;
      clearTimeout(this.timer);
      this.synced = false;
      if (!this.secret || ++this.attempt > 5) {
        this.fail(
          this.ranked && !this.room
            ? "No match found. Try again."
            : "Connection closed.",
        );
        return;
      }
      if (!bound && sent) {
        this.fallback = this.secret;
        this.secret = proposed;
      }
      this.opponent = "online";
      this.message = "Reconnecting…";
      this.update();
      this.timer = window.setTimeout(
        () => this.resume(),
        Math.min(8000, 500 * 2 ** this.attempt),
      );
    };
  }
  submit(type: string, uci?: string, offer = false) {
    if (
      !this.ready ||
      !this.socket ||
      this.socket.readyState !== WebSocket.OPEN ||
      !this.state
    )
      return;
    const { room, game, rev, assignment } = this.state;
    const intent = {
      type,
      id: id(),
      ...(type === "ready"
        ? { assignment }
        : type === "cancel"
          ? {}
          : { base: rev }),
      ...(uci ? { uci, offer } : {}),
    };
    if (type === "ready") this.approved = true;
    if (type === "rematch") this.voted = true;
    this.message = "";
    this.pending = intent;
    this.socket.send(JSON.stringify({ ...intent, v: 1, room, game }));
    this.watchdog();
    this.update();
  }
}
export function profile(
  secret: string,
): Promise<{ elo: number; games: number }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, "cines.v1"),
      token = id();
    const timeout = setTimeout(() => ws.close(), 8000);
    ws.onopen = () =>
      ws.send(JSON.stringify({ type: "profile", v: 1, id: token, secret }));
    ws.onmessage = (e) => {
      try {
        const m = JSON.parse(e.data);
        if (
          m.type === "profile" &&
          m.id === token &&
          count(m.games) &&
          Number.isSafeInteger(m.elo)
        )
          resolve(m);
      } finally {
        ws.close();
      }
    };
    ws.onclose = () => {
      clearTimeout(timeout);
      reject(new Error("Profile unavailable"));
    };
  });
}
