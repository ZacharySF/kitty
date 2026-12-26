import { apiFetch } from "../api";

const faces = new Map<string, Promise<unknown>>();
/** Loads the typeface a page is set in, so that what is typed on it sits where it will print. */
export function loadFace(font: string): void {
  if (faces.has(font)) return;
  faces.set(font, (async () => {
    const response = await apiFetch(`/resume/paper/${font}`);
    if (response.ok) document.fonts.add(await new FontFace(font, await response.arrayBuffer()).load());
  })().catch(() => faces.delete(font))); // typed in a stand-in until the next page asks again
}
