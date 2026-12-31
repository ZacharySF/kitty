/**
 * Where the stars stand over a place at a minute, kept free of the DOM. The catalogue (catalogue.json) is the Yale
 * Bright Star Catalogue down to magnitude 6.5, what an eye finds on a dark night: 8,404 rows of right ascension and
 * declination in degrees, magnitude and temperature in kelvin.
 */
export type Row = readonly [ra: number, dec: number, magnitude: number, kelvin: number];
/** A star ready to be placed: its right ascension in radians, its declination's sine and cosine, and how it is drawn. */
export type Star = { ra: number; sin: number; cos: number; size: number; bright: number; shine: number; colour: string };
/** Looking north, `UP` degrees high, through a stereographic lens `WIDE` degrees across the window. */
export type Lens = { width: number; height: number; scale: number };

const RAD = Math.PI / 180;
const UP = 38, WIDE = 118;
const SIN_UP = Math.sin(UP * RAD), COS_UP = Math.cos(UP * RAD);

/** A star's colour from its temperature (Tanner Helland's fit to the black body curve), told apart more strongly than
 *  the eye does at night: each channel 1.6 times as far from the star's own grey. */
function tint(kelvin: number): string {
  const t = kelvin / 100;
  const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const seen = [r, g, b].map((value) => Math.max(0, Math.min(255, value))), grey = Math.max(...seen);
  return `rgb(${seen.map((value) => Math.max(0, grey - (grey - value) * 1.6) | 0)})`;
}

/** By magnitude: Sirius 4.3 px, Polaris 2.5, the faintest 0.6; from magnitude 3.5 up at full strength, and what is
 *  brighter than 3.2 has a light of its own round it (`shine`). */
export const readStar = ([ra, dec, magnitude, kelvin]: Row): Star => ({
  ra: ra * RAD, sin: Math.sin(dec * RAD), cos: Math.cos(dec * RAD),
  size: Math.max(0.6, 3.6 - 0.55 * magnitude),
  bright: Math.min(1, Math.max(0.3, (7.2 - magnitude) / 3.7)),
  shine: magnitude < 3.2 ? Math.min(1, (3.2 - magnitude) / 2.2) : 0,
  colour: tint(kelvin),
});

/** Greenwich mean sidereal time at `ms` since 1970, in radians: how far the sky has turned. */
export const sidereal = (ms: number): number => ((280.46061837 + 360.98564736629 * (ms / 86400000 + 2440587.5 - 2451545)) % 360) * RAD;

export const lens = (width: number, height: number): Lens => ({ width, height, scale: width / 2 / Math.tan((WIDE * RAD) / 4) });

/**
 * Where a star stands in the window when the sky over `latitude` (degrees north) has turned by `turned` (local sidereal
 * time in radians), and how many degrees above the horizon; null below it or behind the lens. Written into `out`, so a
 * whole sky is placed without a new object for every star.
 */
export function place(star: Pick<Star, "ra" | "sin" | "cos">, turned: number, latitude: number, { width, height, scale }: Lens, out = { x: 0, y: 0, high: 0 }): typeof out | null {
  const sin = Math.sin(latitude * RAD), cos = Math.cos(latitude * RAD);
  const hour = turned - star.ra, along = Math.cos(hour);
  const up = star.sin * sin + star.cos * cos * along;
  if (up <= 0) return null;
  const north = star.sin * cos - star.cos * sin * along, east = -star.cos * Math.sin(hour);
  const depth = north * COS_UP + up * SIN_UP;
  if (depth <= -0.2) return null;
  out.x = width / 2 + (scale * east) / (1 + depth);
  out.y = height / 2 - (scale * (up * COS_UP - north * SIN_UP)) / (1 + depth);
  out.high = Math.asin(up) / RAD;
  return out;
}
