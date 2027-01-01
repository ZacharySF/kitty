/** A line's text as it prints. In the files `**bold**`, `*italic*` and `[label](url)` say so; everything else is plain (core/resume/model.py, `runs`). */
export type Mark = { text: string; b?: boolean; i?: boolean; url?: string };

const MARKED = /\*\*(\S(?:.*?\S)?)\*\*(?!\*)|(?<![\w*])\*([^\s*](?:[^*]*[^\s*])?)\*(?![\w*])|\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g;

export function marks(text: string): Mark[] {
  const found: Mark[] = [];
  let at = 0;
  for (const one of text.matchAll(MARKED)) {
    if (one.index > at) found.push({ text: text.slice(at, one.index) });
    const [inside, as]: [string, Partial<Mark>] = one[1] ? [one[1], { b: true }] : one[2] ? [one[2], { i: true }] : [one[3], { url: one[4] }];
    found.push(...marks(inside).map((part) => ({ ...part, ...as })));
    at = one.index + one[0].length;
  }
  if (at < text.length) found.push({ text: text.slice(at) });
  return found;
}
/** The text as it is read, without its signs. */
export const plain = (text: string): string => marks(text).map((part) => part.text).join("");

const like = (a: Mark, b: Mark) => a.b === b.b && a.i === b.i && a.url === b.url;
/** The way back into the file. A space at the edge of a bold part stands outside its signs, or they would not be read as signs. */
export function written(parts: Mark[]): string {
  const joined: Mark[] = [];
  for (const part of parts) {
    const last = joined.at(-1);
    if (last && like(last, part)) last.text += part.text;
    else if (part.text) joined.push({ ...part });
  }
  return joined.map(({ text, b, i, url }) => {
    const [, before, inside, after] = /^(\s*)(.*?)(\s*)$/s.exec(text)!;
    if (!inside) return text;
    const linked = url ? `[${inside}](${url})` : inside;
    const leaning = i ? `*${linked}*` : linked;
    return before + (b ? `**${leaning}**` : leaning) + after;
  }).join("");
}

/** The same text with the letters between two places bold, or plain again when all of them are. Places count the printed letters. */
export function bolder(text: string, from: number, to: number): string {
  let at = 0;
  const cut = marks(text).flatMap((part) => {
    const start = at;
    at += part.text.length;
    const [a, b] = [Math.max(0, from - start), Math.min(part.text.length, to - start)];
    if (a >= b) return [{ part, inside: false }];
    return [[0, a, false], [a, b, true], [b, part.text.length, false]].filter(([low, high]) => (low as number) < (high as number))
      .map(([low, high, inside]) => ({ part: { ...part, text: part.text.slice(low as number, high as number) }, inside: inside as boolean }));
  });
  const all = cut.every(({ part, inside }) => !inside || part.b);
  return written(cut.map(({ part, inside }) => (inside ? { ...part, b: all ? undefined : true } : part)));
}
