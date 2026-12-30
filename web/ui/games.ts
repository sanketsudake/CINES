import { freshClock, validClock, type Control, type Clock } from "./clock";
import { count, hex, id, maxMoves } from "../shared/protocol";
import { results, uci, type Result, type Rules } from "../shared/rules";
import {
  defaultOpponent,
  levels,
  validOpponent,
  type Opponent,
} from "./opponent";

const active = "cines.game.v1";
const archive = "cines.recent.v1";
const limit = 50;

export interface LocalGame {
  key: string;
  updated: number;
  moves: string[];
  fen?: string;
  study?: string;
  opponent?: Opponent;
  clock?: Clock;
  finish?: "resign" | "accepted" | "flag";
  result: Result;
  opening: string;
  measured?: { start: number; finished?: boolean };
}

export function newGame(opponent?: Opponent, control?: Control): LocalGame {
  return {
    key: id(),
    updated: 0,
    moves: [],
    opponent,
    clock: freshClock(control),
    result: "*",
    opening: "",
  };
}

export function whiteTurn(game: LocalGame, ply = game.moves.length) {
  return (game.fen?.split(" ")[1] !== "b") === (ply % 2 === 0);
}
export function recordPgn(game: LocalGame, rules: Rules) {
  return game.study ?? rules.pgn(game.result);
}
export function outcome(game: LocalGame, rules: Rules): Result {
  if (game.study) return game.result;
  const automatic = rules.result;
  if (automatic !== "*") return automatic;
  if (game.finish === "flag") return rules.flag;
  if (game.finish === "accepted") return "1/2-1/2";
  if (game.finish === "resign") return whiteTurn(game) ? "0-1" : "1-0";
  return "*";
}

function valid(game: LocalGame) {
  return (
    hex(game?.key) &&
    count(game.updated, 8640000000000000) &&
    (game.fen === undefined ||
      (typeof game.fen === "string" && game.fen.length < 512)) &&
    (game.study === undefined ||
      (typeof game.study === "string" &&
        game.study.length <= 1048576 &&
        !game.clock &&
        !game.opponent)) &&
    Array.isArray(game.moves) &&
    game.moves.length <= maxMoves &&
    game.moves.every((m) => typeof m === "string" && uci.test(m)) &&
    (!game.opponent || validOpponent(game.opponent)) &&
    (!game.clock || validClock(game.clock)) &&
    (game.finish === undefined ||
      (game.finish === "flag" && !!game.clock) ||
      game.finish === "resign" ||
      (game.finish === "accepted" && !game.opponent)) &&
    results.includes(game.result) &&
    typeof game.opening === "string"
  );
}

const hasGame = (game: LocalGame) =>
  !!(game.moves.length || game.finish || game.clock || game.fen || game.study);

function past(): LocalGame[] {
  const games = JSON.parse(localStorage.getItem(archive) ?? "[]");
  if (!Array.isArray(games)) throw Error("Invalid history");
  return games.slice(0, limit).filter(valid);
}

function read(): LocalGame | null | undefined {
  const raw = localStorage.getItem(active);
  if (!raw) return;
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (valid(data)) return data;
  // Earlier boards saved either a move array or {moves, opponent}.
  if (data?.key !== undefined) return null;
  const game = newGame(data?.opponent);
  game.moves = Array.isArray(data) ? data : data?.moves;
  if (!valid(game)) return null;
  return game;
}

export function restore(rules: Rules) {
  const game = read();
  if (game === undefined) return newGame(defaultOpponent());
  if (!game) throw Error("Invalid game");
  if (!rules.load(game.moves, game.fen)) throw Error("Invalid position");
  game.result = outcome(game, rules);
  game.opening = rules.san.slice(0, 6).join(" ");
  return game;
}

export function recent(game: LocalGame) {
  const current = read();
  const others = past().filter((g) => g.key !== current?.key);
  const games = current && hasGame(current) ? [current, ...others] : others;
  return {
    games: games.slice(0, limit),
    canClear:
      !!others.length &&
      current?.key === game.key &&
      current.updated === game.updated,
  };
}

export function save(game: LocalGame, rules: Rules) {
  game.opening = rules.san.slice(0, 6).join(" ");
  const current = read();
  // A stale tab that plays a different continuation gets its own entry.
  if (current?.key === game.key && current.updated !== game.updated)
    game.key = id();
  // Keep a copy while switching games. Quota exhaustion can interrupt
  // either write, and the selected game may still be in the archive.
  let previous: string | null | undefined;
  if (
    current &&
    current.updated &&
    (current.key !== game.key || (!hasGame(current) && hasGame(game)))
  ) {
    previous = localStorage.getItem(archive);
    const entries = past().filter((g) => g.key !== current.key);
    if (entries.some((g) => g.key === game.key && g.updated !== game.updated))
      game.key = id();
    if (hasGame(current)) entries.unshift(current);
    localStorage.setItem(
      archive,
      JSON.stringify(
        entries
          .filter((g) => g.key !== game.key)
          .slice(0, limit - Number(hasGame(game))),
      ),
    );
  }
  const updated = Math.max(Date.now(), game.updated + 1);
  try {
    localStorage.setItem(active, JSON.stringify({ ...game, updated }));
    game.updated = updated;
  } catch (error) {
    if (previous === null) localStorage.removeItem(archive);
    else if (previous !== undefined) localStorage.setItem(archive, previous);
    throw error;
  }
}

export function forgetPast(game: LocalGame) {
  if (!recent(game).canClear) throw Error("Active game changed");
  localStorage.removeItem(archive);
}

export function gameTitle(game: LocalGame) {
  if (game.study) return "Study";
  if (game.fen) return "Custom position";
  const player = game.opponent;
  return player
    ? (player.stockfish ? "Stockfish · " : "") +
        levels[player.level] +
        " · You as " +
        (player.humanWhite ? "White" : "Black")
    : "Pass and play";
}

export function statistics(games: LocalGame[]) {
  const finished = games.filter(
    (g) =>
      !g.study && (!g.fen || g.moves.length || g.finish) && g.result !== "*",
  );
  const solo = finished.filter((g) => g.opponent);
  const wins = solo.filter(
    (g) => g.result === (g.opponent!.humanWhite ? "1-0" : "0-1"),
  ).length;
  const draws = solo.filter((g) => g.result === "1/2-1/2").length;
  return (
    finished.length +
    " completed on this device." +
    (solo.length
      ? " Against the computer you won " +
        wins +
        ", drew " +
        draws +
        " and lost " +
        (solo.length - wins - draws) +
        "."
      : "")
  );
}
