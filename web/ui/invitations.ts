import { hex } from "../shared/protocol";

export const site =
  location.origin === "http://127.0.0.1:8787"
    ? location.origin
    : "https://playcines.ssudake.com";
const host = new URL(site);
const prefix = "CINES1|" + host.hostname + "|" + (host.port || 443) + "|";
const join = site + "/#join=";

export function invitation(room: string, invite: string) {
  return {
    link: join + room + "." + invite,
    code: prefix + room + "|" + invite + "||",
  };
}

export function parseInvite(value: string) {
  const text = value.trim();
  const [room, invite] = text.startsWith(join)
    ? text.slice(join.length).split(".")
    : text.slice(prefix.length).split("|");
  if (!hex(room) || !hex(invite, 64)) return;
  const { link, code } = invitation(room, invite);
  if (text === link || text === code) return { room, invite };
}

// Remove the fragment before loading the board. A preview must never claim a seat.
export function takeInvitation() {
  if (!location.hash.startsWith("#join")) return;
  const value = location.href;
  history.replaceState(history.state, "", location.pathname + location.search);
  return parseInvite(value) ?? null;
}
