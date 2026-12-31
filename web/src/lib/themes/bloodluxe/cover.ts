import { Cover, FULL, canvas, disc, image, piece, wide, type Canvas } from "../cover/cover.svelte";
import knightMask from "./knight-mask.webp";
import skyMask from "./sky-mask.webp";

/**
 * The cover as wide as the window, the orb with the eye, and the kneeling knight among her swords. `flow` is what the
 * marbled sky is fetched from while it flows (sky.ts): the cover once more, small, and where the sky is.
 */
type Pieces = { picture: Canvas; eye: string; knight: string; flow: { cover: Canvas; sky: HTMLImageElement } };

/** The artist's tag and the advisory label stand in the grass: grass from right below each lies over them, turned over. */
function clear({ sheet, pen }: ReturnType<typeof canvas>) {
  const scale = sheet.width / 1536;
  for (const [left, top, right, bottom] of [[180, 1096, 445, 1218], [1114, 1108, 1310, 1236]].map((box) => box.map((value) => Math.round(value * scale)))) {
    const wide = right - left, high = bottom - top, edge = 14 * scale, patch = canvas(wide, high);
    patch.pen.setTransform(1, 0, 0, -1, 0, high);
    patch.pen.drawImage(sheet, left, bottom, wide, high, 0, 0, wide, high);
    patch.pen.resetTransform();
    patch.pen.globalCompositeOperation = "destination-in";
    for (const [length, across] of [[wide, true], [high, false]] as const) {
      const soft = patch.pen.createLinearGradient(0, 0, across ? length : 0, across ? 0 : length);
      for (const [at, there] of [[0, 0], [edge / length, 1], [1 - edge / length, 1], [1, 0]]) soft.addColorStop(at, `rgb(0 0 0 / ${there})`);
      patch.pen.fillStyle = soft;
      patch.pen.fillRect(0, 0, wide, high);
    }
    pen.drawImage(patch.sheet, left, top);
  }
}

export const cover = new Cover<Pieces>("bloodluxe", async (whole) => {
  const all = [0, 0, whole.width, whole.height] as const, side = wide(), picture = piece(whole, all, side, side);
  clear(picture);
  const [sky, soft] = await Promise.all([image(skyMask), image(knightMask)]);
  const knight = piece(whole, [468 * FULL, 985 * FULL, 604 * FULL, 417 * FULL], 600, 414);
  knight.pen.globalCompositeOperation = "destination-in";
  knight.pen.drawImage(soft, 0, 0);
  return { picture: picture.sheet, eye: disc(whole, 1495, 785, 248, 132).toDataURL(), knight: knight.sheet.toDataURL(), flow: { cover: piece(whole, all, 1024, 1024).sheet, sky } };
});
