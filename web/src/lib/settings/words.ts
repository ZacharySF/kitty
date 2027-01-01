/** What the words written into a setting stand for. Pure, so Node tests can import it. */

/** What was typed stands for `value`; `said` is that in full, in the shape it was begun. Where it stands for nothing, `fits` is
 *  false and this is only the nearest there is. */
export type Meant<T> = { value: T; said: string; fits: boolean };
/** One kind of value: how it is said, and how what is typed is read. `now` is what stands there. */
export type Kind<T> = {
  say(value: T): string;
  /** Null where nothing is near. */
  read(typed: string, now: T): Meant<T> | null;
  /** What it can be, for who cannot see what the letters bring. */
  can: string;
  /** Every value, where they can be counted: ↑ and ↓ go through them. */
  all?: readonly T[];
  /** What stands grey in an empty one while it is written into. */
  example?: string;
  /** It is hidden while it is typed, and never shown. */
  secret?: boolean;
};
export type Choice<T extends string = string> = { value: T; label: string; /** Other words for it. */ also?: string };

/** How many letters two words differ by, a swapped pair being one. */
function apart(a: string, b: string): number {
  let before: number[] = [], last = Array.from({ length: b.length + 1 }, (_, at) => at);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const same = a[i - 1] === b[j - 1];
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (same ? 0 : 1));
      if (!same && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    [before, last] = [last, row];
  }
  return last[b.length];
}
/** `typed` against as much of `label` as was typed. */
const off = (typed: string, label: string) => Math.min(...[-1, 0, 1].map((by) => apart(typed, label.slice(0, Math.max(1, typed.length + by)))));

/** One of `options`, found by its first letters, by a word in it, or with one slip. `own` reads what is none of them. */
export function choices<T extends string>(options: readonly Choice<T>[], own?: (typed: string) => T | null): Kind<T> {
  const rank = ({ value, label, also = "" }: Choice<T>, typed: string) => {
    const name = label.toLowerCase(), others = also.toLowerCase().split(" ").filter(Boolean);
    if (name === typed || others.includes(typed)) return 0;
    if (name.startsWith(typed)) return 1;
    if (value.toLowerCase().startsWith(typed) || others.some((other) => other.startsWith(typed))) return 2;
    if (name.split(/[^\p{L}\p{N}.]+/u).some((word) => word.startsWith(typed))) return 3;
    if (typed.length > 1 && name.includes(typed)) return 4;
    return typed.length > 2 && off(typed, name) === 1 ? 5 : 6;
  };
  const labels = options.map((option) => option.label);
  return {
    say: (value) => options.find((option) => option.value === value)?.label ?? value,
    read(typed, now) {
      const low = typed.trim().toLowerCase();
      if (!low || !options.length) return null;
      // Of two that fit as well, the one that is not there yet.
      const ranked = options.map((option) => ({ option, by: rank(option, low) + (option.value === now ? 0.5 : 0) }));
      const best = ranked.reduce((a, b) => (b.by < a.by ? b : a));
      if (best.by < (own ? 5 : 6)) return { value: best.option.value, said: best.option.label, fits: true };
      const value = own?.(typed.trim());
      if (value != null) return { value, said: typed, fits: true };
      const near = options.map((option) => ({ option, by: off(low, option.label.toLowerCase()) })).reduce((a, b) => (b.by < a.by ? b : a));
      return { value: near.option.value, said: near.option.label, fits: false };
    },
    can: labels.length > 8 ? `one of ${labels.length}` : new Intl.ListFormat("en", { type: "disjunction" }).format(labels),
    all: options.map((option) => option.value),
  };
}
export type OnOff = "on" | "off";
export const ON_OFF = choices<OnOff>([{ value: "on", label: "on", also: "yes true" }, { value: "off", label: "off", also: "no never false" }]);
export const onOff = (is: boolean | null | undefined): OnOff => (is ? "on" : "off");

/** A minute of the day: "10 pm", "7:30 am", "noon", "midnight". */
export function timeOfDay(minute: number): string {
  if (minute === 0) return "midnight";
  if (minute === 720) return "noon";
  const hour = Math.floor(minute / 60), rest = minute % 60;
  return `${hour % 12 || 12}${rest ? `:${String(rest).padStart(2, "0")}` : ""} ${hour < 12 ? "am" : "pm"}`;
}
/** A time as it is written: 9:30, 9 pm, 21, 2130. Without am or pm it is the nearer of the two to what stands there. */
export const TIME: Kind<number> = {
  say: timeOfDay,
  read(typed, now) {
    const low = typed.trim().toLowerCase();
    if (!low) return null;
    for (const [word, minute] of [["noon", 720], ["midnight", 0]] as const) if (word.startsWith(low)) return { value: minute, said: word, fits: true };
    const nothing = { value: now, said: timeOfDay(now), fits: false };
    const parts = /^(\d{1,2})(?:([:.h])(\d{0,2})|(\d{2}))?( ?)(?:([ap])\.?(?:m\.?)?)?$/.exec(low);
    if (!parts) return nothing;
    const [, h, colon, after, run, space, half] = parts;
    const hour = Number(h), minute = Number((run ?? after ?? "").padEnd(2, "0"));
    if (hour > 24 || minute > 59 || (half && (hour > 12 || !hour)) || (hour === 24 && minute)) return nothing;
    const at = (pm: boolean) => ((hour % 12) + (pm ? 12 : 0)) * 60 + minute;
    const from = (one: number) => Math.min(Math.abs(one - now), 1440 - Math.abs(one - now));
    const value = half ? at(half === "p") : hour > 12 || !hour || h.length > 1 && h[0] === "0" ? (hour % 24) * 60 + minute : from(at(true)) < from(at(false)) ? at(true) : at(false);
    const clock = colon ? `${h}${colon}${(after ?? "").padEnd(2, "0")}` : `${h}${run ?? ""}`;
    // A time of 24 hours is said as the app says it.
    const said = Number(h) > 12 || h[0] === "0" ? timeOfDay(value) : `${clock}${half && !space ? "" : " "}${value < 720 ? "am" : "pm"}`;
    return { value, said, fits: true };
  },
  can: "a time, like 9:30 pm",
};

const plural = (count: string, unit: string, one: boolean) => `${count} ${unit}${one ? "" : "s"}`;
function dollars(value: number): string {
  return plural(Number.isInteger(value) ? String(value) : value.toFixed(2), "dollar", value === 1);
}
/** An amount of dollars from `min` to `max`: 2, $2, 2.5, 50 cents. */
export function amount(min: number, max: number): Kind<number> {
  return {
    say: dollars,
    read(typed) {
      const low = typed.trim().toLowerCase();
      if (!low) return null;
      const cents = /^(\d+) ?c(?:e(?:n(?:ts?)?)?)?$/.exec(low), parts = /^(\$ ?)?(\d*)(?:([.,])(\d{0,2}))?(?: ?(?:\$|d[olars]*|usd?))?$/.exec(low);
      if (!cents && !(parts && (parts[2] || parts[4]))) return null;
      const value = cents ? Number(cents[1]) / 100 : Number(`${parts![2] || 0}.${parts![4] || 0}`);
      const near = Math.min(max, Math.max(min, value));
      if (near !== value) return { value: near, said: dollars(near), fits: false };
      if (cents) return { value, said: dollars(value), fits: true };
      const [, sign = "", whole, point, rest = ""] = parts!;
      const number = `${sign}${whole}${point ? `${point}${rest.padEnd(2, "0")}` : ""}`;
      return { value, said: sign ? number : plural(number, "dollar", value === 1), fits: true };
    },
    can: `an amount, ${dollars(min)} to ${dollars(max)}`,
  };
}
/** A whole number of `unit`s from `min` to `max`: 2000, 2,000, 2k. */
export function whole(min: number, max: number, unit: string): Kind<number> {
  const say = (value: number) => plural(String(value), unit, value === 1);
  return {
    say,
    read(typed) {
      const parts = /^(\d[\d,]*)( ?k)?(?: ?[a-z]*)?$/.exec(typed.trim().toLowerCase());
      if (!parts) return null;
      const value = Number(parts[1].replaceAll(",", "")) * (parts[2] ? 1000 : 1), near = Math.min(max, Math.max(min, value));
      return { value: near, said: parts[2] || near !== value ? say(near) : plural(parts[1], unit, value === 1), fits: near === value };
    },
    can: `a number, ${min} to ${max}`,
  };
}

/** Words of one's own. `read` makes what is kept of them, null where they will not do; without `empties` nothing written keeps
 *  what stands there. */
export function words({ example, read = (typed) => typed, empties = false, can = "any words", secret }: {
  example?: string; read?: (typed: string) => string | null; empties?: boolean; can?: string; secret?: boolean;
} = {}): Kind<string> {
  return {
    say: (value) => value,
    read(typed) {
      const trimmed = typed.trim(), value = trimmed ? read(trimmed) : empties ? "" : null;
      return value === null ? null : { value, said: typed, fits: true };
    },
    can, example, secret,
  };
}

/** Colours by name. What was chosen elsewhere goes by the nearest of them. */
const COLOURS: Record<string, string> = {
  pink: "#e0567a", red: "#d64545", orange: "#e07b4c", yellow: "#e2a33b", lime: "#9bbf3b", green: "#46b38a", teal: "#2ba6a6",
  blue: "#4c9be8", indigo: "#5b6ee1", purple: "#a07be0", magenta: "#c857b5", brown: "#a0724d", grey: "#8a8a92", white: "#f0f0f0",
};
const rgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
const HEX = /^#?([0-9a-f]{6})$/i;
const NAMED = choices(Object.entries(COLOURS).map(([label, value]) => ({ value, label, ...(label === "grey" ? { also: "gray" } : {}) })), (typed) => (HEX.test(typed) ? `#${HEX.exec(typed)![1].toLowerCase()}` : null));
export const COLOUR: Kind<string> = {
  ...NAMED,
  say(value) {
    if (!HEX.test(value)) return value;
    const own = rgb(value), from = (hex: string) => rgb(hex).reduce((sum, part, at) => sum + (part - own[at]) ** 2, 0);
    return Object.entries(COLOURS).reduce((a, b) => (from(b[1]) < from(a[1]) ? b : a))[0];
  },
  can: "a colour by its name, or like #4c9be8",
};
