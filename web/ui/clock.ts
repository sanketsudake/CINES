import { count, maxMoves } from "../shared/protocol";
import { action } from "./dialog";

export interface Control {
  base: number;
  increment: number;
}
export interface Clock extends Control {
  white: number;
  black: number;
}

export function freshClock(control?: Control): Clock | undefined {
  return (
    control && {
      base: control.base,
      increment: control.increment,
      white: control.base,
      black: control.base,
    }
  );
}

export function validClock(value: Clock) {
  if (
    !count(value?.base, 86400000) ||
    value.base < 1000 ||
    !count(value.increment, 3600000)
  )
    return false;
  const limit = value.base + maxMoves * value.increment;
  return count(value.white, limit) && count(value.black, limit);
}

export function formatTime(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

// Only the current tab's monotonic origin stays in memory. Stored games
// contain the remaining time, so an inactive game never loses time.
export class LocalTimer {
  private since?: number;
  private clock?: Clock;
  start(clock: Clock) {
    if (clock !== this.clock || this.since === undefined)
      this.since = performance.now();
    this.clock = clock;
  }
  stop() {
    this.since = undefined;
    this.clock = undefined;
  }
  tick(white: boolean) {
    if (!this.clock || this.since === undefined) return false;
    const now = performance.now();
    const elapsed = Math.max(0, Math.floor(now - this.since));
    this.since += elapsed;
    const key = white ? "white" : "black";
    this.clock[key] = Math.max(0, this.clock[key] - elapsed);
    return this.clock[key] === 0;
  }
}

export function timePicker(parent: HTMLElement, initial?: Control) {
  const picker = document.createElement("fieldset");
  picker.className = "time-picker";
  const legend = document.createElement("legend");
  legend.textContent = "Time per player";
  const row = document.createElement("div");
  const custom = document.createElement("div");
  custom.className = "time-fields";
  const note = document.createElement("p");
  picker.append(legend, row, custom, note);
  parent.append(picker);
  function seconds(label: string, max: number, value: number, min: number) {
    const field = document.createElement("label");
    field.textContent = label;
    const input = document.createElement("input");
    input.type = "number";
    input.inputMode = "numeric";
    input.min = String(min);
    input.max = String(max);
    input.required = true;
    input.valueAsNumber = value;
    field.append(input);
    custom.append(field);
    return input;
  }
  const base = seconds(
    "Start (seconds)",
    86400,
    (initial?.base ?? 300000) / 1000,
    1,
  );
  const increment = seconds(
    "Add per move (s)",
    3600,
    (initial?.increment ?? 0) / 1000,
    0,
  );
  const presets = [
    [0, 0],
    [60, 0],
    [180, 2],
    [300, 0],
    [600, 5],
  ];
  let selected = 0;
  const choices = [
    "Untimed",
    "1 + 0",
    "3 + 2",
    "5 + 0",
    "10 + 5",
    "Custom",
  ].map((label, i) => action(label, () => choose(i), "", row));
  function choose(i: number) {
    selected = i;
    choices.forEach((b, n) => b.setAttribute("aria-pressed", String(i === n)));
    custom.hidden = !!presets[i];
    note.hidden = i === 0;
    note.textContent = !presets[i]
      ? "The clock starts immediately. Hints and undo are off."
      : presets[i][0] / 60 +
        " min + " +
        presets[i][1] +
        " s per move. Hints and undo are off.";
  }
  const index = initial
    ? presets.findIndex(
        ([s, add]) =>
          s * 1000 === initial.base && add * 1000 === initial.increment,
      )
    : 0;
  choose(index < 0 ? presets.length : index);
  return (): Control | undefined | false => {
    if (!selected) return;
    if (
      !presets[selected] &&
      (!base.reportValidity() || !increment.reportValidity())
    )
      return false;
    const [s, add] = presets[selected] ?? [
      base.valueAsNumber,
      increment.valueAsNumber,
    ];
    return { base: s * 1000, increment: add * 1000 };
  };
}
