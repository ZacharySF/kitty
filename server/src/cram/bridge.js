// The first script of every Cram page rika! shows as Study (server/src/cram adds it): it puts rika!'s look on Cram, tells
// rika!'s page (web/src/lib/Cram.svelte) where Cram is and what it calls that, and gives it the keys that are rika!'s. It talks to that page
// alone, and does nothing in a Cram opened by itself.
(() => {
  const app = "APP_ORIGIN";
  if (window.parent === window) return;
  const tell = (what) => window.parent.postMessage({ cram: what }, app);
  if (document.currentScript?.dataset.away !== undefined) return tell({ away: true });

  const read = (text) => { try { return JSON.parse(text) ?? null; } catch { return null; } };
  /** rika!'s look: `css` over Cram's variables, `own` how Cram writes the accent it has from rika!, `cram` the look its canvases are painted in, `keys` rika!'s own. The frame's name brings it. */
  let look = read(window.name);
  /** The look this page started in: Cram reads its own once. */
  const started = look?.cram;

  // ── The engine ──────────────────────────────────────────────────────────────
  // The desktop app's window is WebKit, which throws over a ResizeObserver box it does not know. Cram's course pages ask for
  // one (device-pixel-content-box, beside the content box) and would stop there: they get the box every engine has.
  const { observe } = ResizeObserver.prototype;
  ResizeObserver.prototype.observe = function (target, options) {
    try { observe.call(this, target, options); } catch { observe.call(this, target); }
  };

  // ── What Cram stores here ───────────────────────────────────────────────────
  // "Continue", open chats, read marks. A desktop web view holds what a page in a frame stores in memory only, so the door
  // keeps it in a file and gives it to each page. The newest counts, whole: that, or what is here.
  const SAVED = "rika.saved";
  const { getItem, setItem, removeItem, clear } = Storage.prototype;
  const given = read(document.currentScript.dataset.kept);
  if (given && given.at > Number(getItem.call(localStorage, SAVED))) {
    clear.call(localStorage);
    for (const [name, value] of Object.entries({ ...given.entries, [SAVED]: given.at })) setItem.call(localStorage, name, value);
  }
  let saving;
  function changed() {
    clearTimeout(saving);
    saving = setTimeout(save, 300);
  }
  function save(leaving = false) {
    clearTimeout(saving);
    saving = undefined;
    const at = Date.now();
    setItem.call(localStorage, SAVED, at);
    const { [SAVED]: _, ...entries } = { ...localStorage };
    fetch("/_rika/kept", { method: "PUT", body: JSON.stringify({ at, entries }), keepalive: leaving }).catch(() => { /* The next change brings it along. */ });
  }
  addEventListener("pagehide", () => { if (saving) save(true); });

  // ── The look ────────────────────────────────────────────────────────────────
  const KEY = "cram.look";
  const CHOICE = ["world", "accent", "accentHue", "chat", "chatHue"];
  const kept = () => read(getItem.call(localStorage, KEY)) ?? {};
  /** A look picked on Cram's own Look page stays: rika!'s steps aside until Reset there. */
  const picked = (saved = kept()) => (saved.world ?? "dusk") !== "dusk" || (saved.accent ?? "world") !== "world" || (saved.chat ?? "match") !== "match";
  /** Cram's name at the top of its first page. In Cram it leads nowhere; here it brings rika!'s bar, as the name of every page does. */
  const NAME = "h1.mark";
  const sheet = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  /** Marks Cram's root while the accent on it is rika!'s: a course can have one of its own. */
  let root;
  const mark = () => root?.toggleAttribute("data-rika", !!look && (root.getAttribute("style") ?? "").includes(look.own));
  new MutationObserver((_, waiting) => {
    root = document.querySelector(".dx.root");
    if (!root) return;
    waiting.disconnect();
    new MutationObserver(mark).observe(root, { attributeFilter: ["style"] });
    mark();
  }).observe(document, { childList: true, subtree: true });
  function wear() {
    sheet.replaceSync(`${NAME} { cursor: pointer; }${look && !picked() ? look.css : ""}`);
    mark();
  }
  Storage.prototype.getItem = function (key) {
    const saved = getItem.call(this, key);
    return key === KEY && this === localStorage && started && !picked() ? JSON.stringify({ ...read(saved), ...started }) : saved;
  };
  Storage.prototype.setItem = function (key, value) {
    if (key !== KEY || this !== localStorage) {
      setItem.call(this, key, value);
      if (this === localStorage) changed();
      return;
    }
    const next = read(value) ?? {};
    // Cram saves all of its look with any part of it: what came from rika! is no choice of its own. A Cram that does not
    // know the world it was given is in its first one.
    if (started && Object.entries(started).every(([name, mine]) => next[name] === mine || (name === "world" && next.world === "dusk"))) for (const name of CHOICE) delete next[name];
    setItem.call(this, key, JSON.stringify(next));
    changed();
    wear();
  };
  Storage.prototype.removeItem = function (key) {
    removeItem.call(this, key);
    if (this === localStorage) changed();
  };
  Storage.prototype.clear = function () {
    clear.call(this);
    if (this === localStorage) changed();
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
    const { ctrlKey, metaKey, shiftKey, altKey, code, repeat } = event;
    const give = () => tell({ key: { key: event.key, code, ctrlKey, metaKey, shiftKey, altKey, repeat } });
    // A key a page of Cram's may use too is rika!'s only when none of its listeners, which come after this one, took it.
    if (!always) return setTimeout(() => event.defaultPrevented || give());
    event.preventDefault();
    give();
  });
  // A press here is one outside of whatever rika! has open over the page; one on the name also sends the bar off, itself.
  const named = (event) => !!event.target.closest?.(NAME);
  addEventListener("pointerdown", (event) => { if (!named(event)) tell({ press: true }); }, { capture: true, passive: true });
  addEventListener("click", (event) => { if (named(event)) tell({ name: true }); });
})();
