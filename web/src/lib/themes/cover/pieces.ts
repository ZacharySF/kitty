import { canvas, image, type Canvas } from "./cover.svelte";

type Made = ReturnType<typeof canvas>;

/** Keeps of a piece what `mask` (a picture that is only its alpha) leaves of it. */
export function keep(made: Made, mask: CanvasImageSource): Canvas {
  made.pen.globalCompositeOperation = "destination-in";
  made.pen.drawImage(mask, 0, 0, made.sheet.width, made.sheet.height);
  made.pen.globalCompositeOperation = "source-over";
  return made.sheet;
}

/** Lays the piece of `picture` that begins at `from` over `box`, with an edge `soft` wide; `flip` stands it on its head. */
export function patch({ sheet, pen }: Made, box: readonly [number, number, number, number], from: readonly [number, number], soft: number, flip = false): void {
  const [left, top, right, bottom] = box, width = right - left, height = bottom - top, made = canvas(width, height);
  if (flip) made.pen.setTransform(1, 0, 0, -1, 0, height);
  made.pen.drawImage(sheet, from[0], from[1], width, height, 0, 0, width, height);
  made.pen.resetTransform();
  made.pen.globalCompositeOperation = "destination-in";
  for (const [length, x, y] of [[width, width, 0], [height, 0, height]]) {
    const edge = made.pen.createLinearGradient(0, 0, x, y);
    for (const [at, there] of [[0, 0], [soft / length, 1], [1 - soft / length, 1], [1, 0]]) edge.addColorStop(at, `rgb(0 0 0 / ${there})`);
    made.pen.fillStyle = edge;
    made.pen.fillRect(0, 0, width, height);
  }
  pen.drawImage(made.sheet, left, top);
}

/**
 * What stands under a thing that is lifted off the cover, made of the cover's own pixels: `map` says for every pixel of
 * the hole which pixel of `made` it is a copy of (red and green the low bytes of x and y, blue the high ones; found
 * once by filling the hole patch by patch from beside it, and kept as places, never as a picture). The patches alone,
 * the rest is see-through.
 */
export async function patches({ sheet, pen }: Made, map: string): Promise<Canvas> {
  const { width, height } = sheet, places = canvas(width, height);
  places.pen.drawImage(await image(map), 0, 0);
  const cut = places.pen.getImageData(0, 0, width, height), from = new Uint32Array(cut.data.buffer);
  const all = new Uint32Array(pen.getImageData(0, 0, width, height).data.buffer);
  for (let at = 0; at < from.length; at += 1) {
    const place = from[at]; // Little-endian: alpha, blue, green, red.
    if (place) from[at] = all[(((place >> 16) & 15) << 8 | ((place >> 8) & 255)) * width + (((place >> 20) & 15) << 8 | (place & 255))];
  }
  places.pen.putImageData(cut, 0, 0);
  return places.sheet;
}

/** The same picture with its lightness turned over and its hues kept: dark for light. */
export function turnedOver(sheet: Canvas): Canvas {
  const made = canvas(sheet.width, sheet.height);
  made.pen.drawImage(sheet, 0, 0);
  const cut = made.pen.getImageData(0, 0, sheet.width, sheet.height), { data } = cut;
  for (let at = 0; at < data.length; at += 4) {
    const r = data[at], g = data[at + 1], b = data[at + 2], over = 255 - Math.max(r, g, b) - Math.min(r, g, b);
    data[at] = r + over;
    data[at + 1] = g + over;
    data[at + 2] = b + over;
  }
  made.pen.putImageData(cut, 0, 0);
  return made.sheet;
}

/** Every pixel of `made` as `ink` says, red, green, blue and how much of it is there, and that only inside `region`. */
export function inked(made: Made, ink: (r: number, g: number, b: number) => number[], region: CanvasImageSource): Canvas {
  const { width, height } = made.sheet, cut = made.pen.getImageData(0, 0, width, height), { data } = cut;
  for (let at = 0; at < data.length; at += 4) data.set(ink(data[at], data[at + 1], data[at + 2]), at);
  made.pen.putImageData(cut, 0, 0);
  return keep(made, region);
}
