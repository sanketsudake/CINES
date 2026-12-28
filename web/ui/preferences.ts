import { action, alertUser, dialog, options } from "./dialog";
const key = "cines.preferences.v1";
const device = matchMedia("(prefers-color-scheme: dark)");
const themes = ["System", "Light", "Dark"];
let mode = 0,
  sound = false;
let audio: AudioContext | undefined;

function paint() {
  const dark = mode === 2 || (!mode && device.matches);
  document.documentElement.dataset.palette = dark ? "dark" : "light";
  for (const meta of document.querySelectorAll<HTMLMetaElement>(
    'meta[name="theme-color"]',
  ))
    meta.content = dark ? "#13221f" : "#f7f6ef";
}
try {
  const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
  mode = Math.max(0, themes.indexOf(saved.theme));
  sound = saved.sound === true;
} catch {
  /* Use the system defaults. */
}
paint();
device.addEventListener("change", paint);

function save() {
  try {
    localStorage.setItem(key, JSON.stringify({ theme: themes[mode], sound }));
  } catch {
    alertUser("Settings apply only to this tab.");
  }
}

function enableAudio() {
  if (!sound) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume().catch(() => {});
  } catch {
    sound = false;
    alertUser("Sound unavailable on this device.");
  }
}
document.addEventListener("pointerdown", enableAudio);
document.addEventListener("keydown", enableAudio);

export function moveSound() {
  if (!sound || !audio || document.hidden) return;
  const tone = audio.createOscillator(),
    envelope = audio.createGain(),
    now = audio.currentTime;
  tone.type = "triangle";
  tone.frequency.setValueAtTime(680, now);
  tone.frequency.exponentialRampToValueAtTime(170, now + 0.06);
  envelope.gain.setValueAtTime(0.08, now);
  envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
  tone.connect(envelope).connect(audio.destination);
  tone.start(now);
  tone.stop(now + 0.09);
}

export function preferences() {
  dialog("Board settings");
  const legend = document.createElement("h3");
  legend.textContent = "Theme";
  const row = document.createElement("div");
  row.className = "theme-options";
  options.append(legend, row);
  const buttons = themes.map((name, i) =>
    action(
      name,
      () => {
        mode = i;
        paint();
        update();
        save();
      },
      "choice",
      row,
    ),
  );
  const toggle = action(
    "Move sound",
    () => {
      sound = !sound;
      enableAudio();
      moveSound();
      update();
      save();
    },
    "choice",
  );
  function update() {
    buttons.forEach((b, i) =>
      b.setAttribute("aria-pressed", String(mode === i)),
    );
    toggle.setAttribute("aria-pressed", String(sound));
    toggle.textContent = sound ? "Move sound on" : "Move sound off";
  }
  update();
}
