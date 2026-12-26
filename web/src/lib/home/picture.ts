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

/** Reads a file as a picture: where to show it from, its size, and how to store it with the pictures of Notes, which gives its number. */
export async function readPicture(file: File): Promise<Reading> {
  const image = new Image();
  const url = (image.src = URL.createObjectURL(file));
  try { await image.decode(); }
  catch { URL.revokeObjectURL(url); throw new Error(`${file.name} is not a picture.`); }
  // A drawing (SVG) may have no size of its own.
  const width = image.naturalWidth || 300, height = image.naturalHeight || 300;
  async function keep() {
    const scale = Math.min(1, SIDE / Math.max(width, height));
    const canvas = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) });
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const drawn = await new Promise<Blob | null>((done) => canvas.toBlob(done, file.type === "image/jpeg" ? file.type : "image/png", 0.92));
    if (!drawn) throw new Error(`${file.name} could not be stored.`);
    const { attachments } = await awaitImport<{ attachments: { id: string }[] }>(await api<{ task: TaskRecord }>("/notes/attachments", { data: await base64(drawn), name: "Picture on home" }));
    return attachments[0].id;
  }
  return { url, width, height, keep: () => inTurn(keep) };
}

/** The pictures among what is pasted. Text that brings a picture of itself along, as a copied table does, is text. */
export function pastedPictures(data: DataTransfer): File[] {
  const files = [...data.files], text = data.getData("text/plain");
  // A file copied in a file manager comes with its path.
  return !text || files.some(({ name }) => text.includes(name) || text.includes(encodeURIComponent(name))) ? files : [];
}
