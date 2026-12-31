import { DurableObject } from "cloudflare:workers";
import { createHash, timingSafeEqual } from "node:crypto";
import wasm from "../dist/rules.wasm";
import {
  command,
  leaveCode,
  presenceProtocol,
  resumeProtocol,
  id,
  active,
  other,
  type Command,
  type Seat,
} from "../shared/protocol";
import { Rules } from "../shared/rules";
import {
  apply,
  checkedMove,
  deadline,
  expire,
  interrupt,
  limitReached,
  lobby,
  recover,
  type Room,
} from "./room";
import { rating, finish } from "./ratings";
import {
  Admission,
  socketAvailable,
  newSeatLimit,
  type SaveOptions,
} from "./admission";
import { verifyCreation } from "./verify";
import { RoomMetrics, type Signal } from "./metrics";

interface Env {
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
  CHESS: DurableObjectNamespace<Club>;
  SITE: string;
  RANKED: string;
  JOIN: RateLimit;
}
interface Ticket {
  id: string;
  player: string;
  key: string;
  at: number;
}
interface Peer {
  test?: boolean;
  resumeOnly?: boolean;
  verifying?: boolean;
  source?: string;
  browser?: boolean;
  until: number;
  count: number;
  window: number;
  web: boolean;
  presence: boolean;
  room?: string;
  seat?: Seat;
  ticket?: Ticket;
}
const hash = (purpose: string, value: string) =>
  createHash("sha256")
    .update(purpose + ":" + value)
    .digest("hex");
const proves = (a: string, b?: string) =>
  !!b && timingSafeEqual(Buffer.from(a), Buffer.from(b));
// Scope the existing digests too, so active test rooms can still resume.
const scoped = (r: Room, role: Seat | "invite", digest: string) =>
  hash(r.state.room + ":" + role, digest);
const peer = (ws: WebSocket): Peer => ws.deserializeAttachment();
const send = (ws: WebSocket, msg: object) => {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
};
const error = (ws: WebSocket, id: string, code = "unavailable") =>
  send(ws, { v: 1, type: "error", id, code });

export default {
  async fetch(req: Request, env: Env) {
    const url = new URL(req.url),
      h = req.headers,
      origin = h.get("Origin");
    const protocol = h.get("Sec-WebSocket-Protocol");
    const desktop = url.pathname === "/cines/v1" && origin === null;
    const web =
      url.pathname === "/cines/web/v1" &&
      !!origin &&
      [
        env.SITE,
        "capacitor://cines.localhost",
        "https://cines.localhost",
      ].includes(origin);
    if (
      req.method !== "GET" ||
      url.origin !== env.SITE ||
      url.search ||
      (!desktop && !web) ||
      h.has("Authorization") ||
      h.has("Cookie") ||
      h.get("Upgrade")?.toLowerCase() !== "websocket" ||
      (protocol !== "cines.v1" &&
        !(
          web &&
          (protocol === presenceProtocol || protocol === resumeProtocol)
        ))
    )
      return new Response(null, { status: 403 });
    const source = h.get("CF-Connecting-IP") ?? "local";
    if (!(await env.JOIN.limit({ key: source })).success)
      return new Response(null, { status: 429 });
    return env.CHESS.getByName("club-v1").fetch(req);
  },
} satisfies ExportedHandler<Env>;

// A bounded club keeps both seats, queue and Elo in one synchronous
// transaction domain. There are no intervals or idle socket polls.
export class Club extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;
  private admissions = new Admission(this.sql);
  private metrics = new RoomMetrics(this.sql);
  private engine = new Rules(wasm);
  private checked = new Set<string>();
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec(`
     CREATE TABLE IF NOT EXISTS rooms(room TEXT PRIMARY KEY,due INTEGER NOT NULL,data TEXT NOT NULL);
     CREATE INDEX IF NOT EXISTS deadlines ON rooms(due);
     CREATE TABLE IF NOT EXISTS decisions(room TEXT,decision TEXT PRIMARY KEY,request TEXT,response TEXT);
     CREATE INDEX IF NOT EXISTS by_room ON decisions(room);
     CREATE TABLE IF NOT EXISTS receipts(
       room TEXT, decision TEXT, request TEXT, response TEXT,
       PRIMARY KEY(room,decision)
     ) WITHOUT ROWID;
     CREATE TABLE IF NOT EXISTS players(player TEXT PRIMARY KEY,elo INTEGER,games INTEGER);
     CREATE TABLE IF NOT EXISTS matches(player TEXT PRIMARY KEY,room TEXT);
   `);
    ctx.storage.transactionSync(() => this.admissions.importRooms(Date.now()));
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong"),
    );
  }
  private sockets() {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === 1);
  }
  private read(key: string, closing?: Seat): Room | undefined {
    const row = this.sql
      .exec<{ data: string }>("SELECT data FROM rooms WHERE room=?", key)
      .toArray()[0];
    if (!row) return;
    let r: Room;
    try {
      r = JSON.parse(row.data);
      if (r.state.room !== key) return;
      if (!this.checked.has(key)) {
        const { game, moves, reason } = r.state;
        const receipts = moves.length
          ? this.sql
              .exec<{ n: number }>(
                `SELECT COUNT(DISTINCT json_extract(response,'$.rev')) AS n FROM (
             SELECT response FROM receipts WHERE room=? UNION ALL
             SELECT response FROM decisions WHERE room=?
           ) WHERE json_extract(response,'$.game')=?
           AND json_extract(response,'$.rev') BETWEEN 1 AND ?`,
                key,
                key,
                game,
                moves.length + Number(reason === "aborted"),
              )
              .one().n
          : 0;
        const restored = this.ctx
          .getWebSockets()
          .map(peer)
          .filter((p) => p.room === key && p.seat)
          .map((p) => p.seat!);
        if (closing) restored.push(closing);
        const recovery = recover(
          r,
          Date.now(),
          this.engine,
          restored,
          receipts,
        );
        if (recovery === "invalid") return;
        if (recovery === "interrupted") {
          this.ctx.storage.transactionSync(() => this.save(r));
          this.publish(r);
        }
        this.checked.add(key);
      }
    } catch (error) {
      if (!(error instanceof SyntaxError || error instanceof TypeError))
        throw error;
      // A broken record is unavailable until its scheduled cleanup. Never
      // infer a winner from partial history or emit the stored credentials.
      return;
    }
    if (!r.scoped) {
      for (const role of ["creator", "guest", "invite"] as const)
        if (r[role]) r[role] = scoped(r, role, r[role]);
      r.scoped = true;
    }
    return r;
  }
  private save(r: Room, options: SaveOptions = {}, signal?: Signal) {
    const now = Date.now();
    if (limitReached(r)) interrupt(r, now);
    const writes = this.metrics.record(r, now, signal);
    this.admissions.save(r, now, options, writes);
    this.sql.exec(
      `INSERT INTO rooms VALUES(?,?,?) ON CONFLICT(room)
       DO UPDATE SET due=excluded.due, data=excluded.data`,
      r.state.room,
      deadline(r),
      JSON.stringify(r),
    );
    finish(this.sql, r);
  }
  private peers(room: string) {
    return this.sockets().filter((ws) => peer(ws).room === room);
  }
  private publish(r: Room, targets = this.peers(r.state.room)) {
    const s = r.state;
    for (const ws of targets) {
      send(ws, s);
      if (s.phase === "live" && s.initialMs)
        send(ws, {
          v: 1,
          type: "clock",
          room: s.room,
          game: s.game,
          rev: s.rev,
          leftMs: Math.max(0, s[active(s)] + r.since - Date.now()),
        });
    }
  }
  // Presence is independent of chess revisions, decisions and time controls.
  private presence(r: Room, peers = this.peers(r.state.room)) {
    const { room, game, phase, assignment } = r.state;
    if (!assignment || (phase !== "waiting" && phase !== "live")) return;
    for (const ws of peers) {
      const p = peer(ws);
      if (!p.presence || !p.seat) continue;
      const opponent = other(p.seat);
      const online = peers.some((w) => peer(w).seat === opponent);
      send(ws, {
        v: 1,
        type: "presence",
        room,
        game,
        status: online ? "online" : r.left === opponent ? "left" : "offline",
      });
    }
  }
  private async schedule() {
    // Check storage after hibernation too. An earlier wake is harmless.
    const armed = await this.ctx.storage.getAlarm();
    let due =
      this.sql
        .exec<{ due: number }>("SELECT due FROM rooms ORDER BY due LIMIT 1")
        .toArray()[0]?.due ?? Infinity;
    for (const ws of this.sockets())
      due = Math.min(due, peer(ws).until || Infinity);
    if (Number.isFinite(due) && (armed === null || due < armed)) {
      this.admissions.charge(1, Date.now());
      await this.ctx.storage.setAlarm(due);
    }
  }
  async alarm() {
    const now = Date.now();
    for (const ws of this.sockets()) {
      const p = peer(ws);
      if (p.until && p.until <= now) ws.close(1008, "Session expired");
    }
    const due = this.sql
      .exec<{ room: string }>(
        "SELECT room FROM rooms WHERE due<=? ORDER BY due LIMIT 8",
        now,
      )
      .toArray();
    for (const row of due) {
      const key = row.room;
      const r = this.read(key);
      if (r && deadline(r) > now) continue;
      if (r && expire(r, now, this.engine)) {
        this.ctx.storage.transactionSync(() => this.save(r));
        this.publish(r);
      } else {
        this.checked.delete(key);
        this.ctx.storage.transactionSync(() => {
          this.admissions.release(key, now);
          const deleted =
            this.sql.exec("DELETE FROM decisions WHERE room=?", key)
              .rowsWritten +
            this.sql.exec("DELETE FROM receipts WHERE room=?", key)
              .rowsWritten +
            this.sql.exec("DELETE FROM matches WHERE room=?", key).rowsWritten +
            this.sql.exec("DELETE FROM rooms WHERE room=?", key).rowsWritten;
          const writes = r ? this.metrics.record(r, now, "expired") : 0;
          this.admissions.charge(deleted + writes, now);
        });
        for (const ws of this.peers(key)) ws.close(1000, "Room expired");
      }
    }
    await this.schedule();
  }
  async fetch(req: Request) {
    const sockets = this.ctx.getWebSockets();
    const protocol = req.headers.get("Sec-WebSocket-Protocol");
    const resumeOnly = protocol === resumeProtocol;
    if (
      !socketAvailable(
        sockets.length,
        sockets.filter((w) => !peer(w).seat).length,
        resumeOnly,
      )
    ) {
      this.admissions.refused(Date.now());
      return new Response(null, { status: 503 });
    }
    const [client, server] = Object.values(new WebSocketPair());
    const presence = resumeOnly || protocol === presenceProtocol;
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      test: /CINES-Test|HeadlessChrome|Playwright/i.test(
        req.headers.get("User-Agent") ?? "",
      ),
      source: this.admissions.source(
        req.headers.get("CF-Connecting-IP") ?? "local",
        Date.now(),
      ),
      resumeOnly,
      browser: req.headers.get("Origin") === this.env.SITE,
      until: Date.now() + 5000,
      count: 0,
      window: Date.now(),
      web: req.headers.has("Origin"),
      presence,
    });
    await this.schedule();
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: {
        "Sec-WebSocket-Protocol": protocol!,
      },
    });
  }
  private bind(ws: WebSocket, r: Room, seat: Seat, requestId: string) {
    const p = peer(ws);
    const { room } = r.state;
    this.checked.add(room);
    for (const old of this.peers(room))
      if (old !== ws && peer(old).seat === seat) {
        old.serializeAttachment({
          ...peer(old),
          room: undefined,
          seat: undefined,
        });
        old.close(1008, "Seat resumed");
      }
    ws.serializeAttachment({
      ...p,
      source: undefined,
      ticket: undefined,
      room,
      seat,
      until: 0,
    });
    send(ws, { v: 1, type: "bound", room, seat, id: requestId });
  }
  private available() {
    return (
      this.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM rooms").one().n <
      256
    );
  }
  private login(ws: WebSocket, c: Command, now: number) {
    const create = c.type === "create";
    if (create && !this.available()) return false;
    const r = create ? lobby(c, now) : this.read(c.room);
    if (!r || deadline(r) <= now) return false;
    const s = r.state;
    let seat: Seat;
    if (create) {
      seat = "creator";
      if (!peer(ws).test) r.metrics = { match: r.matches };
      r.invite = scoped(r, "invite", hash("seat", c.invite));
    } else if (
      c.type === "claim" &&
      s.phase === "waiting" &&
      !s.assignment &&
      proves(scoped(r, "invite", hash("seat", c.invite)), r.invite)
    ) {
      seat = "guest";
      s.assignment = id();
      delete r.invite;
      delete r.abandoned;
    } else if (c.type === "resume") {
      const current = hash("seat", c.secret);
      if (proves(scoped(r, "creator", current), r.creator)) seat = "creator";
      else if (proves(scoped(r, "guest", current), r.guest)) seat = "guest";
      else return false;
      s.ready = s.ready.filter((name) => name !== seat);
      if (r.left === seat) delete r.left;
      delete r.abandoned;
    } else return false;
    const key = hash("seat", c.nextSecret);
    for (const role of ["creator", "guest", "invite"] as const)
      if (proves(scoped(r, role, key), r[role])) return false;
    r[seat] = scoped(r, seat, key);
    r.attached = [...new Set([...(r.attached ?? []), seat])];
    if (!create) s.serial++;
    this.ctx.storage.transactionSync(() => {
      if (create) this.admissions.start(s.room, now, peer(ws).source, c.invite);
      if (c.type === "claim") this.admissions.paired(s.room, now);
      this.save(
        r,
        { fresh: create },
        create ? "created" : c.type === "claim" ? "joined" : "resumed",
      );
    });
    this.bind(ws, r, seat, c.id);
    this.publish(r);
    this.presence(r);
    return true;
  }
  private match(ws: WebSocket, c: Command, now: number) {
    if (!peer(ws).web || this.env.RANKED !== "on") return false;
    const player = hash("player", c.secret);
    if (c.type === "profile") {
      send(ws, {
        v: 1,
        type: "profile",
        id: c.id,
        ...rating(this.sql, player),
      });
      ws.close(1000);
      return true;
    }
    const tickets = this.sockets().filter(
      (w) => peer(w).ticket && peer(w).until > now,
    );
    if (
      !this.available() ||
      tickets.some((w) => peer(w).ticket!.player === player) ||
      this.sql
        .exec("SELECT player FROM matches WHERE player=?", player)
        .toArray().length
    )
      return false;
    const key = hash("seat", c.nextSecret);
    const first = tickets.sort(
      (a, b) => peer(a).ticket!.at - peer(b).ticket!.at,
    )[0];
    if (!first) {
      ws.serializeAttachment({
        ...peer(ws),
        until: now + 60000,
        ticket: { player, key, id: c.id, at: now },
      });
      send(ws, { v: 1, type: "queued", id: c.id, ...rating(this.sql, player) });
      return true;
    }
    const ticket = peer(first).ticket!;
    if (key === ticket.key) return false;
    const r = lobby(
      {
        white: parseInt(id(1), 16) % 2 ? "creator" : "guest",
        initialMs: 300000,
        incrementMs: 3000,
      },
      now,
    );
    r.state.assignment = id();
    r.creator = scoped(r, "creator", ticket.key);
    r.guest = scoped(r, "guest", key);
    r.attached = ["creator", "guest"];
    r.players = { creator: ticket.player, guest: player };
    this.ctx.storage.transactionSync(() => {
      for (const name of [ticket.player, player])
        this.sql.exec("INSERT INTO matches VALUES(?,?)", name, r.state.room);
      this.admissions.start(r.state.room, now);
      this.save(r, { fresh: true });
    });
    this.bind(first, r, "creator", ticket.id);
    this.bind(ws, r, "guest", c.id);
    this.publish(r);
    return true;
  }
  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const p = peer(ws),
      now = Date.now();
    if (now - p.window >= 1000) {
      p.count = 0;
      p.window = now;
    }
    const c =
      typeof raw === "string" &&
      command(raw, !!p.browser && p.presence && !p.seat && !p.resumeOnly);
    if (
      !c ||
      (p.resumeOnly && !p.seat && c.type !== "resume") ||
      p.verifying ||
      ++p.count > 10 ||
      p.ticket ||
      (p.until && now >= p.until) ||
      ws.readyState !== 1
    ) {
      ws.close(1008);
      return;
    }
    ws.serializeAttachment(p);
    if (!p.room || !p.seat) {
      if (c.type === "claim" && this.sockets().length > newSeatLimit) {
        this.admissions.refused(now);
        error(ws, c.id, "busy");
        ws.close(1008);
        return;
      }
      if (c.type === "create" || c.type === "queue") {
        const check = () =>
          this.admissions.check(
            Date.now(),
            this.sockets().length,
            p.source,
            c.invite,
          );
        const status = check();
        const sitekey = this.env.TURNSTILE_SITE_KEY,
          secret = this.env.TURNSTILE_SECRET;
        if (
          status === "verify" &&
          sitekey &&
          secret &&
          p.browser &&
          p.presence &&
          c.type === "create"
        ) {
          if (!c.proof) {
            send(ws, { v: 1, type: "challenge", id: c.id, sitekey });
            ws.close(1000);
            return;
          }
          ws.serializeAttachment({ ...p, verifying: true });
          const verified = await verifyCreation(
            secret,
            c.proof,
            new URL(this.env.SITE).hostname,
            c.id,
          );
          if (ws.readyState !== 1) return;
          if (!verified || Date.now() >= p.until || check() === "busy") {
            this.admissions.refused(Date.now());
            error(ws, c.id, "busy");
            ws.close(1008);
            return;
          }
          ws.serializeAttachment(p);
        } else if (status !== "allow") {
          this.admissions.refused(now);
          error(ws, c.id, "busy");
          ws.close(1008);
          return;
        }
      }
      const ok =
        c.type === "queue" || c.type === "profile"
          ? this.match(ws, c, now)
          : ["create", "claim", "resume"].includes(c.type) &&
            this.login(ws, c, Date.now());
      if (!ok) {
        this.admissions.refused(now);
        error(ws, c.id);
        ws.close(1008);
      }
      await this.schedule();
      return;
    }
    let r = p.room === c.room ? this.read(p.room) : undefined;
    if (!r || c.game !== r.state.game) {
      error(ws, c.id, "conflict");
      return;
    }
    const result =
      now < deadline(r) ? checkedMove(r, c, p.seat, this.engine) : undefined;
    if (
      r.state.initialMs &&
      r.state.phase === "live" &&
      (result !== undefined || c.type === "accept" || c.type === "resign")
    ) {
      // Worker time advances at I/O boundaries. Yield after replay and fence
      // the seat and game again before the synchronous decision and write.
      await scheduler.wait(1);
      const current = peer(ws);
      if (
        ws.readyState !== 1 ||
        current.room !== p.room ||
        current.seat !== p.seat
      )
        return;
      r = this.read(p.room);
      if (!r || r.state.game !== c.game) {
        error(ws, c.id, "conflict");
        return;
      }
    }
    const decision = Date.now();
    if (decision < r.since && interrupt(r, decision)) {
      this.ctx.storage.transactionSync(() => this.save(r));
      this.publish(r);
      await this.schedule();
      return;
    }
    if (decision >= deadline(r)) {
      error(ws, c.id, "closed");
      await this.alarm();
      return;
    }
    if (c.type === "sync") {
      this.publish(r, [ws]);
      this.presence(r);
      return;
    }
    const oldKey = c.game + p.seat + c.id;
    // Read both pre-upgrade formats until the last old room expires.
    const prior = this.sql
      .exec<{ request: string; response: string }>(
        `SELECT request,response FROM receipts WHERE room=? AND decision=?
         UNION ALL SELECT request,response FROM decisions
         WHERE room=? AND decision IN (?,?) LIMIT 1`,
        p.room,
        oldKey,
        p.room,
        p.room + oldKey,
        oldKey,
      )
      .toArray()[0];
    const fingerprint = hash(
      "request",
      JSON.stringify(c, Object.keys(c).sort()),
    );
    if (prior) {
      if (prior.request !== fingerprint) error(ws, c.id, "conflict");
      else send(ws, JSON.parse(prior.response));
      this.publish(r, [ws]);
      return;
    }
    if (
      c.type === "rematch" &&
      this.admissions.check(decision, this.sockets().length) !== "allow"
    ) {
      error(ws, c.id, "busy");
      return;
    }
    const before = r.state;
    const both = this.peers(p.room).some(
      (w) => peer(w).seat === other(p.seat!),
    );
    if (!apply(r, c, p.seat, decision, result, both)) {
      const stale = c.base !== undefined && c.base !== before.rev;
      error(
        ws,
        c.id,
        stale ? "conflict" : before.phase === "final" ? "closed" : "illegal",
      );
      this.publish(r, [ws]);
      return;
    }
    const receipt = {
      v: 1,
      type: "receipt",
      id: c.id,
      room: p.room,
      game: c.game,
      serial: r.state.serial,
      rev: before.rev,
    };
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(
        "INSERT INTO receipts VALUES(?,?,?,?)",
        p.room,
        oldKey,
        fingerprint,
        JSON.stringify(receipt),
      );
      if (before.game !== r.state.game)
        this.admissions.start(p.room!, decision);
      this.save(r, { receipt: true });
    });
    send(ws, receipt);
    this.publish(r);
    await this.schedule();
  }
  private detach(ws: WebSocket, code?: number) {
    const p = peer(ws);
    if (!p.room || !p.seat) return;
    const remaining = this.peers(p.room).filter((w) => w !== ws);
    // The old socket can finish closing after the seat was resumed.
    if (remaining.some((w) => peer(w).seat === p.seat)) return;
    const r = this.read(p.room, p.seat);
    if (!r) return;
    const attached = r.attached?.includes(p.seat);
    r.attached = r.attached?.filter((seat) => seat !== p.seat);
    if (
      r.state.phase === "waiting" &&
      !r.state.assignment &&
      p.seat === "creator"
    )
      r.abandoned = Date.now() + 60000;
    if (r.state.ready.includes(p.seat)) {
      r.state.ready = [];
      r.state.serial++;
      this.ctx.storage.transactionSync(() => this.save(r));
      this.publish(r, remaining);
    } else {
      if (p.presence && code === leaveCode && r.state.phase === "live")
        r.left = p.seat;
      this.ctx.storage.transactionSync(() =>
        this.save(
          r,
          {},
          !attached ? undefined : code === leaveCode ? "left" : "disconnected",
        ),
      );
    }
    this.presence(r, remaining);
  }
  async webSocketClose(ws: WebSocket, code: number) {
    this.detach(ws, code);
    if (ws.readyState === 2) ws.close(1000);
    await this.schedule();
  }
  async webSocketError(ws: WebSocket) {
    this.detach(ws);
    await this.schedule();
  }
}
