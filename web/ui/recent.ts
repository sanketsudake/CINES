import { formatTime } from "./clock";
import {
  recent,
  statistics,
  gameTitle,
  forgetPast,
  type LocalGame,
} from "./games";
import {
  dialog,
  action,
  close,
  options,
  confirmAction,
  alertUser,
} from "./dialog";

export function historyDialog(
  game: LocalGame,
  switchGame: (next: LocalGame) => void,
) {
  let data;
  try {
    data = recent(game);
  } catch {
    dialog(
      "Recent games",
      "Storage is unavailable. You can still save the current game as PGN.",
    );
    return;
  }
  const { games, canClear } = data;
  dialog(
    "Recent games",
    games.length
      ? statistics(games)
      : "Play a move to save a game on this device.",
  );
  const list = document.createElement("div");
  list.className = "recent";
  options.append(list);
  for (const entry of games) {
    const current = game.key === entry.key && game.updated === entry.updated;
    const row = action(
      "",
      () => (current ? close() : switchGame(entry)),
      "",
      list,
    );
    const title = document.createElement("strong");
    title.textContent = gameTitle(entry);
    const result = document.createElement("b");
    result.textContent = entry.result === "*" ? "In play" : entry.result;
    const info = document.createElement("span");
    info.textContent =
      (current ? "Current · " : "") +
      new Date(entry.updated).toLocaleString(undefined, {
        dateStyle: "short",
        timeStyle: "short",
      });
    const opening = document.createElement("span");
    const clock = entry.clock;
    opening.textContent = [
      clock ? formatTime(clock.white) + " / " + formatTime(clock.black) : "",
      entry.opening + (entry.moves.length > 6 ? " …" : ""),
    ]
      .filter(Boolean)
      .join(" · ");
    row.append(title, result, info, opening);
    if (current) row.setAttribute("aria-current", "true");
  }
  if (canClear)
    action(
      "Clear history",
      () =>
        confirmAction(
          "Clear history?",
          "Delete previous local games and their results from this device. The active save stays.",
          "Clear history",
          () => {
            try {
              forgetPast(game);
            } catch {
              alertUser("Could not clear history.");
            }
          },
        ),
      "danger",
    );
}
