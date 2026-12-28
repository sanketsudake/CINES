import { piece, pieces } from "./board";

// Each player shows the opponent's pieces they took. Identical pieces share
// an icon so the clock and the player name stay readable on a phone.
export function showCaptures(
  tray: HTMLElement,
  white: boolean,
  codes: string,
  balance: number,
) {
  const lead = Math.max(0, white ? balance : -balance);
  const key = (white ? "w" : "b") + codes + lead;
  if (tray.dataset.captures === key) return;
  tray.dataset.captures = key;
  tray.replaceChildren();

  const player = white ? "White" : "Black";
  const victim = white ? "black" : "white";
  const labels: string[] = [];
  for (let i = 0; i < codes.length;) {
    const code = codes[i];
    const start = i++;
    while (codes[i] === code) ++i;
    const count = i - start;
    const name = pieces[code.toLowerCase()];
    labels.push(count + " " + victim + " " + name + (count > 1 ? "s" : ""));
    const group = document.createElement("span");
    group.append(piece(code));
    if (count > 1) group.append("×" + count);
    tray.append(group);
  }

  let description = labels.length
    ? player + " captured " + labels.join(", ") + "."
    : "";
  if (lead) {
    const points = document.createElement("b");
    points.textContent = "+" + lead;
    tray.append(points);
    description +=
      " " +
      player +
      " leads by " +
      lead +
      (lead === 1 ? " point." : " points.");
  }
  tray.title = description.trim();
  tray.setAttribute("aria-label", tray.title);
}
