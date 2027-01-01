import { api, apiFetch } from "../api";
import { buildStore } from "../build.svelte";
import type { ThemeTokens } from "./contract";
import { homeOf, placeOf } from "./place";

/**
 * What is on the sleeves in the crate (Crate.svelte): the albums' own covers, small ones, which this computer fetches once and
 * keeps (server/src/looks/covers.rs); Saturn; the sky outside at this minute; the wallpaper. Null where there is no picture.
 */
export const SIDE = 300;
const kept = new Map<string, Promise<HTMLElement | null>>();

async function cover(theme: string): Promise<HTMLElement> {
  const get = () => apiFetch(`/looks/sleeve?theme=${theme}`);
  let answer = await get();
  if (answer.status === 404) {
    await api("/looks/sleeve", { theme });
    answer = await get();
  }
  if (!answer.ok) throw new Error("no cover");
  const picture = new Image(), url = URL.createObjectURL(await answer.blob());
  picture.src = url;
  picture.alt = "";
  picture.draggable = false;
  await picture.decode().finally(() => URL.revokeObjectURL(url));
  return picture;
}
async function wallpaper(): Promise<HTMLElement> {
  const answer = await apiFetch("/looks/wallpaper");
  if (!answer.ok) throw new Error("no wallpaper");
  const whole = await createImageBitmap(await answer.blob()), from = Math.min(whole.width, whole.height), side = SIDE * Math.min(2, devicePixelRatio || 1);
  const sheet = Object.assign(document.createElement("canvas"), { width: side, height: side }), pen = sheet.getContext("2d")!;
  pen.imageSmoothingQuality = "high";
  pen.drawImage(whole, (whole.width - from) / 2, (whole.height - from) / 2, from, from, 0, 0, side, side);
  whole.close();
  return sheet;
}
async function sky(): Promise<HTMLElement> {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone, { paint } = await import("./sky/sleeve");
  return paint(SIDE, placeOf(buildStore.build.ui.themes.place, zone) ?? homeOf(zone));
}

export function pictureOf({ id, through }: ThemeTokens): Promise<HTMLElement | null> {
  const made = kept.get(id);
  if (made) return made;
  const make = typeof through === "object" ? () => cover(id) : { sky, desktop: wallpaper, "cram-sky": async () => (await import("./cram-sky/sleeve")).paint(SIDE) }[id as string];
  if (!make) return Promise.resolve(null);
  const picture = make().catch(() => { kept.delete(id); return null; });
  // The sky moves on and the wallpaper changes; the others stay as they are.
  if (id !== "sky" && id !== "desktop") kept.set(id, picture);
  return picture;
}
