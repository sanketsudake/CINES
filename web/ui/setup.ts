import { levels } from "./opponent";

function control(id: string) {
  const template = document.querySelector<HTMLTemplateElement>("#" + id)!;
  return template.content.firstElementChild!.cloneNode(true) as HTMLElement;
}

export function chooseSide(
  parent: HTMLElement,
  initial: "White" | "Black",
  random = false,
) {
  const picker = control("pieceChoices");
  if (!random) picker.querySelector("label:last-child")!.remove();
  for (const input of picker.querySelectorAll("input"))
    input.checked = input.value === initial;
  parent.append(picker);
  picker
    .querySelector<HTMLInputElement>("input:checked")!
    .focus({ preventScroll: true });
  return () => picker.querySelector<HTMLInputElement>("input:checked")!.value;
}

export function chooseLevel(parent: HTMLElement, initial: number) {
  const picker = control("levelChoice");
  const range = picker.querySelector("input")!;
  const current = picker.querySelector("strong")!;
  const rail = picker.querySelector<HTMLElement>(".rail")!;
  const limits = picker.querySelectorAll(".limits span");
  limits[0].textContent = levels[0];
  limits[1].textContent = levels[levels.length - 1];
  range.max = String(levels.length - 1);
  range.valueAsNumber = initial;
  const stops = levels.map(() => rail.appendChild(document.createElement("i")));
  const update = () => {
    const value = range.valueAsNumber;
    current.textContent = levels[value];
    range.setAttribute("aria-valuetext", levels[value]);
    rail.style.setProperty("--fill", (100 * value) / (levels.length - 1) + "%");
    stops.forEach((stop, i) => stop.classList.toggle("filled", i <= value));
  };
  range.oninput = update;
  update();
  parent.append(picker);
  return range;
}
