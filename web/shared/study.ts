import { results, type Result, type Rules } from "./rules";
import { maxMoves } from "./protocol";

export const maxStudy = 1024 * 1024;
export interface Line {
  fen?: string;
  moves: string[];
  name: string;
  pgn?: string;
  result: Result;
}
export interface Study {
  main: Line;
  branches: Line[];
}

export function parseStudy(rules: Rules, source: string): Study {
  if (source.length > maxStudy || source.includes("\0"))
    throw Error("Open one game up to 1 MB.");
  const tags = new Map<string, string>();
  let body = "";
  for (const row of source.split(/\r\n?|\n/)) {
    if (!row.trim()) continue;
    const pair = /^\s*\[(\w+)\s+"([^"\\]*(?:\\.[^"\\]*)*)"\s*\]\s*$/.exec(row);
    if (pair) {
      if (body || pair[2].length > 512 || tags.has(pair[1]))
        throw Error("Check the headers and open one game at a time.");
      tags.set(pair[1], pair[2]);
    } else body += row + "\n";
  }
  const fen = tags.get("FEN");
  if ((!fen && tags.get("SetUp") === "1") || !rules.load([], fen))
    throw Error("Check the starting FEN.");
  const header = tags.get("Result");
  if (header && !results.includes(header as Result))
    throw Error("Invalid Result header.");
  const main: Line = {
    fen: fen ? rules.fen : undefined,
    moves: [],
    name: "Main line",
    result: "*",
  };
  const branches: Line[] = [];
  const stack: { line: Line; before: string; after: string }[] = [];
  let line = main,
    before = "",
    total = 0,
    replayed = 0;
  let end: Result | undefined;
  // Match from the current offset. No skipped punctuation or partial comments.
  const lexer = /\s+|\{[^}]*\}|;[^\n]*|\$\d+|\d+\.{1,3}|[^\s(){};$]+|[(){}$]/y;
  while (lexer.lastIndex < body.length) {
    const token = lexer.exec(body)?.[0];
    if (!token || token === "{" || token === "}" || token === "$")
      throw Error("Invalid comment or annotation.");
    if (/^[\s{;$]/.test(token)) continue;
    if (end) throw Error("Open one game. Remove moves after the result.");
    if (token === "(") {
      if (!line.moves.length || stack.length >= 32 || branches.length >= 2048)
        throw Error("Missing parent move or too many variations.");
      stack.push({ line, before, after: rules.fen });
      line = { fen: before, moves: [], name: "", result: "*" };
      branches.push(line);
      if (!rules.load([], before)) throw Error("Invalid variation position.");
    } else if (token === ")") {
      const parent = stack.pop();
      if (!parent || !line.moves.length)
        throw Error("Empty or unmatched variation.");
      const fields = line.fen!.split(" ");
      line.name =
        fields[5] +
        (fields[1] === "b" ? "… " : ". ") +
        rules.san.slice(0, 6).join(" ");
      line.result = rules.result;
      line.pgn = rules.pgn();
      ({ line, before } = parent);
      replayed += line.moves.length;
      if (replayed > 131072 || !rules.load(line.moves, line.fen))
        throw Error("Simplify this variation tree.");
    } else if (results.includes(token as Result)) {
      if (stack.length) throw Error("Unexpected result inside a variation.");
      end = token as Result;
    } else if (
      /^\d+\.{1,3}$/.test(token) ||
      token === "..." ||
      token === "e.p."
    ) {
      const parent = stack.at(-1);
      if (parent && !line.moves.length) {
        const fields = parent.after.split(" ");
        if (token === fields[5] + (fields[1] === "w" ? "." : "...")) {
          line.fen = parent.after;
          if (!rules.load([], line.fen)) throw Error("Invalid continuation.");
        }
      }
    } else {
      if (token.length > 32 || ++total > 16384 || line.moves.length >= maxMoves)
        throw Error("Move or game is too long.");
      before = rules.fen;
      const move = rules.playSan(token);
      if (!move)
        throw Error(
          "Cannot play " +
            token +
            " at half-move " +
            (line.moves.length + 1) +
            ".",
        );
      line.moves.push(move);
    }
  }
  if (stack.length) throw Error("Unclosed variation.");
  if (!main.moves.length && !main.fen && (!end || end === "*"))
    throw Error("No moves found.");
  const result = end ?? (header as Result | undefined);
  if (
    (end && header && end !== header) ||
    (rules.result !== "*" &&
      result &&
      result !== "*" &&
      result !== rules.result)
  )
    throw Error("The result does not match the game.");
  main.result = rules.result !== "*" ? rules.result : (result ?? "*");
  return { main, branches };
}
