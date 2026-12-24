/**
 * The saved answers as the server hands them out: the `answers` list of its normalised YAML (PyYAML's `safe_dump`),
 * which has one shape: an item starts with `- `, its keys stand two spaces in, and a longer text goes on further in.
 * Reading only that shape, and changing only the one answer's own lines, leaves every other field as it was.
 */
export type SavedAnswer = {
  question: string;
  answer: string;
  /** Phrases that make the answer apply to a question worded another way. */
  match: string[];
  /** The companies or tracks it is for; empty is everywhere. */
  only: string[];
  /** The lines its `answer` takes in the file: first, and one past the last. */
  lines: [number, number];
};

const ESCAPES: Record<string, string> = { "0": "\0", a: "\x07", b: "\b", t: "\t", n: "\n", v: "\v", f: "\f", r: "\r", e: "\x1b", '"': '"', "\\": "\\", "/": "/", N: "\x85", _: "\xa0", L: "\u2028", P: "\u2029" };

/** Line breaks inside a text: one is a space, more are one fewer real ones. */
const fold = (text: string) => text.replace(/[ \t]*((?:\n[ \t]*)+)/g, (_, breaks: string) => {
  const count = breaks.split("\n").length - 1;
  return count === 1 ? " " : "\n".repeat(count - 1);
});

function scalar(raw: string): string {
  const text = raw.trim();
  if (text.startsWith("'")) return fold(text.slice(1, -1)).replaceAll("''", "'");
  if (text.startsWith('"')) {
    // A line that ends in a backslash goes on without a space; "\ " keeps the space that starts the next one.
    return fold(text.slice(1, -1).replace(/\\\n[ \t]*/g, "")).replace(/\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|U([0-9a-fA-F]{8})|(.))/g,
      (_, x, u, wide, one) => (one !== undefined ? (ESCAPES[one] ?? one) : String.fromCodePoint(parseInt(x ?? u ?? wide, 16))));
  }
  return text === "null" ? "" : fold(text);
}

export function readAnswers(text: string): SavedAnswer[] {
  const lines = text.split("\n");
  const answers: SavedAnswer[] = [];
  let at = 1;
  while (at < lines.length) {
    const key = /^(- |  )([a-z_]+):(?: |$)/.exec(lines[at]);
    if (!key) {
      at += 1;
      continue;
    }
    const start = at;
    at += 1;
    while (at < lines.length && !/^(?:- |  )[a-z_]+:(?: |$)/.test(lines[at]) && (at < lines.length - 1 || lines[at])) at += 1;
    if (key[1] === "- ") answers.push({ question: "", answer: "", match: [], only: [], lines: [0, 0] });
    const entry = answers.at(-1);
    if (!entry) continue;
    const value = [lines[start].slice(key[0].length), ...lines.slice(start + 1, at)];
    if (key[2] === "question") entry.question = scalar(value.join("\n"));
    else if (key[2] === "answer") {
      entry.answer = scalar(value.join("\n"));
      entry.lines = [start, at];
    } else if (["match", "companies", "tracks"].includes(key[2])) {
      const items = value.slice(1).join("\n").split(/^  - /m).slice(1).map(scalar);
      if (key[2] === "match") entry.match = items;
      else entry.only.push(...items);
    }
  }
  return answers;
}

/** The file with that one answer replaced. A JSON text is a YAML text. */
export function withAnswer(text: string, saved: SavedAnswer, answer: string): string {
  const lines = text.split("\n");
  const start = lines[saved.lines[0]].startsWith("- ") ? "- " : "  ";
  lines.splice(saved.lines[0], saved.lines[1] - saved.lines[0], `${start}answer: ${JSON.stringify(answer)}`);
  return lines.join("\n");
}

const words = (text: string) => (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).join(" ");

/** Whether an answer was saved for this very question, and not found through one of its phrases. */
export const isOwn = (question: string, saved: SavedAnswer): boolean => words(saved.question) === words(question);

/** The answer a question gets everywhere: its own first, then one whose phrase it contains. */
export function answerFor(question: string, answers: SavedAnswer[]): SavedAnswer | undefined {
  const asked = words(question);
  const everywhere = answers.filter((item) => !item.only.length);
  return everywhere.find((item) => words(item.question) === asked)
    ?? everywhere.find((item) => item.match.some((phrase) => words(phrase) && ` ${asked} `.includes(` ${words(phrase)} `)));
}
