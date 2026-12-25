/** One of the theme's six hues for a name, the same one every time (a company, a notebook). */
export function toneOf(name: string): string {
  let sum = 0;
  for (const char of name.trim().toLowerCase()) sum = (sum * 31 + char.codePointAt(0)!) >>> 0;
  return `var(--hue-${(sum % 6) + 1})`;
}
/** The letter a tile shows for a name: its first letter or digit. */
export const initial = (name: string): string => (/[\p{L}\p{N}]/u.exec(name)?.[0] ?? "?").toUpperCase();
