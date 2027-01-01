import { Cover, FULL, canvas, image, piece, wide, type Canvas } from "../cover/cover.svelte";
import { keep, patch } from "../cover/pieces";
import flamesMask from "./flames-mask.webp";
import girlMask from "./girl-mask.webp";
import heldMask from "./held-mask.webp";

/**
 * The cover as wide as the window in three layers: the painted sky, whole behind everything that stands in front of it,
 * the sun's flames, and all that holds still. The girl from her crown to her belt, and the loader's disc, half sun half
 * moon.
 */
type Pieces = { sky: Canvas; flames: Canvas; held: Canvas; girl: string; disc: string };

/** Where the flames stand in the 1536 px grid: `[left, top, side]`. */
export const FLAMES = [198, 219, 380] as const;
const SUN = { x: 388, y: 409, radius: 114 }, MOON = { x: 1143.7, y: 377.3, radius: 112.6 };
/** The rows of the upper screen, where the sky is. */
const SCREEN = 830;

/** The sky with what stands before it taken out, and its own ultramarine there, so nothing shows a hole when it drifts. */
function behind(open: Canvas): Canvas {
  const { width, height } = open, { sheet, pen } = canvas(width, height);
  pen.drawImage(open, 0, 0);
  const small = canvas(Math.round(width / 4), Math.round(height / 4));
  small.pen.drawImage(open, 0, 0, small.sheet.width, small.sheet.height);
  const cut = small.pen.getImageData(0, 0, small.sheet.width, small.sheet.height), { data } = cut;
  for (let at = 0; at < data.length; at += 4) if (data[at] > 84 || data[at + 1] > 94 || data[at + 2] - data[at] < 56 || data[at + 3] < 250) data[at + 3] = 0;
  small.pen.putImageData(cut, 0, 0);
  // Ever smaller pictures of the blue, each pulled up under the last: what is missing is the mean of what is near.
  pen.globalCompositeOperation = "destination-over";
  for (let from = small.sheet; from.width > 2 && from.height > 2; ) {
    pen.drawImage(from, 0, 0, width, height);
    const next = canvas(from.width >> 1, from.height >> 1);
    next.pen.drawImage(from, 0, 0, next.sheet.width, next.sheet.height);
    from = next.sheet;
  }
  return sheet;
}

/** The disc of the sun on the left, the moon's turned over on the right, so that they close one circle. */
function halves(whole: ImageBitmap): string {
  const side = 132, half = side / 2, { sheet, pen } = canvas(side);
  for (const [{ x, y, radius }, way] of [[SUN, 1], [MOON, -1]] as const) {
    pen.setTransform((way * half) / radius, 0, 0, half / radius, half, half);
    pen.save();
    pen.beginPath();
    pen.arc(0, 0, radius, Math.PI / 2, 1.5 * Math.PI);
    pen.clip();
    pen.drawImage(whole, (x - radius) * FULL, (y - radius) * FULL, 2 * radius * FULL, 2 * radius * FULL, -radius, -radius, 2 * radius, 2 * radius);
    pen.restore();
  }
  return sheet.toDataURL();
}

export const cover = new Cover<Pieces>("halfblood", async (whole) => {
  const side = wide(), scale = side / 1536, at = (value: number) => Math.round(value * scale);
  const all = piece(whole, [0, 0, whole.width, whole.height], side, side);
  // The artist's tag and the advisory label: grass from under them.
  for (const [left, right, from] of [[162, 448, 64], [1126, 1358, -70]])
    for (const [top, more] of [[1200, 9], [1150, -7], [1100, 0]]) patch(all, [at(left), at(top), at(right), at(top + 66)], [at(left + from + more), at(1273)], at(11));
  const [held, flames, girl] = await Promise.all([heldMask, flamesMask, girlMask].map(image)), high = at(SCREEN);
  const screen = () => piece(whole, [0, 0, 3000, SCREEN * FULL], side, high);
  const open = screen();
  open.pen.globalCompositeOperation = "destination-out";
  open.pen.drawImage(held, 0, 0, side, high);
  open.pen.beginPath();
  open.pen.arc(at(SUN.x), at(SUN.y), at(186), 0, 2 * Math.PI);
  open.pen.fill();
  all.pen.clearRect(0, 0, side, high);
  all.pen.drawImage(keep(screen(), held), 0, 0);
  const [x, y, size] = FLAMES;
  return {
    sky: behind(open.sheet), held: all.sheet, disc: halves(whole),
    flames: keep(piece(whole, [x * FULL, y * FULL, size * FULL, size * FULL], at(size), at(size)), flames),
    girl: keep(piece(whole, [430 * FULL, 296 * FULL, 676 * FULL, 966 * FULL], 504, 720), girl).toDataURL(),
  };
});
