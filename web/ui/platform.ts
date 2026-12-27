import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import { Share } from "@capacitor/share";
export const native = Capacitor.isNativePlatform();
export async function share(text: string) {
  if (native) {
    await Share.share({ text });
    return "Share sheet opened.";
  }
  if (navigator.share) {
    await navigator.share({ text });
    return "Invitation shared.";
  }
  await navigator.clipboard.writeText(text);
  return "Invitation copied.";
}
export function feedback() {
  if (native) void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
}
export async function exportPgn(text: string) {
  if (native) {
    await Share.share({ title: "CINES game", text });
    return;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([text], { type: "application/x-chess-pgn" }),
  );
  a.download = "cines-game.pgn";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function lifecycle(resume: () => void, back: () => boolean) {
  if (native) {
    void App.addListener("appStateChange", ({ isActive }) => {
      if (isActive) resume();
    });
    if (Capacitor.getPlatform() === "android")
      void App.addListener("backButton", () => {
        if (!back()) void App.minimizeApp();
      });
  } else {
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) resume();
    });
    if ("serviceWorker" in navigator)
      void navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
}
