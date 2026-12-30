import { createHash } from "node:crypto";
import { id } from "../shared/protocol";
import type { Room } from "./room";

const day = (now: number) => Math.floor(now / 86400000);
const dailyLimit = 70000;
type Start = { at: number; source: string };
type Daily = { day: number; used: number; salt: string; starts: string };
const digest = (salt: string, value: string) =>
  createHash("sha256")
    .update(salt + ":" + value)
    .digest("hex");

export const newSeatLimit = 112;
export function socketAvailable(
  connected: number,
  pending: number,
  resumeOnly = false,
) {
  // A resume-only socket must still prove its seat in the first frame.
  return connected < 128 && pending < (resumeOnly ? 24 : 16);
}

export function policy({
  used,
  connected,
  active,
  waiting,
  sameSource,
  recent,
  total,
}: {
  used: number;
  connected: number;
  active: number;
  waiting: number;
  sameSource: number;
  recent: number;
  total: number;
}) {
  if (
    used >= dailyLimit ||
    connected > newSeatLimit ||
    active >= 48 ||
    waiting >= 16 ||
    sameSource >= 2 ||
    recent >= 8 ||
    total >= 32
  )
    return "busy";
  return recent >= 4 || total >= 20 || waiting >= 12 ? "verify" : "allow";
}

export type SaveOptions = { receipt?: boolean; fresh?: boolean };

// All admission decisions and commits run synchronously in the same Club.
// Never store an address, a clear invitation, or anything from the game log.
export class Admission {
  // A best-effort signal, never a counter used to admit or refuse a player.
  private denials = 0;
  private minute = -1;

  refused(now: number) {
    const minute = Math.floor(now / 60000);
    if (this.minute !== minute) {
      this.minute = minute;
      this.denials = 0;
    }
    if (++this.denials === 10)
      console.warn("CINES admission pressure", {
        minute,
        denials: this.denials,
      });
  }

  constructor(private sql: SqlStorage) {
    sql.exec(`
      CREATE TABLE IF NOT EXISTS capacity(
        slot INTEGER PRIMARY KEY,day INTEGER,used INTEGER,salt TEXT,starts TEXT);
      CREATE TABLE IF NOT EXISTS seats(
        room TEXT PRIMARY KEY,source TEXT,invite TEXT) WITHOUT ROWID;
    `);
  }

  // Run inside the schema transaction on the first upgrade. Legacy rooms
  // have no recoverable source address or unscoped invitation fingerprint.
  importRooms(now: number) {
    if (
      this.sql.exec("SELECT slot FROM capacity WHERE slot=1").toArray().length
    )
      return;
    const count = this.sql.exec(`INSERT OR IGNORE INTO seats(room,source,invite)
      SELECT room, CASE WHEN json_extract(data,'$.state.phase')='waiting'
        AND json_extract(data,'$.state.assignment')='' THEN 'legacy' END, NULL
      FROM rooms WHERE CASE WHEN json_valid(data) THEN
        json_extract(data,'$.state.phase') IN ('waiting','live') ELSE 0 END`).rowsWritten;
    this.today(now);
    this.charge(count, now);
  }

  private today(now: number): Daily {
    const d = day(now);
    const row = this.sql
      .exec<Daily>("SELECT * FROM capacity WHERE slot=1")
      .toArray()[0];
    if (row && row.day >= d) return row;
    const salt = id(32);
    this.sql.exec(
      "INSERT OR REPLACE INTO capacity VALUES(1,?,1,?,'[]')",
      d,
      salt,
    );
    return { day: d, used: 1, salt, starts: "[]" };
  }

  source(address: string, now: number) {
    return digest(this.today(now).salt, address);
  }

  private starts(row: Daily, now: number): Start[] {
    return JSON.parse(row.starts).filter((s: Start) => s.at > now - 60000);
  }

  check(now: number, connected: number, source?: string, invite?: string) {
    const row = this.today(now);
    const { active, waiting, same, duplicate } = this.sql
      .exec<{
        active: number;
        waiting: number;
        same: number;
        duplicate: number;
      }>(
        `SELECT COUNT(*) AS active, COUNT(source) AS waiting,
          COUNT(CASE WHEN source=? THEN 1 END) AS same,
          COUNT(CASE WHEN invite=? THEN 1 END) AS duplicate FROM seats`,
        source ?? null,
        invite ? digest("waiting", invite) : null,
      )
      .one();
    if (duplicate) return "busy";
    const starts = this.starts(row, now);
    return policy({
      used: row.used,
      connected,
      active,
      waiting,
      sameSource: same,
      recent: starts.filter((s) => s.source === source).length,
      total: starts.length,
    });
  }

  start(room: string, now: number, source?: string, invite?: string) {
    const row = this.today(now);
    const starts = this.starts(row, now);
    starts.push({ at: now, source: source ?? "" });
    this.sql.exec(
      "INSERT INTO seats VALUES(?,?,?)",
      room,
      source ?? null,
      invite ? digest("waiting", invite) : null,
    );
    this.charge(1, now, starts);
  }

  paired(room: string, now: number) {
    this.charge(
      this.sql.exec(
        "UPDATE seats SET source=NULL,invite=NULL WHERE room=?",
        room,
      ).rowsWritten,
      now,
    );
  }

  release(room: string, now: number) {
    this.charge(
      this.sql.exec("DELETE FROM seats WHERE room=?", room).rowsWritten,
      now,
    );
  }

  // Reserve small blocks with the state, so hibernation cannot reset the
  // meter or require a counter write per move. Unused credit expires at UTC midnight.
  save(
    r: Room,
    now: number,
    { receipt = false, fresh = false }: SaveOptions,
    metricWrites = 0,
  ) {
    const units = (fresh ? 3 : 2) + Number(receipt) + metricWrites;
    const credit = r.credit?.day === day(now) ? r.credit.left : 0;
    const reserve = credit >= units ? 0 : r.state.phase === "live" ? 24 : units;
    this.charge(reserve, now);
    r.credit = { day: day(now), left: credit + reserve - units };
    if (r.state.phase === "final" || r.state.phase === "closed")
      this.release(r.state.room, now);
  }

  charge(units: number, now: number, starts?: Start[]) {
    if (!units) return;
    const row = this.today(now);
    const used = row.used + units + 1; // Include the counter update itself.
    this.sql.exec(
      "UPDATE capacity SET used=?,starts=? WHERE slot=1",
      used,
      starts ? JSON.stringify(starts) : row.starts,
    );
    for (const threshold of [50000, dailyLimit, 85000])
      if (row.used < threshold && used >= threshold)
        console.warn("CINES daily write estimate", { day: row.day, threshold });
  }
}
