import type { Room } from "./room";

// The aggregate table contains only UTC dates and totals. Each change is part
// of the same transaction as its room. Full days roll off after 400 days.
export type Signal =
  "created" | "joined" | "resumed" | "disconnected" | "left" | "expired";
const fields = [
  "created",
  "joined",
  "join_ms",
  "expired",
  "cancelled",
  "rematches",
  "started",
  "completed",
  "duration_ms",
  "white_wins",
  "black_wins",
  "draws",
  "aborted",
  "disconnected",
  "resumed",
  "left",
] as const;
type Field = (typeof fields)[number];
const schema = fields
  .map((key) => key + " INTEGER NOT NULL DEFAULT 0")
  .join(",");

export class RoomMetrics {
  constructor(private sql: Pick<SqlStorage, "exec">) {
    sql.exec(`CREATE TABLE IF NOT EXISTS cines_daily (
      day TEXT PRIMARY KEY, ${schema}
    ) WITHOUT ROWID`);
  }

  // No public ingestion or reporting endpoint. Only the actor can advance
  // a room. Ignore games that predate collection, ranked rooms and test hosts.
  record(room: Room, now: number, signal?: Signal) {
    const tracker = room.metrics;
    if (!tracker || room.players) return 0;
    const { phase, reason, result } = room.state;
    const add: Partial<Record<Field, number>> = {};
    if (signal === "created") add.created = 1;
    if (signal === "joined") {
      add.joined = 1;
      add.join_ms = Math.max(0, now - room.created);
    }
    if (tracker.match !== room.matches) {
      tracker.match = room.matches;
      delete tracker.start;
      delete tracker.ended;
      add.rematches = 1;
    }
    if (phase === "live") {
      if (tracker.start === undefined) {
        tracker.start = now;
        add.started = 1;
      }
      if (
        signal === "disconnected" ||
        signal === "left" ||
        signal === "resumed"
      )
        add[signal] = 1;
    } else if (!tracker.ended) {
      if (phase === "final" && tracker.start !== undefined) {
        tracker.ended = true;
        if (reason === "aborted") add.aborted = 1;
        else {
          add.completed = 1;
          add.duration_ms = Math.max(0, now - tracker.start);
          add[
            result === "1-0"
              ? "white_wins"
              : result === "0-1"
                ? "black_wins"
                : "draws"
          ] = 1;
        }
      } else if (phase === "closed" || signal === "expired") {
        tracker.ended = true;
        if (phase === "waiting" && !room.state.assignment) add.expired = 1;
        else add.cancelled = 1;
      }
    }
    // Only use known column names. No writes on normal moves or receipt replays.
    const keys = fields.filter((k) => add[k] !== undefined);
    if (!keys.length) return 0;
    const day = new Date(now).toISOString().slice(0, 10);
    const update = keys.map((k) => k + "=" + k + "+excluded." + k).join(",");
    const row = this.sql.exec(
      `INSERT INTO cines_daily(day,${keys.join(",")}) VALUES(?,${keys.map(() => "?").join(",")})
       ON CONFLICT(day) DO UPDATE SET ${update}`,
      day,
      ...keys.map((k) => add[k]!),
    );
    const old = this.sql.exec(
      "DELETE FROM cines_daily WHERE day < date(?, '-399 days')",
      day,
    );
    return row.rowsWritten + old.rowsWritten;
  }
}
