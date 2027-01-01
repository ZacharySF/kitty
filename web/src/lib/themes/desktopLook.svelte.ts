import { api } from "../api";
import { onLive } from "../live";
import { dressed, wear, type DesktopLook } from "./catalog";

/**
 * How the computer's desktop looks now (server/src/looks/desktop.rs), for the theme Your desktop: null where the desktop
 * says nothing, and then the theme is not offered.
 */
class Desktop {
  look = $state.raw<DesktopLook | null>(null);
  #begun: Promise<void> | null = null;

  /** Learns the look and follows it from then on, `changed` after each change. Settles with the first answer. */
  follow(changed: () => void): Promise<void> {
    const take = (look: DesktopLook | null) => {
      this.look = look;
      if (look) wear(dressed(look));
      changed();
    };
    const ask = () => api<{ look: DesktopLook | null }>("/looks/desktop").then(({ look }) => take(look), () => { /* It stays as it was. */ });
    if (this.#begun) return this.#begun;
    onLive("desktop-look", (message) => take(message.look as DesktopLook));
    // What changed while the window was not connected.
    onLive("hello", () => void ask());
    return (this.#begun = ask());
  }
}

export const desktop = new Desktop();
