import type { ITheme } from "@xterm/xterm";
import type { Palette } from "./themes/contract";

/**
 * A transparent terminal (the page's glass shows through) drawn in theme
 * roles. rika!'s herdr config uses the same Harness roles for its own chrome.
 */
export function terminalTheme(roles: Palette): ITheme {
  return {
    background: "#00000000",
    foreground: roles.ink,
    cursor: roles.structure,
    cursorAccent: roles.void,
    selectionBackground: roles.line,
    selectionForeground: roles.ink,
    black: roles.raised,
    red: roles.danger,
    green: roles.go,
    yellow: roles.caution,
    blue: roles.reference,
    magenta: roles.structure,
    cyan: roles.alternate,
    white: roles.mute,
    brightBlack: roles.dim,
    brightRed: roles.danger,
    brightGreen: roles.go,
    brightYellow: roles.caution,
    brightBlue: roles.reference,
    brightMagenta: roles.signal,
    brightCyan: roles.alternate,
    brightWhite: roles.ink,
  };
}

/** The upgrade stays on the page's own origin; only the scheme changes. */
export function terminalSocketUrl(
  location: { protocol: string; host: string },
  socket: string,
  token: string,
  cols: number,
  rows: number,
): string {
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  const query = new URLSearchParams({ token, cols: String(cols), rows: String(rows) });
  return `${scheme}//${location.host}${socket}?${query}`;
}
