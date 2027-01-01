import { Cover, FULL, disc, image, piece, wide, type Canvas } from "../cover/cover.svelte";
import { keep, patches } from "../cover/pieces";
import { chalkOf, type Chalk } from "./chalk";
import heartMask from "./heart-mask.webp";
import jawMask from "./jaw-mask.webp";
import labelFrom from "./label-from.webp";
import skullMask from "./skull-mask.webp";

/** The cover as wide as the window, its heart, the skull with its jaw apart, the star eye, and the wall's marker drawings. */
type Pieces = { picture: Canvas; heart: string; skull: string; jaw: string; star: string; chalk: Chalk[] };
/** The heart in the 1536 px grid, `[left, top, width, height]`, and its middle. */
export const HEART = { box: [610, 440, 590, 540], middle: [900, 695] } as const;

export const cover = new Cover<Pieces>("pretti", async (whole) => {
  const side = wide(), scale = side / 1536, picture = piece(whole, [0, 0, whole.width, whole.height], side, side);
  const cut = ([x, y, w, h]: readonly number[], width: number, height: number) => piece(whole, [x * FULL, y * FULL, w * FULL, h * FULL], width, height);
  // The advisory label is marker on the wall: wall from beside it lies over it.
  const label = [12, 1200, 548, 336] as const;
  picture.pen.drawImage(await patches(cut(label, label[2], label[3]), labelFrom), label[0] * scale, label[1] * scale, label[2] * scale, label[3] * scale);
  const [heart, skull, jaw] = await Promise.all([heartMask, skullMask, jawMask].map(image)), corner = [940, 880, 596, 656] as const;
  return {
    picture: picture.sheet,
    heart: keep(cut(HEART.box, Math.round(HEART.box[2] * scale), Math.round(HEART.box[3] * scale)), heart).toDataURL(),
    skull: keep(cut(corner, 600, 660), skull).toDataURL(), jaw: keep(cut(corner, 600, 660), jaw).toDataURL(),
    star: disc(whole, 388 * FULL, 728 * FULL, 108 * FULL, 132).toDataURL(),
    chalk: chalkOf((box, width, height) => cut(box, width, height)),
  };
});
