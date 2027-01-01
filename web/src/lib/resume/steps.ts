import { bits, inHead, together, type Bit } from "./bits.ts";
import { addressed, entryWord, freshName, isSchool, moved } from "./parts.ts";
import type { At, Doc, Entry, Line, Section, Step } from "./types";

/** What one key or one pull of a line does to the files. */
export type Done = {
  steps: Step[];
  /** The piece to write in afterwards; `made` while the files do not have it yet. */
  open?: string;
  made?: Bit;
  /** What happened, when it cannot be seen where the person looks. */
  said?: string;
};

const last = (at: At): number => at.at(-1) as number;
const on = (entry: Entry): string[] => entry.lines.filter((line) => line.on).map((line) => line.name);
const blank = (at: At, kind: Bit["kind"], of: Bit, text = ""): Bit => ({ id: addressed(at), at, kind, text, shows: text, part: of.part, section: of.section, entry: of.entry });

/** Enter: a new piece of the same sort right after this one; null where there can be none. */
export function below(doc: Doc, bit: Bit): Done | null {
  const { entry, line, group } = bit;
  if (bit.kind === "contact") {
    const index = doc.contact.findIndex((one) => addressed(one.at) === bit.id) + 1;
    return { steps: [{ do: "insert", at: doc.top.contact, index, value: "" }], made: blank([...doc.top.contact, index], "contact", bit) };
  }
  if (bit.kind === "item") {
    const row = line!.whole.slice(0, -1);
    const index = last(line!.whole) + 1;
    return { steps: [{ do: "insert", at: row, index, value: { text: "", from: [] } }], made: blank([...row, index, "text"], "item", bit) };
  }
  if (group) {
    const row = group.at.slice(0, -1);
    const index = last(group.at) + 1;
    return { steps: [{ do: "insert", at: row, index, value: { label: "More", items: ["Skill"] } }], open: addressed([...row, index, "label"]) };
  }
  if (!entry || (bit.section && isSchool(bit.section) && !entry.lines.length)) return null;
  const value = { text: "", from: [] as string[] };
  if (!entry.block) {
    const index = line ? last(line.whole) + 1 : 0;
    return { steps: [{ do: "insert", at: entry.bullets, index, value }], made: blank([...entry.bullets, index, "text"], "line", bit) };
  }
  if (!entry.lines.length) return null;
  const name = freshName(entry.lines);
  const row = entry.lines[0].whole.slice(0, -1);
  const names = on(entry);
  names.splice(line ? names.indexOf(line.name) + 1 : 0, 0, name);
  return { steps: [{ do: "insert", at: row, index: name, value }, { do: "set", at: entry.chosen, value: names }], made: blank([...row, name, "text"], "line", bit) };
}

/** Takes a piece off this resume. A line several resumes may print stays among them, unless it is `empty` and nobody else prints it. */
export function without(doc: Doc, bit: Bit, empty = false): Done | string {
  const { section, entry, line, group } = bit;
  const whole = (one: Section): Done | string => (doc.sections.length > 1 ? { steps: [{ do: "remove", at: one.at }], said: `${one.title} is off this resume` } : "A resume needs at least one section.");
  if (bit.kind === "contact") {
    const index = doc.contact.findIndex((one) => addressed(one.at) === bit.id);
    return { steps: [{ do: "remove", at: [...doc.top.contact, index] }] };
  }
  if (bit.kind === "headline" || bit.kind === "note" || (bit.kind === "org" && entry!.values.title)) return { steps: [{ do: "set", at: bit.at, value: "" }] };
  if (bit.kind === "name") return "A resume needs a name.";
  if (group) return section!.groups.length > 1 ? { steps: [{ do: "remove", at: group.at }] } : whole(section!);
  if (bit.kind === "item") return section!.items.length > 1 ? { steps: [{ do: "remove", at: line!.whole }] } : whole(section!);
  if (entry && inHead(bit)) {
    if (section!.entries.length === 1 && section!.entries[0] === entry) return whole(section!);
    return { steps: [{ do: "remove", at: entry.at }], said: `${entry.title} is off this resume` };
  }
  if (!entry || !line) return whole(section!);
  if (!line.name) return { steps: [{ do: "remove", at: line.whole }] };
  const left = on(entry).filter((name) => name !== line.name);
  if (!left.length) return without(doc, { ...bit, kind: "title" });
  const steps: Step[] = [{ do: "set", at: entry.chosen, value: left }];
  if (empty && !line.also.length) steps.push({ do: "remove", at: line.whole });
  return { steps };
}

/** Moves a line, or with its heading a project or a section, one place up or down among its own; null at an end. */
export function shifted(doc: Doc, bit: Bit, by: -1 | 1): Step | null {
  const { section, entry, line, group } = bit;
  const within = (at: At, from: number, of: number): Step | null => (from + by < 0 || from + by >= of ? null : { do: "move", at, from, to: from + by });
  const among = (whole: At, of: unknown[]) => within(whole.slice(0, -1), last(whole), of.length);
  if (group) return among(group.at, section!.groups);
  if (bit.kind === "item") return among(line!.whole, section!.items);
  if (line?.name) {
    const names = on(entry!);
    const from = names.indexOf(line.name);
    return from + by < 0 || from + by >= names.length ? null : { do: "set", at: entry!.chosen, value: moved(names, from, from + by) };
  }
  if (line) return among(line.whole, entry!.lines);
  if (bit.kind === "contact") return within(doc.top.contact, doc.contact.findIndex((one) => addressed(one.at) === bit.id), doc.contact.length);
  if (entry) return among(entry.at, section!.entries.includes(entry) ? section!.entries : section!.entries.find((one) => one.roles.includes(entry))!.roles);
  return section ? among(section.at, doc.sections) : null;
}

/* ---- from one resume to another ---- */

/** Everything a project or a job says, as the files write it. */
function raw(entry: Entry, lines: Line[]): Record<string, unknown> {
  const { tags, ...texts } = entry.values;
  const said = Object.fromEntries(Object.entries(texts).filter(([, value]) => value));
  return { ...said, ...(entry.dates.toLowerCase().includes("expected") ? { expected: true } : {}), ...(tags.length ? { tags } : {}), ...(lines.length ? { bullets: lines.map(({ text, from }) => ({ text, from })) } : {}),
    ...(entry.roles.length ? { roles: entry.roles.map((role) => raw(role, role.lines)) } : {}) };
}
const named = (section: Section) => section.title.trim().toLowerCase();
/** Where a name belongs among others that stand in another order: right after the nearest one before it that both have. */
function placed(name: string, like: string[], among: string[]): string[] {
  const next = [...among];
  const before = like.slice(0, like.indexOf(name)).reverse().find((one) => among.includes(one));
  next.splice(before === undefined ? 0 : among.indexOf(before) + 1, 0, name);
  return next;
}

/** The steps that print a piece of one resume on another too; a sentence when that cannot be. */
export function copied(from: Doc, bit: Bit, to: Doc): Step[] | string {
  const { section, entry, line, group } = bit;
  if (!section) return "Every resume has these already.";
  const home = to.sections.find((one) => named(one) === named(section)) ?? (section.entries.length ? to.sections.find((one) => one.entries.length && entryWord(one) === entryWord(section)) : undefined);
  /** One more part in the section of the same name, or that section with the part in it. */
  const put = (kind: "entries" | "groups" | "items", value: unknown): Step[] | string => {
    if (!home) return [{ do: "insert", at: [to.id, "sections"], index: to.sections.length, value: { title: section.title, [kind]: [value] } }];
    if (home.shared) return `${home.title} is the same in several resumes; write it there.`;
    const row = home[kind];
    return row.length || kind === "entries" ? [{ do: "insert", at: [...home.entries_at.slice(0, -1), kind], index: row.length, value }] : `${home.title} there is made of something else.`;
  };
  if (group) {
    const there = home?.groups.find((one) => one.label === group.label);
    return there ? [{ do: "set", at: [...there.at, "items"], value: group.items }] : put("groups", { label: group.label, items: group.items });
  }
  if (bit.kind === "item") return put("items", { text: line!.text, from: line!.from });
  if (bit.kind === "text") return home?.text ? [{ do: "set", at: home.text.at, value: bit.text }] : home ? `${home.title} there is made of something else.` : [{ do: "insert", at: [to.id, "sections"], index: 0, value: { title: section.title, text: bit.text } }];
  if (!entry) return "Pull a line, not its heading.";
  const entries = to.sections.flatMap((one) => one.entries.flatMap((each) => [each, ...each.roles]));
  const there = entries.find((one) => (entry.block ? one.block === entry.block : !one.block && one.title === entry.title && one.values.org === entry.values.org));
  if (!line) return there ? "It is there already." : put("entries", entry.block ? { use: entry.block, ...(entry.lines.length ? { lines: on(entry) } : {}) } : raw(entry, entry.lines));
  if (!there) return put("entries", entry.block ? { use: entry.block, lines: [line.name] } : raw({ ...entry, roles: [] }, [line]));
  if (entry.block) return [{ do: "set", at: there.chosen, value: placed(line.name, on(entry), on(there)) }];
  return [{ do: "insert", at: there.bullets, index: there.lines.length, value: { text: line.text, from: line.from } }];
}

/* ---- the same words in several resumes ---- */

/** What makes two pieces one: the place they are written at, or the same words in the same role. */
function sign(bit: Bit): string {
  if (bit.group) return `${bit.kind}|${bit.group.label}|${bit.group.items.join()}`;
  return `${bit.kind}|${inHead(bit) || bit.kind === "note" ? `${bit.entry!.title}|${bit.entry!.values.org}|` : ""}${bit.text}`;
}
/** The other places the same words stand at in other resumes, which change with them. */
export function twins(bit: Bit, others: Doc[]): At[] {
  const found = new Map<string, At>();
  for (const doc of others) for (const one of bits(doc)) if (one.id !== bit.id && !doc.top[bit.kind as "name"] && one.text && sign(one) === sign(bit)) found.set(one.id, one.at);
  return [...found.values()];
}

/** A line of print that another resume can have too: a heading, a row of skills, a line. `key` is the same wherever the same one stands. */
export type Row = { key: string; bits: number[] };
export function rowsOf(list: Bit[]): Row[] {
  const rows: Row[] = [];
  together(list).forEach((row, i) => {
    const bit = list[i];
    rows[row] ??= { key: inHead(bit) ? `head|${bit.entry!.block || `${bit.entry!.title}|${bit.entry!.values.org}`}` : sign(bit), bits: [] };
    rows[row].bits.push(i);
  });
  return rows.filter((row) => !["name", "headline", "contact", "section"].includes(list[row.bits[0]].kind));
}

/** An order of resumes in which neighbours share as much as they can; what shares alike keeps the order it came in. */
export function sideBySide(ids: string[], shares: (a: string, b: string) => number): string[] {
  const order: string[] = [];
  for (const id of ids) {
    const gain = (at: number) => {
      const [before, after] = [order[at - 1], order[at]];
      return (before ? shares(before, id) : 0) + (after ? shares(id, after) : 0) - (before && after ? shares(before, after) : 0);
    };
    const places = Array.from({ length: order.length + 1 }, (_, at) => at);
    order.splice(places.reduce((best, at) => (gain(at) > gain(best) ? at : best), 0), 0, id);
  }
  return order;
}
