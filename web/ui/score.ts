import { element, button, sheet } from "./dialog";

// Each local move opens a position. Live room moves stay read-only.
export function score(
  list: HTMLElement,
  moves: readonly string[],
  ply: number,
  review?: (ply: number) => void,
  fen?: string,
) {
  const fields = fen?.split(" ");
  const offset = fields?.[1] === "b" ? 1 : 0;
  const first = Number(fields?.[5] ?? 1);
  const atBottom = list.scrollHeight - list.clientHeight - list.scrollTop < 16;
  const old = list.querySelector<HTMLButtonElement>("[aria-current]");
  const previous = old?.dataset.ply;
  let i = -offset;
  for (; moves.length && i < moves.length; i += 2) {
    const index = (i + offset) / 2;
    let row = list.children[index];
    const key =
      first +
      " " +
      (review ? "local " : "") +
      moves[i] +
      " " +
      (moves[i + 1] ?? "");
    if (row?.getAttribute("data-moves") === key) continue;
    if (!row) {
      row = document.createElement("div");
      list.append(row);
    }
    row.setAttribute("data-moves", key);
    const number = document.createElement("span");
    number.textContent = first + index + ".";
    row.replaceChildren(number);
    for (let j = i; j < Math.min(i + 2, moves.length); j++) {
      const span = document.createElement("span");
      if (j < 0) {
        span.textContent = "…";
        row.append(span);
        continue;
      }
      span.textContent = moves[j];
      if (!review) {
        row.append(span);
        continue;
      }
      const target = document.createElement("button");
      target.dataset.ply = String(j + 1);
      target.tabIndex = -1;
      target.setAttribute(
        "aria-label",
        "Review " +
          number.textContent +
          ((j + offset) % 2 ? ".. " : " ") +
          moves[j],
      );
      target.onclick = () => review(j + 1);
      target.append(span);
      row.append(target);
    }
  }
  while (list.children.length > (i + offset) / 2)
    list.lastElementChild?.remove();
  const selected =
    review && ply
      ? (list.children[Math.floor((ply + offset - 1) / 2)]?.children[
          (ply + offset) % 2 ? 1 : 2
        ] as HTMLButtonElement)
      : undefined;
  if (old !== selected) {
    old?.removeAttribute("aria-current");
    selected?.setAttribute("aria-current", "step");
  }
  if (!ply) list.scrollTop = 0;
  else if (atBottom && ply === moves.length) list.scrollTop = list.scrollHeight;
  else if (selected && (ply !== moves.length || previous !== String(ply - 1))) {
    const bounds = list.getBoundingClientRect(),
      cell = selected.getBoundingClientRect();
    if (cell.top < bounds.top) list.scrollTop += cell.top - bounds.top;
    else if (cell.bottom > bounds.bottom)
      list.scrollTop += cell.bottom - bounds.bottom;
  }
}

export function bindReplay(
  position: () => { ply?: number; length: number } | undefined,
  review: (ply?: number) => void,
  takeBack: (redo: boolean) => void,
) {
  button("undo").onclick = () => takeBack(false);
  button("review").onclick = () => {
    review(0);
    button("next").focus();
  };
  button("return").onclick = () => {
    review();
    button("review").focus({ preventScroll: true });
  };
  button("first").onclick = () => review(0);
  button("prev").onclick = () => review((position()?.ply ?? 0) - 1);
  button("next").onclick = () => review((position()?.ply ?? 0) + 1);
  document.addEventListener("keydown", (event) => {
    if (sheet.open || event.altKey || event.defaultPrevented) return;
    if (event.key === "F6") {
      event.preventDefault();
      element("board")
        .querySelector<HTMLButtonElement>('[tabindex="0"]')
        ?.focus();
      return;
    }
    if (
      !event.metaKey &&
      !event.ctrlKey &&
      event.key.toLowerCase() === "f" &&
      element("board").contains(document.activeElement)
    ) {
      button("flip").click();
      return;
    }
    const local = position();
    if (!local) return;
    const { ply: reviewing, length } = local;
    if (event.metaKey || event.ctrlKey) {
      if (event.key.toLowerCase() === "z" && reviewing === undefined) {
        event.preventDefault();
        takeBack(event.shiftKey);
      }
      return;
    }
    if (reviewing !== undefined && event.key === "Escape") {
      review();
      return;
    }
    if (
      !length ||
      (reviewing === undefined &&
        !element("score").contains(document.activeElement))
    )
      return;
    const ply = reviewing ?? length;
    const keys: Record<string, number> = {
      ArrowLeft: ply - 1,
      ArrowRight: ply + 1,
      Home: 0,
      End: length,
    };
    if (Object.hasOwn(keys, event.key)) {
      event.preventDefault();
      review(keys[event.key]);
    }
  });
}
