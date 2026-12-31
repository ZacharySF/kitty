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

type Opened = { image: HTMLImageElement; url: string; width: number; height: number; name: string };
/** A file as a picture: where to show it from (the caller lets go of the address) and its size. */
async function openPicture(file: File): Promise<Opened> {
  const image = new Image();
  const url = (image.src = URL.createObjectURL(file));
  try { await image.decode(); }
  catch { URL.revokeObjectURL(url); throw new Error(`${file.name} is not a picture.`); }
  // A drawing (SVG) may have no size of its own.
  return { image, url, width: image.naturalWidth || 300, height: image.naturalHeight || 300, name: file.name };
}
/** The picture drawn again with its longest side at most `side`; nothing but its pixels goes along. */
async function shrunk({ image, width, height, name }: Opened, side: number, type: "image/png" | "image/jpeg"): Promise<{ blob: Blob; width: number; height: number }> {
  const scale = Math.min(1, side / Math.max(width, height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) });
  const context = canvas.getContext("2d")!;
  // JPEG has no see-through: what is, would turn black.
  if (type === "image/jpeg") { context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height); }
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.92));
  if (!blob) throw new Error(`${name} could not be stored.`);
  return { blob, width: canvas.width, height: canvas.height };
}

/** The pictures among what is pasted. Text that brings a picture of itself along, as a copied table does, is text. */
export function pastedPictures(data: DataTransfer): File[] {
  const files = [...data.files], text = data.getData("text/plain");
  // A file copied in a file manager comes with its path.
  return !text || files.some(({ name }) => text.includes(name) || text.includes(encodeURIComponent(name))) ? files : [];
}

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
