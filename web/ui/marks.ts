import { action, close, element, sheet } from "./dialog";

const svg = "http://www.w3.org/2000/svg";
export class Marks {
  private overlay = document.createElementNS(svg, "svg");
  private marks = new Set<string>();
  private start = -1;
  private active = false;
  private enabled = false;
  private flipped = false;
  private position = "";
  private panel = element("marking");

  constructor(root: HTMLElement) {
    this.overlay.id = "marks";
    this.overlay.setAttribute("viewBox", "0 0 800 800");
    this.overlay.setAttribute("aria-hidden", "true");
    root.append(this.overlay);
    const square = (cell: Element | null) => {
      const target = cell?.closest(".cell");
      if (!target || target.parentElement !== root) return -1;
      const index = Array.prototype.indexOf.call(root.children, target);
      return this.flipped ? 63 - index : index;
    };
    let pressed = -1;
    root.addEventListener("contextmenu", (event) => {
      if (this.enabled) event.preventDefault();
    });
    root.addEventListener(
      "pointerdown",
      (event) => {
        pressed = -1;
        if (
          !this.enabled ||
          !event.isPrimary ||
          (event.button !== 2 && !this.active)
        )
          return;
        pressed = square(event.target as Element);
        event.stopPropagation();
      },
      true,
    );
    root.addEventListener(
      "pointerup",
      (event) => {
        if (pressed < 0 || !this.enabled) return;
        const end = square(
          document.elementFromPoint(event.clientX, event.clientY),
        );
        if (end >= 0 && (event.button === 2 || pressed !== end)) {
          this.toggle(pressed, end);
          event.stopPropagation();
        }
        pressed = -1;
      },
      true,
    );
    root.addEventListener(
      "click",
      (event) => {
        if (!this.active) return;
        event.stopPropagation();
        const at = square(event.target as Element);
        if (at === -1) return;
        if (this.start === -1) {
          this.start = at;
          this.draw();
        } else this.toggle(this.start, at);
      },
      true,
    );
    document.addEventListener(
      "keydown",
      (event) => {
        if (
          !sheet.open &&
          event.key === "Escape" &&
          (this.active || this.marks.size)
        ) {
          this.clear();
          event.preventDefault();
        }
      },
      true,
    );
    action(
      "Clear",
      () => {
        this.marks.clear();
        this.start = -1;
        this.draw();
      },
      "",
      this.panel,
    );
    action(
      "Done",
      () => {
        this.active = false;
        this.start = -1;
        this.draw();
      },
      "primary",
      this.panel,
    );
  }
  begin() {
    if (!this.enabled) return;
    close();
    this.active = true;
    this.draw();
    this.panel.scrollIntoView({ block: "nearest" });
  }
  private clear() {
    this.active = false;
    this.start = -1;
    this.marks.clear();
    this.draw();
  }
  update(enabled: boolean, flipped: boolean, position: string) {
    if (this.position !== position || this.enabled !== enabled) this.clear();
    this.position = position;
    this.enabled = enabled;
    if (this.flipped !== flipped) {
      this.flipped = flipped;
      this.draw();
    }
  }
  private toggle(from: number, to: number) {
    const key = from + "-" + to;
    if (!this.marks.delete(key) && this.marks.size < 64) this.marks.add(key);
    this.start = -1;
    this.draw();
  }
  private draw() {
    this.panel.hidden = !this.active;
    this.overlay.replaceChildren();
    const point = (n: number) => {
      const i = this.flipped ? 63 - n : n;
      return [(i % 8) * 100 + 50, Math.floor(i / 8) * 100 + 50];
    };
    const marks = Array.from(this.marks);
    if (this.start !== -1) marks.push(this.start + "-" + this.start);
    for (const key of marks) {
      const [from, to] = key.split("-").map(Number);
      const [x, y] = point(from);
      if (from === to) {
        const circle = document.createElementNS(svg, "circle");
        circle.setAttribute("cx", String(x));
        circle.setAttribute("cy", String(y));
        circle.setAttribute("r", "42");
        circle.setAttribute("stroke-width", "9");
        if (from === this.start)
          circle.setAttribute("stroke-dasharray", "14 7");
        this.overlay.append(circle);
      } else {
        const [a, b] = point(to);
        const angle = (Math.atan2(b - y, a - x) * 180) / Math.PI;
        const length = Math.hypot(b - y, a - x);
        const path = document.createElementNS(svg, "path");
        path.setAttribute(
          "transform",
          "translate(" + x + " " + y + ") rotate(" + angle + ")",
        );
        path.setAttribute(
          "d",
          "M0 -8 H" +
            (length - 37) +
            " V-24 L" +
            length +
            " 0 l-37 24 v-16 H0 Z",
        );
        path.setAttribute("fill", "currentColor");
        this.overlay.append(path);
      }
    }
  }
}
