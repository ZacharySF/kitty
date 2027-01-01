import { apiFetch } from "../api";
import type { Page } from "./types";

/** A typeface as the page on screen uses it. */
export type Face = {
  /** For `font-family`. */
  family: string;
  /** How far its letters stand below the middle of a row, in type sizes. */
  base: number;
  /** Another typeface in its place, because Typst keeps this one to itself: its words have other widths. */
  other: boolean;
};
export type Faces = { on: Record<string, Face>; hand: [Face, Face, Face] };

const files = new Map<string, Promise<Face>>();
const SERIF = `"Libertinus Serif", "Linux Libertine O", serif`;

/** Where the base line of a typeface stands, read from a row of the page. */
function measured(family: string): number {
  const box = document.createElement("div");
  box.style.cssText = `position:absolute;visibility:hidden;font:100px/100px ${family}`;
  const mark = box.appendChild(document.createElement("i"));
  mark.style.cssText = "display:inline-block;width:1px;height:0";
  box.append("x");
  document.body.append(box);
  const base = (mark.getBoundingClientRect().bottom - box.getBoundingClientRect().top - 50) / 100;
  box.remove();
  return base;
}
function face(file: string): Promise<Face> {
  let found = files.get(file);
  if (!found) {
    found = (async () => {
      const response = await apiFetch(`/resume/paper/${file}`);
      if (!response.ok) throw new Error(`${file} could not be loaded`);
      document.fonts.add(await new FontFace(file, await response.arrayBuffer()).load());
      const family = `"${file}"`;
      return { family, base: measured(family), other: false };
    })();
    found.catch(() => files.delete(file)); // the next drawing asks again
    files.set(file, found);
  }
  return found;
}
/** The typefaces of a drawing, ready to be shown. */
export async function faces(page: Page): Promise<Faces> {
  const spare = { family: SERIF, base: measured(SERIF), other: true };
  const named = Object.entries(page.faces);
  const [on, hand] = await Promise.all([
    Promise.all(named.map(([, file]) => (file ? face(file) : spare))),
    Promise.all(page.hand.map(face)),
  ]);
  return { on: Object.fromEntries(named.map(([name], i) => [name, on[i]])), hand: hand as Faces["hand"] };
}

/** Space a look puts between the letters of the name and of the section titles, in type sizes (assets/resume.typ). */
const NAME: Record<string, number> = { modern: -0.01, executive: -0.01, signature: -0.015 };
const SECTION: Record<string, number> = { classic: 0.05, academic: 0.03, compact: 0.03 };
/** How a kind of text is set beyond its typeface and size. */
export function setting(look: string, kind: string | undefined): string {
  const track = (kind === "name" && NAME[look]) || (kind === "section" && SECTION[look]) || 0;
  const caps = kind === "section" && (look === "classic" || look === "academic");
  const digits = look === "house" || kind === "dates" ? "tabular-nums" : "proportional-nums";
  return `font-variant-numeric:${digits};${track ? `letter-spacing:${track}em;` : ""}${caps ? "font-variant-caps:small-caps;" : ""}`;
}
