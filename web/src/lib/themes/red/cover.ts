import { Cover, FULL, image, piece, type Canvas } from "../cover/cover.svelte";
import { smooth } from "../colour";
import { inked } from "../cover/pieces";
import crossRegion from "./cross-region.webp";
import dropMask from "./drop-mask.webp";
import faceRegion from "./face-region.webp";

/** The cross with its ring, the ring alone, the face from the black block, and the end of one of the script's drips. */
type Pieces = { cross: string; link: string; face: string; drop: string };
const WHITE = [244, 244, 244], INK = [224, 11, 12];
/** In the kept file's pixels: where the cross hangs, and how much of it from the top is the ring. */
export const CROSS = { x: 1466, y: 2384, width: 190, height: 290, link: { width: 160, height: 102 }, top: 86, foot: 286, pin: 79 };

const bright = (r: number, g: number, b: number) => [...WHITE, 255 * smooth(60, 200, (r + g + b) / 3)];
/** The face is white paper and the two drips on its forehead; the page's black is the cover's. */
const face = (r: number, g: number, b: number) => {
  const paper = smooth(70, 190, Math.min(r, g, b)), ink = Math.max(0, Math.min(1, (r - Math.max(g, b) - 40) / 70));
  return ink > paper ? [...INK, 255 * ink] : [...WHITE, 255 * paper];
};

export const cover = new Cover<Pieces>("red", async (whole) => {
  const [cross, head, drop] = await Promise.all([crossRegion, faceRegion, dropMask].map(image));
  const { x, y, width, height, link } = CROSS;
  const hanging = inked(piece(whole, [x, y, width, height], width, height), bright, cross);
  const ring = piece(hanging, [0, 0, link.width, link.height], link.width, link.height).sheet;
  const end = piece(whole, [946 * FULL, 488 * FULL, 30 * FULL, 47 * FULL], 60, 94);
  return {
    cross: hanging.toDataURL(), link: ring.toDataURL(),
    face: inked(piece(whole, [996, 648, 1105, 1200], 608, 660), face, head).toDataURL(),
    drop: inked(end, () => [...INK, 255], drop).toDataURL(),
  };
});
