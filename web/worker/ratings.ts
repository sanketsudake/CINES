import type { Room } from "./room";
import { other } from "../shared/protocol";

// Called from the transaction that commits the first final state.
// Only matched games have a player mapping. A key has one open match.
export function rating(sql: SqlStorage, key: string) {
  const row = sql
    .exec<{ elo: number; games: number }>(
      "SELECT elo,games FROM players WHERE player=?",
      key,
    )
    .toArray()[0];
  return row ?? { elo: 1200, games: 0 };
}
export function finish(sql: SqlStorage, r: Room) {
  const s = r.state;
  if (!r.players || !(s.phase === "closed" || s.phase === "final")) return;
  const white = r.players[s.white],
    black = r.players[other(s.white)];
  const active = sql
    .exec("DELETE FROM matches WHERE room=? RETURNING player", s.room)
    .toArray();
  if (active.length !== 2 || s.result === "*") return;
  const a = rating(sql, white),
    b = rating(sql, black);
  const score = s.result === "1-0" ? 1 : s.result === "0-1" ? 0 : 0.5;
  const delta = Math.round(
    24 * (score - 1 / (1 + 10 ** ((b.elo - a.elo) / 400))),
  );
  for (const [player, elo] of [
    [white, a.elo + delta],
    [black, b.elo - delta],
  ] as const)
    sql.exec(
      "INSERT INTO players VALUES(?,?,1) ON CONFLICT(player) DO UPDATE SET elo=excluded.elo,games=games+1",
      player,
      elo,
    );
}
