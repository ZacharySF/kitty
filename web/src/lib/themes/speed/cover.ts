import { Cover, FULL, canvas, image, piece, wide, type Canvas } from "../cover/cover.svelte";
import { smooth } from "../colour";
import { inked, keep, patch, patches, turnedOver } from "../cover/pieces";
import axleMask from "./axle-mask.webp";
import clockFrom from "./clock-from.webp";
import bigMask from "./gear-big-mask.webp";
import smallMask from "./gear-small-mask.webp";
import gearsFrom from "./gears-from.webp";
import handMask from "./hand-mask.webp";
import riderRegion from "./rider-region.webp";
import wheelFrom from "./wheel-from.webp";

/** Everything round on the cover, lifted off it: where it stands, `[left, top, side or width, height]` in the 1536 px grid. */
export const PLACES = { small: [1114.4, 116.5, 156, 156], big: [1193.2, 191.9, 226, 226], hand: [446, 390, 68, 68], axle: [1146, 713, 167, 117], wheel: [1030, 497, 532, 532] } as const;
/** The wheel leans and is seen from the side: an ellipse round its middle, half as wide as `x`, as high as `y`. */
export const WHEEL = { x: 151, y: 266, lean: -7 };
/** What turns and what holds: `ground` is the cover without what turns on it. */
export type Part = "ground" | keyof typeof PLACES;
/** `rider` and `disc` are pictures, for they may stand in several places at once. */
type Sleeve = { parts: Record<Part, Canvas>; rider: string; disc: string };

/** The dark sleeve as it is, and the light one, which is the same drawing with its lightness turned over: made when it is first wanted. */
class Sleeves {
  readonly dark: Sleeve;
  #light: Sleeve | null = null;
  constructor(private parts: Record<Part, Canvas>, private rider: Canvas, private disc: Canvas) {
    this.dark = { parts, rider: rider.toDataURL(), disc: disc.toDataURL() };
  }
  get light(): Sleeve {
    const over = (sheet: Canvas) => turnedOver(sheet).toDataURL();
    return (this.#light ??= {
      parts: Object.fromEntries(Object.entries(this.parts).map(([part, sheet]) => [part, turnedOver(sheet)])) as Record<Part, Canvas>,
      rider: over(this.rider), disc: over(this.disc),
    });
  }
}

/** The wheel seen straight on: the ellipse it lies in, turned upright and pulled out to a circle; under the axle its own pixels. */
async function straight(whole: ImageBitmap): Promise<Canvas> {
  const side = PLACES.wheel[2], made = canvas(side), { pen } = made, [left, top] = PLACES.wheel;
  pen.translate(side / 2, side / 2);
  pen.scale(side / 2 / WHEEL.x, 1);
  pen.rotate((-WHEEL.lean * Math.PI) / 180);
  pen.translate(-left - side / 2, -top - side / 2);
  pen.drawImage(whole, 0, 0, 1536, 1536);
  pen.resetTransform();
  pen.drawImage(await patches(made, wheelFrom), 0, 0);
  const round = pen.createRadialGradient(side / 2, side / 2, 0, side / 2, side / 2, side / 2);
  round.addColorStop(0.965, "#000");
  round.addColorStop(1, "#0000");
  pen.globalCompositeOperation = "destination-in";
  pen.fillStyle = round;
  pen.fillRect(0, 0, side, side);
  return made.sheet;
}

/** The rider is a pink line: as much of a pixel as is pink in it. */
function line(r: number, g: number, b: number): number[] {
  const pink = Math.max(0, Math.min(1, (r - Math.max(g, b) - 22) / 50));
  return [r * 1.08, g * 1.08, b * 1.08, 255 * pink * smooth(0.22, 0.4, pink)];
}

/** The wheel small enough for a loader: its light turned up and its line thicker, or it would not read. */
function lit(wheel: Canvas): Canvas {
  const side = 266, made = canvas(side);
  made.pen.drawImage(wheel, 0, 0, side, side);
  const cut = made.pen.getImageData(0, 0, side, side), from = cut.data.slice(), { data } = cut;
  for (let y = 1; y < side - 1; y += 1)
    for (let x = 1; x < side - 1; x += 1) {
      const at = (y * side + x) * 4;
      let most = 0;
      for (let k = 0; k < 3; k += 1) {
        let light = 0;
        for (let row = -side; row <= side; row += side) for (let i = -1; i <= 1; i += 1) light = Math.max(light, from[at + (row + i) * 4 + k]);
        most = Math.max(most, (data[at + k] = (light - 44) * 1.9));
      }
      data[at + 3] = from[at + 3] * Math.min(1, most / 90);
    }
  made.pen.putImageData(cut, 0, 0);
  return piece(made.sheet, [0, 0, side, side], 132, 132).sheet;
}

export const cover = new Cover<Sleeves>("speed", async (whole) => {
  const side = wide(), scale = side / 1536, ground = piece(whole, [0, 0, whole.width, whole.height], side, side);
  const at = (value: number) => Math.round(value * scale);
  const cut = ([x, y, w, h]: readonly number[], width = at(w), height = at(h)) => piece(whole, [x * FULL, y * FULL, w * FULL, h * FULL], width, height);
  // The small print and the horned sign: paint from above them.
  patch(ground, [at(1116), at(1366), at(1530), at(1530)], [at(1116), at(1098)], at(22));
  const [axle, small, big, hand, rider] = await Promise.all([axleMask, smallMask, bigMask, handMask, riderRegion].map(image));
  // Under the gears and the clock's hand: the ground and the clock's face from beside them.
  for (const [box, map] of [[[1080, 80, 360, 360], gearsFrom], [[432, 380, 100, 100], clockFrom]] as const)
    ground.pen.drawImage(await patches(cut(box, box[2], box[3]), map), box[0] * scale, box[1] * scale, box[2] * scale, box[3] * scale);
  const pointer = cut(PLACES.hand);
  pointer.pen.fillStyle = "rgb(0 0 0 / 45%)";
  pointer.pen.fillRect(0, 0, pointer.sheet.width, pointer.sheet.height);
  const wheel = await straight(whole);
  return new Sleeves(
    { ground: ground.sheet, wheel, small: keep(cut(PLACES.small), small), big: keep(cut(PLACES.big), big), hand: keep(pointer, hand), axle: keep(cut(PLACES.axle), axle) },
    piece(inked(cut([452, 262, 630, 1190], 890, 1680), line, rider), [0, 0, 890, 1680], 445, 840).sheet,
    lit(wheel),
  );
});
