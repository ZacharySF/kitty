import { openPicture, shrunk } from "../home/picture";
import { base64 } from "../notes/importFile";

/** A picture that goes along with the next message, as she gets it (kitty.core.rika.pictures), and where to show it from. */
export type Picture = { url: string; data: string; width: number; height: number; /** He drew it in her field (drawing.ts). */ drawn?: true };

/** Pictures in one message. */
export const MOST = 8;
/** The longest side: a larger picture would only be scaled down by the model. */
const SIDE = 1568;
/** Above this a screenshot goes as JPEG: it reads the same and is kept for as long as the conversation. */
const HEAVY = 600_000;
/** What works, said to a file that is neither. */
export const WORKS = "Rika takes pictures and text files.";
/** The longest text a message holds (kitty.core.rika.loop). */
const TEXT_MAX = 100_000;

async function text(file: File): Promise<string | null> {
  if (file.type.startsWith("image/") || file.size > TEXT_MAX * 4) return null;
  try {
    const words = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    return words.includes("\0") ? null : words;
  } catch { return null; }
}

/** What a file is to her: the words of a text file, or a picture. Anything else throws what works, in one line. */
export async function readFor(file: File): Promise<string | Picture> {
  const words = await text(file);
  if (words !== null) return words;
  const opened = await openPicture(file).catch(() => { throw new Error(WORKS); });
  try {
    let small = await shrunk(opened, SIDE, "image/png");
    if (small.blob.size > HEAVY) {
      const light = await shrunk(opened, SIDE, "image/jpeg");
      if (light.blob.size < small.blob.size) small = light;
    }
    return { url: URL.createObjectURL(small.blob), data: await base64(small.blob), width: small.width, height: small.height };
  } finally { URL.revokeObjectURL(opened.url); }
}
