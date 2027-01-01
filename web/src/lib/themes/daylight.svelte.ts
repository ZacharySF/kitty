import { speedAt, wear } from "./catalog";
import { homeOf, placeOf } from "./place";
import { daylightAt } from "./sun";

/** SPEED is the light sleeve by day and the dark one by night: how much of the light one there is now, over the place the sky is seen from. */
class Daylight {
  light = $state(0);
  /** The sleeve that is more there. */
  sleeve = $derived<"light" | "dark">(this.light > 0.5 ? "light" : "dark");
  #timer = 0;

  /** Keeps SPEED's colours with the hour over `place` and calls `changed` when they are others; null ends it. Whether they are others already. */
  follow(place: string | null, changed: () => void): boolean {
    clearInterval(this.#timer);
    if (place === null) return false;
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone, from = placeOf(place, zone) ?? homeOf(zone);
    const look = () => {
      const light = daylightAt(Date.now(), from);
      if (light === this.light) return false;
      this.light = light;
      wear(speedAt(light));
      return true;
    };
    // The ten minutes go by in steps too small to see.
    this.#timer = window.setInterval(() => { if (look()) changed(); }, 5000);
    return look();
  }
}

export const daylight = new Daylight();
