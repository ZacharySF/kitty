import { api, type TaskRecord } from "../api";
import { awaitImport, base64 } from "../notes/importFile";

/** The longest side a picture is stored with: what the board can use, and small enough for a phone's photo to be taken. */
const SIDE = 1600;
export type Reading = { url: string; width: number; height: number; keep: () => Promise<string> };

/** The server stores one picture at a time and refuses a second meanwhile. */
let last: Promise<unknown> = Promise.resolve();
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const next = last.then(run, run);
  last = next;
  return next;
}

type Opened = { image: HTMLImageElement; url: string; width: number; height: number; name: string };
/** A file as a picture: where to show it from (the caller lets go of the address) and its size. */
export async function openPicture(file: File): Promise<Opened> {
  const image = new Image();
  const url = (image.src = URL.createObjectURL(file));
  try { await image.decode(); }
  catch { URL.revokeObjectURL(url); throw new Error(`${file.name} is not a picture.`); }
  // A drawing (SVG) may have no size of its own.
  return { image, url, width: image.naturalWidth || 300, height: image.naturalHeight || 300, name: file.name };
}
/** The picture drawn again with its longest side at most `side`; nothing but its pixels goes along. */
export async function shrunk({ image, width, height, name }: Opened, side: number, type: "image/png" | "image/jpeg"): Promise<{ blob: Blob; width: number; height: number }> {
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

/** Reads a file as a picture: where to show it from, its size, and how to store it with the pictures of Notes, which gives its number. */
export async function readPicture(file: File): Promise<Reading> {
  const opened = await openPicture(file);
  async function keep() {
    const { blob } = await shrunk(opened, SIDE, file.type === "image/jpeg" ? file.type : "image/png");
    const { attachments } = await awaitImport<{ attachments: { id: string }[] }>(await api<{ task: TaskRecord }>("/notes/attachments", { data: await base64(blob), name: "Picture on home" }));
    return attachments[0].id;
  }
  return { url: opened.url, width: opened.width, height: opened.height, keep: () => inTurn(keep) };
}

/** The pictures among what is pasted. Text that brings a picture of itself along, as a copied table does, is text. */
export function pastedPictures(data: DataTransfer): File[] {
  const files = [...data.files], text = data.getData("text/plain");
  // A file copied in a file manager comes with its path.
  return !text || files.some(({ name }) => text.includes(name) || text.includes(encodeURIComponent(name))) ? files : [];
}
