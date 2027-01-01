import zones from "./zones.json" with { type: "json" };
import { choices, type Kind } from "../settings/words.ts";

/** Where the sky is seen from. */
export type Place = { name: string; latitude: number; longitude: number };

const CITIES: Record<string, number[]> = zones;
/** The city a time zone is named after: "America/New_York" is New York. */
const cityOf = (zone: string) => zone.slice(zone.lastIndexOf("/") + 1).replaceAll("_", " ");
const inZone = (zone: string): Place | null => (CITIES[zone] ? { name: cityOf(zone), latitude: CITIES[zone][0], longitude: CITIES[zone][1] } : null);
const GREENWICH: Place = { name: "Greenwich", latitude: 51.48, longitude: 0 };

/** The place a computer in time zone `zone` stands for: the city its zone is named after. */
export const homeOf = (zone: string): Place => inZone(zone) ?? GREENWICH;

/** The place `text` names, a city of the time zone list or "latitude, longitude"; the zone's own for no text, null for one
 *  that is neither. */
export function placeOf(text: string, zone: string): Place | null {
  const said = text.trim();
  if (!said) return homeOf(zone);
  const pair = /^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/.exec(said);
  if (pair) {
    const [latitude, longitude] = [Number(pair[1]), Number(pair[2])];
    return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { name: `${latitude}, ${longitude}`, latitude, longitude } : null;
  }
  const wanted = said.toLowerCase().replaceAll("_", " ");
  const found = Object.keys(CITIES).find((name) => name.toLowerCase().replaceAll("_", " ") === wanted || cityOf(name).toLowerCase() === wanted);
  return found ? inZone(found) : null;
}

const cities = choices(Object.keys(CITIES).map((zone) => ({ value: zone, label: cityOf(zone) })), (typed) => placeOf(typed, "")?.name ?? null);
/** The same as a word to write over: a city by its first letters, or a latitude and a longitude. */
export const PLACE: Kind<string> = {
  say: (name) => name,
  read(typed, now) {
    const meant = cities.read(typed, now);
    return meant && { ...meant, value: cityOf(meant.value) };
  },
  can: "a city, or a latitude and a longitude",
};
