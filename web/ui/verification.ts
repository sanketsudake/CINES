import { action, close, dialog, onDismiss, options } from "./dialog";

interface Widget {
  render(
    node: HTMLElement,
    config: {
      sitekey: string;
      action: string;
      cData: string;
      size: "flexible" | "compact";
      callback: (token: string) => void;
      "error-callback": () => void;
      "expired-callback": () => void;
    },
  ): string;
  remove(widget: string): void;
}

function load(): Promise<Widget> {
  const api = () => (window as Window & { turnstile?: Widget }).turnstile;
  const existing = api();
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = () => {
      const widget = api();
      if (widget) resolve(widget);
      else reject();
    };
    script.onerror = () => {
      script.remove();
      reject();
    };
    document.head.append(script);
  });
}

// Only requested by the hosted browser after a burst of room creations.
// Loading the board, local play, joining and resuming never fetch this script.
export function verify(sitekey: string, requestId: string) {
  dialog(
    "Verify to create a room",
    "Several rooms were opened recently. Complete this check to invite a friend.",
  );
  const node = document.createElement("div");
  const status = document.createElement("p");
  status.role = "status";
  status.textContent = "Loading verification…";
  options.append(node, status);
  action("Cancel", close);
  return new Promise<string | undefined>((resolve) => {
    let active = true;
    let dispose = () => {};
    const failed = () => {
      if (active)
        status.textContent =
          "Verification unavailable. Cancel and try again in a minute.";
    };
    const timeout = window.setTimeout(failed, 12000);
    onDismiss(() => {
      active = false;
      clearTimeout(timeout);
      dispose();
      resolve(undefined);
    });
    void load()
      .then((widget) => {
        if (!active) return;
        clearTimeout(timeout);
        status.textContent = "";
        const key = widget.render(node, {
          sitekey,
          action: "create_room",
          cData: requestId,
          size: node.clientWidth < 300 ? "compact" : "flexible",
          callback: (proof) => {
            if (!active) return;
            resolve(proof);
            close();
          },
          "error-callback": failed,
          "expired-callback": failed,
        });
        dispose = () => widget.remove(key);
      })
      .catch(failed);
  });
}
