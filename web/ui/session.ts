import {
  active,
  presenceProtocol,
  resumeProtocol,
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
import { reply, valid, type Intent } from "../shared/validate";
import { formatTime } from "./clock";
import { invitation, site } from "./invitations";
import { verify } from "./verification";
import { participation, track } from "./analytics";

const url = site.replace(/^http/, "ws") + "/cines/web/v1";
export class Session {
  state?: State;
  seat?: Seat;
  room = "";
  private secret = "";
  private fallback = "";
  private uncertain = false;
  private syncId = "";
  private recovering = false;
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
  get invitation() {
    return this.invite &&
      this.room &&
      this.state?.phase === "waiting" &&
      !this.state.assignment
      ? invitation(this.room, this.invite)
      : undefined;
  }
  get ready() {
    return this.synced && !this.pending && !this.stopped && !this.recovering;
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
    return formatTime(ms);
  }
  private watchdog(ms = 10000) {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.socket?.close(), ms);
  }
  stop(leaving = false) {
    if (
      leaving &&
      !this.stopped &&
      !this.ranked &&
      this.state?.phase === "live"
    )
      track("private_left", { game_mode: "private" });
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
    if (this.stopped || this.syncId) return;
    if (
      this.socket?.readyState === WebSocket.OPEN &&
      this.synced &&
      this.state
    ) {
      const { room, game } = this.state;
      this.syncId = id();
      this.socket.send(
        JSON.stringify({ v: 1, type: "sync", room, game, id: this.syncId }),
      );
      this.watchdog();
    }
  }
  private resume() {
    this.connect({ type: "resume", room: this.room, secret: this.secret });
  }
  private connect(
    login: { type: string; [key: string]: unknown },
    token = id(),
  ) {
    const protocol =
      login.type === "resume" ? resumeProtocol : presenceProtocol;
    const ws = (this.socket = new WebSocket(url, protocol));
    const proposed = id(32);
    let bound = false,
      sent = false;
    this.watchdog();
    ws.onopen = () => {
      if (this.socket !== ws) return;
      if (ws.protocol !== protocol || ws.url !== url) {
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
        const m = reply(e.data);
        if (!bound) {
          if (m.id !== token) throw Error();
          if (
            m.type === "challenge" &&
            login.type === "create" &&
            !login.proof &&
            location.origin === site
          ) {
            clearTimeout(this.timer);
            this.socket = undefined;
            ws.close();
            this.message = "Waiting for verification";
            this.update();
            void verify(m.sitekey, token).then((proof) => {
              if (this.stopped) return;
              if (!proof) return this.fail("Room creation cancelled.");
              this.message = "Creating room…";
              this.update();
              this.connect({ ...login, proof }, token);
            });
            return;
          }
          if (m.type === "queued" && login.type === "queue") {
            this.message = "Finding a player…";
            this.watchdog(65000);
            this.update();
            return;
          }
          if (m.type === "error") {
            if (this.fallback && m.code === "unavailable") {
              this.secret = this.fallback;
              this.fallback = "";
              ws.close();
              this.resume();
              return;
            }
            if (login.type === "claim")
              track("invite_failed", { game_mode: "private" });
            this.fail(
              m.code === "busy"
                ? "Private rooms are busy. Try later or play locally."
                : login.type === "claim"
                  ? "This invitation expired or was used. Ask for a new link."
                  : "Room or player key unavailable.",
            );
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
          this.uncertain = false;
          bound = true;
          this.watchdog();
          return;
        }
        if (!this.seat) throw Error();
        if (m.type === "error" && m.id === this.syncId) {
          this.syncId = "";
          // An expiry can race a foreground sync. Wait for the final state.
          if (m.code === "closed" && this.state?.phase === "live") return;
          if (m.code === "conflict") return;
          throw Error();
        }
        if (m.type === "error" && this.pending?.id === m.id) {
          if (this.pending?.type === "ready") this.approved = false;
          if (this.pending?.type === "rematch") this.voted = false;
          this.pending = undefined;
          this.ack = 0;
          if (!this.syncId) clearTimeout(this.timer);
          this.message =
            m.code === "busy"
              ? "Rematches are busy. Try again later."
              : "Action declined. Check the board.";
          this.update();
          return;
        }
        if (m.room !== this.room) throw Error();
        const prev = this.state;
        if (this.recovering && m.type !== "state") return;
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
          prev &&
          m.game === prev.game &&
          count(m.serial) &&
          m.serial > prev.serial &&
          count(m.rev) &&
          (m.rev === prev.rev || m.rev === prev.rev + 1)
        ) {
          this.ack = m.serial;
          return;
        }
        if (
          m.type === "clock" &&
          prev &&
          prev.phase === "live" &&
          prev.initialMs &&
          m.game === prev.game &&
          prev.rev === m.rev &&
          count(m.leftMs, prev[active(prev)])
        ) {
          const now = performance.now();
          this.left = Math.max(
            0,
            Math.min(m.leftMs, this.left - (now - this.measured)),
          );
          this.measured = now;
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
        const duplicate =
          this.synced &&
          !this.recovering &&
          !this.pending &&
          prev?.serial === m.serial;
        this.syncId = "";
        if (
          !this.synced ||
          this.recovering ||
          (this.ack && m.serial >= this.ack)
        ) {
          this.pending = undefined;
          this.ack = 0;
        }
        if (!this.pending) clearTimeout(this.timer);
        this.recovering = false;
        if (duplicate) return;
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
          prev?.game !== m.game ||
          prev?.rev !== m.rev ||
          prev?.phase !== m.phase
        ) {
          this.left = m[active(m)];
          this.measured = performance.now();
        }
        if (!this.ranked) {
          if (!this.synced && prev?.phase === "live")
            track("private_resumed", { game_mode: "private" });
          participation(m, prev);
        }
        this.state = m;
        this.message = "";
        this.attempt = 0;
        this.synced = true;
        if (m.phase === "closed") this.stop();
        this.update();
      } catch {
        this.engine.load(this.state?.moves ?? []);
        if (bound && this.synced && this.state && !this.recovering) {
          this.recovering = true;
          this.message = "Checking game…";
          this.syncId = "";
          this.refresh();
          this.update();
          return;
        }
        this.fail("Game verification failed. Play stopped.");
      }
    };
    ws.onclose = () => {
      if (this.socket !== ws || this.stopped) return;
      if (!this.ranked && this.synced && this.state?.phase === "live")
        track("private_disconnected", { game_mode: "private" });
      clearTimeout(this.timer);
      this.syncId = "";
      this.recovering = false;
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
        if (this.uncertain) {
          this.fail("Could not confirm your seat. Start a new game.");
          return;
        }
        this.uncertain = true;
        this.fallback = this.secret;
        this.secret = proposed;
      }
      this.opponent = "online";
      this.message = "Reconnecting…";
      this.update();
      this.timer = window.setTimeout(
        () => this.resume(),
        Math.min(30000, (500 + Math.random() * 250) * 2 ** this.attempt),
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
    ws.onopen = () => {
      if (ws.url !== url || ws.protocol !== "cines.v1") {
        ws.close();
        return;
      }
      ws.send(JSON.stringify({ type: "profile", v: 1, id: token, secret }));
    };
    ws.onmessage = (e) => {
      try {
        const m = reply(e.data);
        if (
          m.type === "profile" &&
          m.id === token &&
          count(m.games) &&
          Number.isSafeInteger(m.elo)
        )
          resolve(m);
      } catch {
        reject(new Error("Profile unavailable"));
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
