import type { Place } from "./place";

const RAD = Math.PI / 180;
/** Greenwich mean sidereal time at `ms` since 1970, in radians: how far the sky has turned. */
export const sidereal = (ms: number): number => ((280.46061837 + 360.98564736629 * (ms / 86400000 + 2440587.5 - 2451545)) % 360) * RAD;

/** The sun's upper edge touches the horizon when its middle stands this far under it, the air's bending included. */
const EDGE = 0.833;
/** Day and night go over into each other in this many minutes, half of them before sunrise or sunset. */
const TURNS = 10;

/** How high the sun stands over the place at `ms` since 1970, in degrees (the Astronomical Almanac's short formula, good to 0.01). */
export function sunHeight(ms: number, { latitude, longitude }: Pick<Place, "latitude" | "longitude">): number {
  const days = ms / 86400000 + 2440587.5 - 2451545, mean = (357.528 + 0.9856003 * days) * RAD, tilt = 23.439 * RAD;
  const along = (280.46 + 0.9856474 * days + 1.915 * Math.sin(mean) + 0.02 * Math.sin(2 * mean)) * RAD;
  const east = Math.atan2(Math.cos(tilt) * Math.sin(along), Math.cos(along)), north = Math.asin(Math.sin(tilt) * Math.sin(along));
  const hour = sidereal(ms) + longitude * RAD - east, up = latitude * RAD;
  return Math.asin(Math.sin(up) * Math.sin(north) + Math.cos(up) * Math.cos(north) * Math.cos(hour)) / RAD;
}

/** 1 by day, 0 by night, and between round sunrise and sunset, which are at a half. */
export function daylightAt(ms: number, place: Pick<Place, "latitude" | "longitude">): number {
  const aMinute = Math.abs(sunHeight(ms + 30000, place) - sunHeight(ms - 30000, place));
  return Math.max(0, Math.min(1, 0.5 + (sunHeight(ms, place) + EDGE) / Math.max(aMinute, 0.001) / TURNS));
}
