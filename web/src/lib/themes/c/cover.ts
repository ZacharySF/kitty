import { Cover, FULL, disc, piece, wide, type Canvas } from "../cover/cover.svelte";
import { feather, lch, smooth } from "../cover/colour";

/** The cover as wide as the window, the mansion's clock, and one of the paper dolls at its foot: only her lines, in bone and red. */
type Pieces = { picture: Canvas; clock: string; doll: string };
const BONE = [241, 237, 237], RED = [187, 85, 81];

function doll(cover: ImageBitmap): string {
  const [x, y, w, h] = [1240, 1172, 128, 346].map((value) => Math.round(value * FULL)) as [number, number, number, number];
  const high = 420, broad = Math.round((w * high) / h), { sheet, pen } = piece(cover, [x, y, w, h], broad, high);
  const cut = pen.getImageData(0, 0, broad, high), { data } = cut;
  for (let at = 0; at < data.length; at += 4) {
    const [light, chroma, hue] = lch(data[at], data[at + 1], data[at + 2]);
    const red = chroma > 0.06 && (hue < 50 || hue > 345), line = red ? smooth(0.3, 0.46, light) : smooth(0.42, 0.72, light);
    data.set(red ? RED : BONE, at);
    data[at + 3] = 255 * Math.min(1, line * 1.7) * feather((at / 4) % broad, Math.floor(at / 4 / broad), broad, high, 10);
  }
  pen.putImageData(cut, 0, 0);
  return sheet.toDataURL();
}

export const cover = new Cover<Pieces>("c", async (whole) => {
  const side = wide();
  return {
    picture: piece(whole, [0, 0, whole.width, whole.height], side, side).sheet,
    clock: disc(whole, Math.round(793 * FULL), Math.round(905 * FULL), 88, 132).toDataURL(),
    doll: doll(whole),
  };
});
