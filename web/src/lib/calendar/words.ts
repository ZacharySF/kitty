/** Breaking a thing's words into lines by measuring them, so the page and the zoom's canvas set them alike and no layout is read back. */

/** The width of `text` at `size` px in the page's face. */
export type Measure = (text: string, size: number) => number;
/**
 * The name's lines and, under or beside them, the time's. `start` is what stands of a time beside its name while the x
 * is there, where the x leaves no room for all of it.
 */
export type Words = { name: string[]; when: string[]; beside: boolean; start?: string };
/** How far a time beside its name steps aside for the x, and how near the name it may then come. */
export const ASIDE = 22;
const NEAR = 6;

/** `text` in at most `most` lines of `width`; the last one ends in an ellipsis when something is left over. */
export function wrap(text: string, width: number, most: number, wide: (text: string) => number): { lines: string[]; cut: boolean } {
  const lines: string[] = [];
  let line = "";
  const fits = (value: string) => wide(value) <= width;
  /** The longest beginning of `value` that fits, at least one letter. */
  const head = (value: string, tail = "") => {
    let end = value.length;
    while (end > 1 && !fits(value.slice(0, end).trimEnd() + tail)) end -= 1;
    return end;
  };
  for (let word of text.split(/\s+/).filter(Boolean)) {
    if (!line || fits(`${line} ${word}`)) line = line ? `${line} ${word}` : word;
    else {
      lines.push(line);
      line = word;
    }
    // A word longer than the line breaks where it must.
    while (!fits(line) && line.length > 1) {
      const end = head(line);
      lines.push(line.slice(0, end));
      line = line.slice(end);
    }
  }
  if (line) lines.push(line);
  if (lines.length <= most) return { lines, cut: false };
  const rest = lines.slice(most - 1).join(" ");
  return { lines: [...lines.slice(0, most - 1), `${rest.slice(0, head(rest, "…")).trimEnd()}…`], cut: true };
}

/**
 * The words of a thing `width` wide with room for `most` lines: in a wide one the time stands at the right of its name
 * (`spare` px stay free there, from ASIDE on with room for the x), in a narrow one under it, unless there is but one
 * line. The name goes whole before the time is shown at all.
 */
export function fitWords(name: string, when: string, width: number, most: number, size: { name: number; when: number }, measure: Measure, spare = 0, wide = true): Words {
  // A time picked on the page has no name yet.
  if (!name) return { name: [], when: [when], beside: false };
  const named = (text: string) => measure(text, size.name), timed = (text: string) => measure(text, size.when);
  if (when && (wide || most < 2)) {
    const free = width - spare - named(name) - timed(when);
    if (free >= 12) return { name: [name], when: [when], beside: true, ...(spare >= ASIDE || free >= NEAR + ASIDE ? {} : { start: when.split(" – ")[0] }) };
  }
  const { lines, cut } = wrap(name, width, most, named);
  if (!when || cut) return { name: lines, when: [], beside: false };
  const time = wrap(when, width, 2, timed);
  return { name: lines, when: !time.cut && lines.length + time.lines.length <= most ? time.lines : [], beside: false };
}
