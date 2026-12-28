export const element = (id: string) => document.getElementById(id)!;
export const button = (id: string) => element(id) as HTMLButtonElement;
export const sheet = element("sheet") as HTMLDialogElement;
export const options = element("options");
export const alertUser = (message: string) => {
  element("notice").textContent = message;
};
let cleanup: (() => void) | undefined;
export function onDismiss(dispose: () => void) {
  cleanup = dispose;
}
export const close = () => {
  cleanup?.();
  cleanup = undefined;
  delete sheet.dataset.wide;
  sheet.close();
  options.replaceChildren();
  delete sheet.dataset.promotion;
  delete sheet.dataset.decision;
};
export function dialog(title: string, text = "") {
  close();
  element("title").textContent = title;
  if (text) {
    const p = document.createElement("p");
    p.textContent = text;
    options.append(p);
  }
  sheet.showModal();
  sheet.scrollTop = 0;
}
export function action(
  text: string,
  run: () => void,
  kind = "",
  parent: HTMLElement = options,
) {
  const b = document.createElement("button");
  b.textContent = text;
  b.className = kind;
  b.onclick = run;
  parent.append(b);
  return b;
}
export function input(label: string, value = "", readonly = false) {
  const title = document.createElement("label");
  title.textContent = label;
  const t = document.createElement("textarea");
  t.value = value;
  t.readOnly = readonly;
  t.autocomplete = "off";
  t.spellcheck = false;
  t.autocapitalize = "off";
  t.onfocus = () => {
    if (readonly) t.select();
  };
  title.append(t);
  options.append(title);
  return t;
}
export function select(label: string, values: string[]) {
  const title = document.createElement("label");
  title.textContent = label;
  const select = document.createElement("select");
  for (const value of values) select.append(new Option(value));
  title.append(select);
  options.append(title);
  return select;
}
export function confirmAction(
  title: string,
  description: string,
  label: string,
  accept: () => void,
) {
  dialog(title, description);
  action("Keep playing", close);
  action(
    label,
    () => {
      close();
      accept();
    },
    "danger",
  );
}

export async function copyText(label: string, text: string) {
  const menu = options.firstElementChild;
  try {
    await navigator.clipboard.writeText(text);
    if (menu === options.firstElementChild) {
      close();
      alertUser(label + " copied.");
    }
  } catch {
    if (menu !== options.firstElementChild) return;
    dialog("Copy " + label, "Select the text and copy it.");
    const field = input(label, text, true);
    field.focus();
    field.select();
    action("Done", close);
  }
}
