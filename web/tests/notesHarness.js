// Browser fixture for tests/notes.browser.test.mjs. Mounts the real Notes view with an
// in-memory stand-in for rika!'s notes API and block backend (tests/fakeBlockServer.js);
// every record is synthetic. A page's title, revision and outline blocks live in the block
// stand-in, as they live in kitty's block tables; its canvas document lives here.
import { mount } from "svelte";
import "/src/styles.css";
import "/src/lib/themes/engine.css";
import { loadBuild, setTheme } from "/src/lib/build.svelte.ts";
import { createBuildStub } from "./buildStub.js";
import { keysBetween } from "/src/lib/blockKeys.ts";
import { createBlockServer } from "./fakeBlockServer.js";
import NotesHarness from "./NotesHarness.svelte";
import { installPanelFullscreen } from "/src/lib/panelFullscreen.ts";
import { takePen } from "/src/lib/ink/nativePen.ts";
import { lineOf } from "/src/lib/ink/held.ts";
import { inkElement } from "/src/lib/notesCanvas.ts";
import { setActiveModules } from "/src/lib/modules.svelte.ts";

const now = "2026-10-28T12:00:00+00:00";
const layers = [{ id: "default", name: "Drawing", visible: true, locked: false }];
const element = (id, kind, x, y, text, extra = {}) => ({
  id, kind, layer: "default", x, y, w: 220, h: 96, color: "#292438", fill: "#fff2a8", width: 2, text, fontSize: 20, ...extra,
});
const notebooks = [
  { id: 1, title: "Systems design", subject: "", project: "", created_at: now, updated_at: now, revision: 1, folder_id: null, position: 0 },
  { id: 2, title: "Reading log", subject: "", project: "", created_at: now, updated_at: now, revision: 1, folder_id: null, position: 1 },
];
const root = (n) => `30000000-0000-4000-8000-00000000000${n}`;
const block = (n) => `40000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
/** Outline blocks for one page: [n, text, parent n | 0] in reading order. */
function outline(page, items) {
  const keys = keysBetween(null, null, items.length);
  return items.map(([n, text, parent], index) => ({ id: block(n), type: "text", parent_id: parent ? block(parent) : page, order_key: keys[index], properties: {}, text }));
}
const pages = new Map([
  [1, {
    id: 1, notebook_id: 1, viewport_revision: 1, position: 0, favorite: 0, last_opened: now, viewport: { x: 0, y: 0, zoom: 1 },
    document: { version: 1, grid: true, snap: false, background: "dotted", layers, elements: [
      element("hash-ring", "sticky", 80, 80, "Hash ring"),
      element("virtual-nodes", "sticky", 420, 80, "Virtual nodes"),
      { id: "ring-link", kind: "connector", layer: "default", x: 0, y: 0, w: 0, h: 0, color: "#292438", fill: "none", width: 2, from: "hash-ring", to: "virtual-nodes", points: [[300, 128, 0.5], [420, 128, 0.5]] },
    ] },
  }],
  [2, { id: 2, notebook_id: 1, viewport_revision: 1, position: 1, favorite: 0, last_opened: now, viewport: { x: 0, y: 0, zoom: 1 }, document: { version: 1, grid: true, snap: false, layers, elements: [] } }],
  [3, { id: 3, notebook_id: 2, viewport_revision: 1, position: 0, favorite: 0, last_opened: null, viewport: { x: 0, y: 0, zoom: 1 }, document: { version: 1, grid: true, snap: false, layers, elements: [] } }],
]);
const server = createBlockServer({
  pages: [
    { page_id: root(1), number: 1, title: "Consistent hashing", blocks: outline(root(1), [
      [1, "A hash ring maps each key to the next node clockwise.", 0],
      [2, "Virtual nodes spread load when a server joins or leaves.", 1],
      [3, "Replication details live in [[Raft notes]].", 0],
    ]) },
    { page_id: root(2), number: 2, title: "Raft notes", blocks: outline(root(2), [[4, "A leader replicates log entries to followers.", 0]]) },
    { page_id: root(3), number: 3, title: "Designing data-intensive applications", blocks: outline(root(3), [[5, "Chapter 5: replication.", 0]]) },
  ],
});

const calls = [];
const blocks = (id) => server.state(root(id));
const harness = {
  calls, server, failSaves: false, failSounds: false,
  /** Voice in Settings, which is what rika! has a microphone by. */
  voice(on) { setActiveModules(on ? ["workspace", "voice"] : ["workspace"]); },
  /** What was recorded, by its address. */
  sounds: new Map(),
  /** Pages whose opening fails, or takes its time. */
  failOpen: 0, slowOpen: 0,
  /** How many pages the next PDF has. */
  deck: 3,
  /** What kitty would have saved for page `id`: title, canvas and outline text. */
  saved: (id) => ({ title: blocks(id).root.text, revision: blocks(id).revision, document: structuredClone(pages.get(id).document),
    blocks: blocks(id).blocks.map((item) => ({ id: item.id, text: item.text, type: item.type })) }),
  /** Puts `elements` on page `id`'s canvas before it opens. */
  fill(id, elements) { pages.get(id).document.elements = elements; },
  /** Files page `id` under class `subject`. */
  file(id, subject) { pages.get(id).subject_id = subject; },
  /** How many samples a saved stroke has. */
  countInk: (e) => (e.ink ? lineOf(e.ink).length : e.points.length),
  /** The strokes of a page as they are written now: packed. */
  packInk: (document) => ({ ...document, elements: document.elements.map(({ points, x, y, w, h, ...e }) => inkElement({ ...e, nib: "fountain" }, [x, y, 1], Float32Array.from(points.flatMap(([px, py, p], i) => [px, py, p, 28, -36, i * 7.5])), 1)) }),
  /** Another window edits page `id`: a new title and/or the text of its first outline block. */
  editElsewhere(id, { title, text }) {
    const state = blocks(id);
    const ops = [];
    if (title !== undefined) ops.push({ op: "text", id: state.page_id, text: title });
    if (text !== undefined) ops.push({ op: "text", id: state.blocks[0].id, text });
    server.commit(ops, "window-two");
  },
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const pageOf = (id) => {
  const state = blocks(id);
  const { viewport_revision, ...rest } = pages.get(id);
  return { ...structuredClone(rest), viewport_revision, title: state.root.text, revision: state.revision, updated_at: now };
};
const summary = (id) => {
  const { document, viewport, viewport_revision, ...page } = pageOf(id);
  return { ...page, snippet: blocks(id).blocks[0]?.text ?? "" };
};
const outlineResult = (id) => {
  const state = blocks(id);
  const all = [...pages.keys()].flatMap((page) => blocks(page).blocks);
  const cited = (text) => Array.from(text.matchAll(/\(\(([0-9a-f-]{36})/g), (match) => match[1]);
  const counts = state.blocks.map((item) => [item.id, all.filter((other) => cited(other.text).includes(item.id)).length]);
  return { revision: state.revision, blocks: state.blocks.map((item, index) => ({ id: item.id, page_id: id, parent_id: item.parent_id === state.page_id ? null : item.parent_id,
    text: item.text, ordering: index, collapsed: false, type: item.type, props: {} })),
    references: Object.fromEntries(state.blocks.flatMap((item) => cited(item.text)).map((other) => [other, all.find((item) => item.id === other)?.text ?? ""])),
    citation_counts: Object.fromEntries(counts.filter(([, count]) => count)) };
};
let preferences = { allow_ai: false, retention_days: 30, revision: 1 };
// Map mode: no page has a mind map yet; creating one hands back a fake map id.
const pageMaps = new Map();
// `status` is the save state Notes reports to its workspace tab dot.
harness.status = null;

/** A made-up slide, 4 : 3: one broad bar on its ground, white on black when it is turned dark. */
function slidePicture(query) {
  const wide = +query.get("width"), high = Math.round(wide * 0.75), left = +(query.get("left") ?? 0), top = +(query.get("top") ?? 0), part = query.has("left"), dark = query.get("dark") === "1";
  const canvas = new OffscreenCanvas(part ? Math.min(1024, wide - left) : wide, part ? Math.min(1024, high - top) : high), ctx = canvas.getContext("2d");
  ctx.fillStyle = dark ? "#000" : "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = dark ? "#fff" : "#000";
  ctx.fillRect(wide * 0.1 - left, high * 0.2 - top, wide * 0.8, high * 0.1);
  return canvas.convertToBlob();
}
const build = createBuildStub();
window.fetch = async (input, init = {}) => {
  const answer = build.fetch(input, init);
  if (answer) return answer;
  const url = new URL(String(input), location.href);
  const method = init.method ?? "GET";
  const body = init.body ? JSON.parse(init.body) : undefined;
  calls.push({ path: url.pathname + url.search, method, body });
  const handled = server.fetch(url, method, body);
  if (handled) return handled;
  const path = url.pathname.replace(/^\/api/, "");
  const match = /^\/notes\/pages\/(\d+)(\/[a-z]+)?$/.exec(path);
  const id = match ? Number(match[1]) : 0;
  const page = pages.get(id);
  if (path === "/notes" && method === "GET") {
    return json({ folders: [], notebooks, pages: [...pages.keys()].map(summary), preferences });
  }
  if (path === "/notes/slides" && method === "POST") return json({ file: "a".repeat(32), pages: Array.from({ length: harness.deck }, () => [960, 720]) });
  if (path === "/notes/slides/export" && method === "POST") return json({ task: { id: "t", status: "completed", result: { id: "e".repeat(32) } } });
  if (path === `/notes/slides/export/${"e".repeat(32)}`) return new Response("%PDF-made up", { headers: { "Content-Type": "application/pdf" } });
  if (/^\/notes\/slides\/a{32}\/\d+$/.test(path)) return new Response(await slidePicture(url.searchParams), { headers: { "Content-Type": "image/png" } });
  if (path === "/notes/formulas") {
    const classed = url.searchParams.get("subject_id"), boxes = [...pages.values()].filter((page) => String(page.subject_id ?? "none") === classed).flatMap(({ id, document }) => document.elements.filter((e) => e.kind === "box")
      .map((box) => ({ page: id, title: blocks(id).root.text, box, elements: document.elements.filter((e) => e.kind !== "box") })));
    return json({ boxes });
  }
  if (path === "/notes/sounds") {
    const [from, to] = [+url.searchParams.get("from"), +url.searchParams.get("to")], own = +url.searchParams.get("page");
    return json({ sounds: [...harness.sounds].filter(([, { page, started, bars }]) => page === own || (started <= to && started + bars.length * 250 >= from))
      .map(([id, { started, bars }]) => ({ id, started, long: bars.length * 250, bars: bars.slice(0, 120) })) });
  }
  if (path.startsWith("/notes/sounds/")) return new Response(Uint8Array.from(harness.sounds.get(path.slice("/notes/sounds/".length)).data), { headers: { "Content-Type": "audio/ogg" } });
  if (path === "/notes/pen") return json({ file: "data/pen-check.json" });
  if (path === "/notes/preferences" && method === "POST") {
    preferences = { allow_ai: body.allow_ai, retention_days: body.retention_days, revision: preferences.revision + 1 };
    return json(preferences);
  }
  if (path === "/notes/resolve" && method === "POST") return json(pageOf([...pages.keys()].find((id) => blocks(id).root.text === body.title)));
  const contexts = /^\/notes\/blocks\/([0-9a-f-]+)\/contexts$/.exec(path);
  if (contexts) {
    const places = [...pages.keys()].flatMap((id) => blocks(id).blocks.map((item) => ({ id: item.id, page_id: id, title: blocks(id).root.text, text: item.text })));
    const found = places.filter((place) => place.text.includes(`((${contexts[1]}`));
    return json({ ...places.find((place) => place.id === contexts[1]), count: found.length, contexts: found, next_offset: null });
  }
  if (path === "/notes/daily" && method === "POST") {
    return json(pageOf(1));
  }
  if (match && !page) return json({ error: "Page not found" }, 404);
  if (match && !match[2] && method === "GET") {
    if (harness.failOpen === id) return json({ error: "Synthetic open failure" }, 500);
    if (harness.slowOpen === id) await new Promise((resolve) => setTimeout(resolve, 600));
    return json(pageOf(id));
  }
  if (match && !match[2] && method === "POST") {
    if (harness.failSaves) return json({ error: "Synthetic save failure" }, 500);
    if (body.revision !== blocks(id).revision) return json({ error: "This page changed elsewhere." }, 409);
    page.document = body.document;
    // Like kitty's save: the canvas and title change in one transaction that bumps the revision.
    server.commit([{ op: "text", id: blocks(id).page_id, text: body.title }, { op: "set", id: blocks(id).page_id, props: { canvas_saved: Date.now() } }], "http");
    return json(pageOf(id));
  }
  if (match?.[2] === "/blocks" && method === "GET") return json(outlineResult(id));
  if (match?.[2] === "/mentions") return json({ mentions: [] });
  if (match?.[2] === "/viewport" && method === "POST") {
    page.viewport = body.viewport;
    page.viewport_revision += 1;
    return json({ viewport_revision: page.viewport_revision });
  }
  if (match?.[2] === "/sound") {
    if (harness.failSounds) return json({ error: "Synthetic failure" }, 503);
    const key = `${root(id)}/${body.started}`, sound = harness.sounds.get(key) ?? { page: id, started: body.started, data: [], bars: [] };
    if (sound.data.length !== body.offset || sound.bars.length !== body.at) return json({ error: "Written elsewhere" }, 409);
    sound.data.push(...Uint8Array.from(atob(body.data), (byte) => byte.charCodeAt(0)));
    sound.bars.push(...body.bars);
    harness.sounds.set(key, sound);
    return json({ size: sound.data.length });
  }
  if (match?.[2] === "/box") {
    if (body.kept) page.document.elements.push(harness.gone);
    else { harness.gone = page.document.elements.find((e) => e.id === body.id); page.document.elements = page.document.elements.filter((e) => e.id !== body.id); }
    return json({ ok: true });
  }
  if (match?.[2] === "/organize") return json({});
  if (match?.[2] === "/map" && method === "GET") return json({ map_id: pageMaps.get(page.id) ?? null });
  if (match?.[2] === "/map" && method === "POST") {
    pageMaps.set(page.id, 900 + page.id);
    return json({ map_id: pageMaps.get(page.id) });
  }
  if (path === "/schema" && method === "GET") return json({ maps: [], subjects: [] });
  if (path === "/documents/originals") return json({ originals: [] });
  if (path === "/backlinks/related") return json({ linked: [], unlinked: [], related: [] });
  if (path === "/quick-notes") return json({ notes: [{ id: 1, body: "Synthetic groceries\noat milk", tint: "mint", pinned: false, subject_id: null, revision: 1, created_at: now, updated_at: now }] });
  if (path === "/quick-notes/1") return json({ id: 1, body: "Synthetic groceries\noat milk", tint: "mint", pinned: false, subject_id: null, revision: 1, created_at: now, updated_at: now });
  if (path === "/sheets") return json({ sheets: [] });
  if (path === "/documents") return json({ documents: [] });
  if (path === "/study/subjects") return json({ subjects: [{ id: 7, revision: 1, name: "PHYS 206", color: "#88b8ef" }] });
  if (path === "/search") return json({ query: url.searchParams.get("q"), hits: [], total: 0, truncated: false });
  return json({ error: "not in harness" }, 404);
};
window.WebSocket = server.FakeSocket;
harness.sockets = server.sockets;

const params = new URLSearchParams(location.search);
if (!location.hash) history.replaceState(null, "", `${location.pathname}${location.search}#notes/${params.get("page") ?? "1"}`);
await loadBuild();
if (window.voice) harness.voice(true);
// Panel fullscreen is App-level (installPanelFullscreen); tests that need it install it here.
takePen();
window.notesHarness = Object.assign(harness, { setTheme, installPanelFullscreen: () => installPanelFullscreen(window, document) });
mount(NotesHarness, { target: document.getElementById("view") });
