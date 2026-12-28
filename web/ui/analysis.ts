import type { Rules } from "../shared/rules";
import type { LocalGame } from "./games";
import { revision } from "./assets";
import { action, dialog, onDismiss, options } from "./dialog";
import { diagram } from "./practice";
import { grid, message } from "./study";

type Row = ReturnType<Rules["review"]>;
const verdict = (loss: number) =>
  loss >= 300 ? "Blunder" : loss >= 100 ? "Mistake" : loss ? "Good" : "Best";
const value = (score: number) =>
  (score > 0 ? "+" : score < 0 ? "−" : "") +
  (Math.abs(score) >= 30000 ? "Mate" : (Math.abs(score) / 100).toFixed(2));

export function analyse(
  engine: Rules,
  game: LocalGame,
  flipped: boolean,
  index?: number,
) {
  dialog(index === undefined ? "Game analysis" : "Move review");
  const total = index === undefined ? game.moves.length : 1;
  const rows: Row[] = [];
  const summary = message();
  summary.textContent = "Analysing…";
  const graph = document.createElement("canvas");
  graph.className = "evaluation";
  graph.width = 800;
  graph.height = 160;
  graph.setAttribute(
    "aria-label",
    "Evaluation by move. Above the line favours White.",
  );
  graph.hidden = total < 4;
  options.append(graph);
  const details = message();
  const board = diagram();
  const compare = action("Show best move", () => {
    alternative = !alternative;
    show();
  });
  compare.disabled = true;
  const controls = grid();
  controls.hidden = total === 1;
  const jumps = document.createElement("select");
  jumps.setAttribute("aria-label", "Analysed moves");
  jumps.disabled = true;
  jumps.onchange = () => choose(jumps.selectedIndex);
  const back = action(
    "Previous move",
    () => choose(selected - 1),
    "",
    controls,
  );
  const next = action("Next move", () => choose(selected + 1), "", controls);
  const blunder = action("Next blunder", () => {
    for (let n = 1; n <= rows.length; n++) {
      const i = (selected + n) % rows.length;
      if (rows[i].loss >= 300) {
        choose(i);
        break;
      }
    }
  });
  back.disabled = next.disabled = blunder.disabled = true;
  blunder.hidden = jumps.hidden = total === 1;
  options.append(jumps);
  const note = message();
  note.textContent =
    "Built-in engine estimate. Positive scores favour White. Negative scores favour Black.";
  const sums = [0, 0],
    counts = [0, 0];
  const accuracy = (side: number) =>
    counts[side] ? Math.round(sums[side] / counts[side]) + "%" : "–";
  let selected = 0,
    alternative = false;
  function choose(i: number) {
    if (!rows[i]) return;
    selected = i;
    alternative = false;
    show();
    draw();
  }
  function show() {
    const row = rows[selected];
    const uci = alternative ? row.best : row.move;
    if (!engine.load([uci], row.fen)) return;
    board.update(engine, flipped, uci, false);
    compare.disabled = !row.loss;
    compare.textContent = alternative ? "Show played move" : "Show best move";
    const position = row.fen.split(" ");
    const lead = position[5] + (position[1] === "w" ? ". " : "… ");
    const loss =
      row.loss >= 10000
        ? "Mate threat"
        : "Lost " + (row.loss / 100).toFixed(2) + " pawns";
    details.textContent =
      lead +
      (alternative
        ? row.san + " · Best move"
        : row.played +
          " · " +
          verdict(row.loss) +
          " · " +
          (row.loss ? loss : value(row.score)));
    back.disabled = !selected;
    next.disabled = selected === rows.length - 1;
    jumps.selectedIndex = selected;
  }
  function draw() {
    if (graph.hidden || !rows.length) return;
    const ctx = graph.getContext("2d");
    if (!ctx) return;
    const color = getComputedStyle(graph);
    ctx.clearRect(0, 0, 800, 160);
    const x = (i: number) => 10 + (i * 780) / Math.max(1, total - 1);
    const y = (score: number) => 80 - 70 * Math.tanh(score / 380);
    ctx.strokeStyle = color.getPropertyValue("--line");
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 80);
    ctx.lineTo(800, 80);
    ctx.stroke();
    ctx.strokeStyle = color.color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    rows.forEach((row, i) => ctx.lineTo(x(i), y(row.score)));
    ctx.stroke();
    ctx.fillStyle = color.color;
    ctx.beginPath();
    ctx.arc(x(selected), y(rows[selected].score), 9, 0, Math.PI * 2);
    ctx.fill();
  }
  graph.onclick = (event) =>
    choose(
      Math.min(
        rows.length - 1,
        Math.max(
          0,
          Math.round(
            (((event.offsetX / graph.clientWidth) * 800 - 10) * (total - 1)) /
              780,
          ),
        ),
      ),
    );
  let worker: Worker | undefined,
    frame = 0;
  onDismiss(() => {
    worker?.terminate();
    cancelAnimationFrame(frame);
  });
  const fail = () => {
    summary.textContent = "Analysis unavailable. Close and try again.";
    worker?.terminate();
  };
  try {
    worker = new Worker("/study.js" + revision, { type: "module" });
    worker.onerror = fail;
    worker.onmessage = ({ data }: { data: { row?: Row } }) => {
      if (!summary.isConnected) return;
      const row = data.row;
      if (!row) {
        fail();
        return;
      }
      rows.push(row);
      const parts = row.fen.split(" ");
      const side = parts[1] === "w" ? 0 : 1;
      sums[side] += 100 * Math.exp(-row.loss / 300);
      counts[side]++;
      if (row.loss >= 300) blunder.disabled = false;
      jumps.append(
        new Option(
          parts[5] +
            (side ? "… " : ". ") +
            row.played +
            " · " +
            value(row.score) +
            " · " +
            verdict(row.loss),
        ),
      );
      jumps.disabled = false;
      if (rows.length === 1) show();
      next.disabled = selected === rows.length - 1;
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          draw();
          summary.textContent =
            rows.length +
            " of " +
            total +
            " · Accuracy · White " +
            accuracy(0) +
            " · Black " +
            accuracy(1);
        });
      if (rows.length === total) worker?.terminate();
    };
    worker.postMessage({ moves: game.moves, fen: game.fen, index });
  } catch {
    fail();
  }
}
