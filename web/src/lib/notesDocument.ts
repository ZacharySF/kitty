/**
 * A document's Markdown as it reads, and back. The editor draws a small part of Markdown (headings, lists, quotes, code,
 * bold and italic); everything else is text, raw HTML too. What `documentHTML` makes, `documentMarkdown` gives back byte
 * for byte: every element keeps how it was written (`data-lead`, `data-mark`, `data-open`), so an edit changes only the
 * lines it touched.
 */
export function escapeDocumentText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const WORD = /[\p{L}\p{N}]/u;
const EMPHASIS: readonly [string, string][] = [
  ["***", "strong em"], ["___", "strong em"], ["**", "strong"], ["__", "strong"], ["*", "em"], ["_", "em"],
];
/** Where the emphasis that `mark` opens at `at` closes, or -1: no space inside its marks, and `_` never within a word. */
function closes(text: string, at: number, mark: string): number {
  const sign = mark[0], from = at + mark.length;
  if (!text.startsWith(mark, at) || !text[from] || text[from] === sign || /\s/.test(text[from])) return -1;
  if (sign === "_" && WORD.test(text[at - 1] ?? "")) return -1;
  const end = text.indexOf(sign, from);
  if (end < 0 || !text.startsWith(mark, end) || text[end + mark.length] === sign || /[\s\\]/.test(text[end - 1])) return -1;
  return sign === "_" && WORD.test(text[end + mark.length] ?? "") ? -1 : end;
}
export function inlineDocument(text: string): string {
  let html = "", plain = "";
  const add = (markup: string) => { html += escapeDocumentText(plain) + markup; plain = ""; };
  for (let at = 0; at < text.length;) {
    if (text[at] === "\\" && at + 1 < text.length) { plain += text.slice(at, at + 2); at += 2; continue; }
    if (text[at] === "`") {
      const end = text.indexOf("`", at + 1);
      if (end > at + 1) { add(`<code>${escapeDocumentText(text.slice(at + 1, end))}</code>`); at = end + 1; continue; }
    }
    const found = EMPHASIS.find(([mark]) => closes(text, at, mark) >= 0);
    if (!found) { plain += text[at]; at += 1; continue; }
    const [mark, tags] = found, end = closes(text, at, mark), names = tags.split(" ");
    add(`<${names[0]} data-mark="${mark}">${names.slice(1).map((name) => `<${name} data-mark="">`).join("")}${inlineDocument(text.slice(at + mark.length, end))}${[...names].reverse().map((name) => `</${name}>`).join("")}`);
    at = end + mark.length;
  }
  add("");
  return html;
}

const wide = (indent: string) => indent.replace(/\t/g, "  ").length;
/** A heading, quote or list line: how it starts, and its text. */
const lead = (text: string) => ` data-lead="${escapeDocumentText(text)}"`;
export function documentHTML(content: string, format: "markdown" | "text" = "markdown"): string {
  const lines = content.split("\n");
  if (format === "text") return lines.map((line) => `<p>${escapeDocumentText(line) || "<br>"}</p>`).join("");
  type List = { indent: number; tag: "ul" | "ol"; numbers: number[]; at: number };
  const html: string[] = [], lists: List[] = [];
  let code: { open: string; lines: string[] } | null = null;
  const pre = (close: string | null) => {
    html.push(`<pre data-open="${escapeDocumentText(code!.open)}"${close === null ? "" : ` data-close="${escapeDocumentText(close)}"`}${code!.lines.length ? "" : " data-bare"}><code>${escapeDocumentText(code!.lines.join("\n"))}</code></pre>`);
    code = null;
  };
  const closeList = () => {
    const { tag, numbers, at } = lists.pop()!;
    // Numbers that do not count up (all "1.", say) are the writer's own and stay with their lines.
    const counts = numbers.every((number, index) => number === numbers[0] + index);
    if (tag === "ol") html[at] = `<ol${numbers[0] === 1 ? "" : ` start="${numbers[0]}"`}${counts ? "" : " data-own"}>`;
    html.push(`</li></${tag}>`);
  };
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      while (lists.length) closeList();
      if (code) pre(line); else code = { open: line, lines: [] };
      continue;
    }
    if (code) { code.lines.push(line); continue; }
    const item = /^((\s*)([-+*]|\d+\.)\s+)(.*)$/.exec(line);
    if (item) {
      const indent = wide(item[2]), tag = /^\d/.test(item[3]) ? "ol" : "ul";
      while (lists.length && lists.at(-1)!.indent > indent) closeList();
      if (lists.at(-1)?.indent === indent && lists.at(-1)!.tag !== tag) closeList();
      if (lists.at(-1)?.indent === indent) html.push("</li>");
      else { lists.push({ indent, tag, numbers: [], at: html.length }); html.push(`<${tag}>`); }
      if (tag === "ol") lists.at(-1)!.numbers.push(Number.parseInt(item[3], 10));
      html.push(`<li${lead(item[1])}>${inlineDocument(item[4]) || "<br>"}`);
      continue;
    }
    while (lists.length) closeList();
    const heading = /^((#{1,6})\s+)(.*)$/.exec(line), quote = /^(>\s?)(.*)$/.exec(line);
    if (heading) html.push(`<h${heading[2].length}${lead(heading[1])}>${inlineDocument(heading[3]) || "<br>"}</h${heading[2].length}>`);
    else if (quote) html.push(`<blockquote${lead(quote[1])}>${inlineDocument(quote[2]) || "<br>"}</blockquote>`);
    else html.push(`<p>${inlineDocument(line) || "<br>"}</p>`);
  }
  while (lists.length) closeList();
  if (code) pre(null);
  return html.join("");
}

const BLOCKS = /^(P|DIV|UL|OL|LI|PRE|BLOCKQUOTE|H[1-6])$/, LISTS = /^(UL|OL)$/;
const isBlock = (node: Node): node is HTMLElement => node instanceof HTMLElement && BLOCKS.test(node.tagName);
const isList = (node: Node): node is HTMLUListElement | HTMLOListElement => node instanceof HTMLElement && LISTS.test(node.tagName);
function inline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (!(node instanceof HTMLElement)) return "";
  if (node.tagName === "BR") return "\n";
  const text = Array.from(node.childNodes, inline).join("");
  const kind = /^(STRONG|B)$/.test(node.tagName) ? "**" : /^(EM|I)$/.test(node.tagName) ? "*" : node.tagName === "CODE" ? "`" : "";
  if (!kind || !text) return text;
  const mark = kind === "`" ? kind : node.dataset.mark ?? kind;
  return `${mark}${text}${mark}`;
}
/** The lines an element's own words make; the line break that keeps an empty line open is not one. */
function texts(nodes: Node[]): string[] {
  const out: string[] = [];
  let run: Node[] = [];
  const end = () => { if (run.length) out.push(...run.map(inline).join("").replace(/\n$/, "").split("\n")); run = []; };
  for (const node of nodes) if (isBlock(node)) { end(); out.push(...texts(Array.from(node.childNodes))); } else run.push(node);
  end();
  return out.length ? out : [""];
}
function listLines(list: HTMLElement, above: number): string[] {
  const out: string[] = [], ordered = list.tagName === "OL", own = list.dataset.own !== undefined;
  const parts = (item: HTMLElement) => /^(\s*)([-+*]|\d+\.)(\s+)$/.exec(item.dataset.lead ?? "");
  const items = Array.from(list.children) as HTMLElement[];
  // As deep as it was written, unless it has moved: then two spaces inside the list above it.
  const written = items.map(parts).find((part) => part && wide(part[1]) > above)?.[1];
  const indent = written ?? " ".repeat(above < 0 ? 0 : above + 2);
  let number = (list as HTMLOListElement).start || 1;
  for (const item of items) {
    // Browsers put an indented item's list beside the item it belongs to.
    if (isList(item)) { out.push(...listLines(item, wide(indent))); continue; }
    const part = parts(item), fits = part && /\d/.test(part[2]) === ordered;
    const mark = !ordered ? (fits ? part[2] : "-") : own && fits ? part[2] : `${number}.`;
    number += 1;
    const children = Array.from(item.childNodes), [first, ...more] = texts(children.filter((node) => !isList(node)));
    out.push(`${indent}${mark}${part?.[3] ?? " "}${first}`, ...more);
    for (const node of children) if (isList(node)) out.push(...listLines(node, wide(indent)));
  }
  return out;
}
function blockLines(node: HTMLElement, last: boolean): string[] {
  const children = Array.from(node.childNodes), level = /^H([1-6])$/.exec(node.tagName)?.[1], written = node.dataset.lead ?? "";
  if (isList(node)) return listLines(node, -1);
  if (node.tagName === "PRE") {
    const { open = "```", close, bare } = node.dataset, text = codeText(node);
    // Code left open to the end of the document is closed once something follows it.
    return [open, ...(bare !== undefined && !text ? [] : text.split("\n")), ...(close === undefined && node.dataset.open !== undefined && last ? [] : [close ?? "```"])];
  }
  if (level) return texts(children).map((line) => (new RegExp(`^#{${level}}\\s+$`).test(written) ? written : `${"#".repeat(Number(level))} `) + line);
  if (node.tagName === "BLOCKQUOTE") return texts(children).map((line) => (/^>\s?$/.test(written) ? written : "> ") + line);
  return children.some(isBlock) ? children.flatMap((child) => isBlock(child) ? blockLines(child, false) : texts([child])) : texts(children);
}
/** The text of a code block, its line breaks included. */
function codeText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (node instanceof HTMLElement && node.tagName === "BR") return "\n";
  return Array.from(node.childNodes, codeText).join("");
}
/** Only the formatting above is written; what is pasted in never becomes a link, an image or HTML. */
export function documentMarkdown(root: HTMLElement): string {
  const nodes = Array.from(root.childNodes);
  return nodes.flatMap((node, index) => isBlock(node) ? blockLines(node, index === nodes.length - 1) : texts([node])).join("\n");
}
