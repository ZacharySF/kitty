// The first script of every Cram page rika! shows as Study (server/src/cram adds it): it puts rika!'s look on Cram, tells
// rika!'s page (web/src/lib/Cram.svelte) where Cram is and what it calls that, and gives it the keys that are rika!'s. It talks to that page
// alone, and does nothing in a Cram opened by itself.
(() => {
  const app = "APP_ORIGIN";
  if (window.parent === window) return;
  const tell = (what) => window.parent.postMessage({ cram: what }, app);
  if (document.currentScript?.dataset.away !== undefined) return tell({ away: true });

  const read = (text) => { try { return JSON.parse(text) ?? null; } catch { return null; } };
  /** rika!'s look: `css` over Cram's variables, `cram` the look its canvases are painted in, `keys` rika!'s own. The frame's name brings it. */
  let look = read(window.name);
  /** The look this page started in: Cram reads its own once. */
  const started = look?.cram;

  // ── The look ────────────────────────────────────────────────────────────────
  const KEY = "cram.look";
  const CHOICE = ["world", "accent", "accentHue", "chat", "chatHue"];
  const { getItem, setItem } = Storage.prototype;
  const kept = () => read(getItem.call(localStorage, KEY)) ?? {};
  /** A look picked on Cram's own Look page stays: rika!'s steps aside until Reset there. */
  const picked = (saved = kept()) => (saved.world ?? "dusk") !== "dusk" || (saved.accent ?? "world") !== "world" || (saved.chat ?? "match") !== "match";
  const sheet = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  const wear = () => sheet.replaceSync(look && !picked() ? look.css : "");
  Storage.prototype.getItem = function (key) {
    const saved = getItem.call(this, key);
    return key === KEY && this === localStorage && started && !picked() ? JSON.stringify({ ...read(saved), ...started }) : saved;
  };
  Storage.prototype.setItem = function (key, value) {
    if (key !== KEY || this !== localStorage) return setItem.call(this, key, value);
    const next = read(value) ?? {};
    // Cram saves all of its look with any part of it: what came from rika! is no choice of its own.
    if (started && Object.entries(started).every(([name, given]) => next[name] === given)) for (const name of CHOICE) delete next[name];
    setItem.call(this, key, JSON.stringify(next));
    wear();
  };
  wear();
  let again;
  /** Cram's canvases keep the colours they started in: a new theme starts Cram again, when it has settled and no typing would be lost. */
  function follow() {
    clearTimeout(again);
    if (picked() || JSON.stringify(look.cram) === JSON.stringify(started)) return;
    again = setTimeout(() => {
      const typed = [...document.querySelectorAll("input:not([type]), input[type=text], input[type=search], textarea, [contenteditable=true]")].some((field) => field.value || field.textContent);
      if (!typed) location.reload();
    }, 900);
  }

  // ── The place ───────────────────────────────────────────────────────────────
  const here = () => tell({ place: location.pathname + location.search + location.hash, title: document.title });
  for (const name of ["pushState", "replaceState"]) {
    const move = history[name];
    history[name] = function (...given) {
      move.apply(this, given);
      here();
    };
  }
  addEventListener("popstate", here);
  // A page names itself after it opened.
  new MutationObserver(here).observe(document.head, { childList: true, characterData: true, subtree: true });
  here();
  /** Through one of Cram's own links, which its router follows without loading the page again. */
  function go(place) {
    const link = document.createElement("a");
    link.href = place;
    (document.querySelector(".dx") ?? document.body).append(link);
    link.click();
    link.remove();
  }

  /** Files let go on the desktop app's window, which keeps them from the page they were let go on. */
  function drop({ files, x, y }) {
    const data = new DataTransfer();
    for (const file of files) data.items.add(file);
    const under = document.elementFromPoint(x, y) ?? document.body;
    for (const step of ["dragenter", "dragover", "drop"]) under.dispatchEvent(new DragEvent(step, { bubbles: true, cancelable: true, dataTransfer: data, clientX: x, clientY: y }));
  }

  addEventListener("message", (event) => {
    if (event.origin !== app || event.source !== window.parent) return;
    const asked = event.data?.rika;
    if (asked?.look) {
      look = asked.look;
      window.name = JSON.stringify(look);
      wear();
      follow();
    }
    if (typeof asked?.go === "string" && asked.go.startsWith("/")) go(asked.go);
    if (asked?.files) drop(asked);
  });

  // ── The keys ────────────────────────────────────────────────────────────────
  addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing || !look) return;
    const key = event.code === "Space" ? "Space" : event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const always = look.keys[`${event.ctrlKey || event.metaKey ? "Ctrl+" : ""}${event.altKey ? "Alt+" : ""}${event.shiftKey && key !== "?" ? "Shift+" : ""}${key}`];
    if (always === undefined || (!always && event.target.closest?.("input, textarea, select, [contenteditable]"))) return;
    const { ctrlKey, metaKey, shiftKey, altKey, code } = event;
    const give = () => tell({ key: { key: event.key, code, ctrlKey, metaKey, shiftKey, altKey } });
    // A key a page of Cram's may use too is rika!'s only when none of its listeners, which come after this one, took it.
    if (!always) return setTimeout(() => event.defaultPrevented || give());
    event.preventDefault();
    give();
  });
  // A press here is one outside of whatever rika! has open over the page.
  addEventListener("pointerdown", () => tell({ press: true }), { capture: true, passive: true });
})();
