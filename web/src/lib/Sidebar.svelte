<script lang="ts">
  import { onMount, tick, type Snippet } from "svelte";
  import BrandMark from "./BrandMark.svelte";
  import { caretIn } from "./caret";
  import Icon from "./Icon.svelte";
  import { nameToBar } from "./pageChange";
  import { FULLSCREEN_ATTRIBUTE } from "./panelFullscreen";
  import { onPageEdge } from "./notes/semester";
  import { still } from "./motion";
  import { landing, SETTINGS, type Place, type PlaceSection } from "./places";
  import type { AnyView } from "./workspace";

  /**
   * The app's one navigation: the line that opens the search, the next step, every place in four short groups, and Settings at
   * its foot. The page has the whole window; a short line at its left edge says where this is. It comes over the page when the
   * pointer reaches that edge (or leaves the window there), when the line or the page's name is pressed and when the keyboard
   * comes to it, and goes when nothing holds it any more. `[` stands it beside the page. A page with a list of its own
   * (usePageList) has it step back while it is open. On a phone it is a sheet behind the bar at the bottom. `marks` puts a dot
   * on a place that waits for you, with why, and `unread` one on the search, which lists what is new.
   */
  let { sections, current, list, held, marks, unread, onplace, onsearch, next }: {
    sections: PlaceSection[];
    /** The place on screen. */
    current: string | null;
    /** The list of its own the page has at the left. */
    list: "none" | "open" | "folded";
    /** Something of it is open or is being shown: it stays. */
    held: boolean;
    marks: Record<string, string>;
    /** How many things are new. */
    unread: number;
    /** A place was pressed: the word it says, if that is to go up to the page (pageChange.ts), and whether the bar stays. */
    onplace: (view: AnyView, newTab: boolean, word: Element | null, stays: boolean) => void;
    onsearch: () => void;
    next: Snippet;
  } = $props();

  const KEY = "rika.bar";
  /** How long it waits once the pointer has left it. */
  const LINGER = 300;
  /** How near the page's left side counts as its edge: 24 px from the window's, 14 where a list stands there. */
  const REACH = 16, REACH_LIST = 6;
  /** Without a move for this long, a pointer that flew has left. */
  const FLOWN = 60;
  /** No edge is this far in, whatever frame a theme draws around the window. */
  const FAR = 100;
  /** This long after the pen, what the desktop app's engine calls a mouse is still the pen (ink/nativePen.ts). */
  const PEN = 500;

  let side: HTMLElement;
  let width = $state(innerWidth);
  const phone = $derived(width <= 760);
  let pinned = $state((() => { try { return localStorage.getItem(KEY) === "beside"; } catch { return false; } })());
  /** `[` on a page with a list of its own: beside that page too, until it is left. */
  let here = $state(false);
  const own = $derived(list !== "none");
  const beside = $derived(!phone && (own ? here : pinned));
  /** Out over the page; on a phone, the sheet. */
  let out = $state(false);
  /** The pointer is over it, or left the window at its side. */
  let over = $state(false);
  /** The keyboard is in it. */
  let typed = $state(false);
  let dragging = $state(false);
  /** The page's name was pressed, which may stand beside it: it waits until the mouse was over it. */
  let called = $state(false);
  /** The page's name is in its row here. */
  let named = false;
  /** It goes for a place that was pressed: aside, as its word goes up. */
  let goes = $state(false);
  /** The pointer has been away from the edge since the bar was sent off: only going there again brings it back. */
  let armed = true;
  let near = false;
  /** Where the mouse was at its last move, and how far that went to the left. */
  let was = 0, wasY = 0;
  let pace = 0;
  /** It flies to the left and may be out of the window by now. */
  let flown: ReturnType<typeof setTimeout> | undefined;
  let pen = -Infinity;
  /** What had the keyboard before it came here, and the caret in its words. */
  let from: HTMLElement | null = null;
  let caret: (() => void) | null = null;
  /** The pointer is over a frame that reaches the edge: a page in a frame keeps its pointer to itself, so a strip stands before it. */
  let framed = $state(false);

  $effect.pre(() => {
    void [current, own];
    here = false;
  });
  $effect.pre(() => { if (beside) out = false; });
  $effect.pre(() => { if (held && !beside) out = true; });
  $effect(() => {
    if (!out || phone || over || typed || held || dragging || called) return;
    const timer = setTimeout(() => leave(), LINGER);
    return () => clearTimeout(timer);
  });

  function leave(back = false) {
    out = over = called = false;
    armed = !near;
    const words = caret;
    caret = null;
    if (!side.contains(document.activeElement)) return;
    if (!back || !from?.isConnected) return document.getElementById("main-content")?.focus({ preventScroll: true });
    from.focus({ preventScroll: true });
    // Nothing had it, and the body takes no focus: what is typed next is for the page.
    if (side.contains(document.activeElement)) return document.getElementById("main-content")?.focus({ preventScroll: true });
    words?.();
  }
  /** Puts it away for what was chosen in it; `back` gives the keyboard to what had it before. */
  export function close(back = false) {
    if (out || side.contains(document.activeElement)) leave(back);
  }
  /** The keyboard is about to come here. */
  function remember() {
    if (side.contains(document.activeElement)) return;
    from = document.activeElement as HTMLElement | null;
    caret = caretIn(from);
  }
  /** The page's name was pressed: brings it, or sends it off again. `byKey`, the keyboard comes to the place you are at. */
  export async function call(byKey: boolean) {
    if (out) return leave(true);
    remember();
    if (!beside) {
      out = called = true;
      if (!phone) { named = true; toBar(true); }
    }
    if (!byKey) return;
    await tick();
    (side.querySelector<HTMLElement>('[aria-current="page"]') ?? side.querySelector<HTMLElement>(".place"))?.focus();
  }
  const toBar = (come: boolean) => { const page = document.querySelector<HTMLElement>("#main-content > .view:not([hidden])"); if (page) nameToBar(page, side, side.offsetLeft, come); };
  $effect(() => { if (!out && named) { named = false; toBar(false); } });
  /** Stands it beside the page, or takes it away again. */
  export function toggle() {
    if (phone) return;
    pinned = here = !beside;
    try { localStorage.setItem(KEY, pinned ? "beside" : "away"); } catch { /* It still does so in this window. */ }
  }
  function press(event: MouseEvent, to: AnyView) {
    event.preventDefault();
    const word = phone ? null : (event.currentTarget as Element).querySelector(".label");
    if (word && out && !still()) {
      goes = true;
      setTimeout(() => (goes = false), 320);
    }
    close();
    onplace(to, event.ctrlKey || event.metaKey, word, beside);
  }

  const dialog = () => document.querySelector("dialog[open]") !== null;
  const mouse = (event: PointerEvent) => event.pointerType === "mouse" && performance.now() - pen > PEN;
  const reach = () => side.offsetLeft + (list === "open" ? REACH_LIST : REACH);
  /** The pointer is at the edge, by itself: the bar comes, unless the page is alone on the screen or a dialog stands before it. */
  function come() {
    // Above and below the line the edge of a drawing page brings his pages (notes/Edge.svelte).
    if (!armed || beside || document.documentElement.hasAttribute(FULLSCREEN_ATTRIBUTE) || dialog() || onPageEdge(was, wasY)) return;
    out = over = true;
  }
  function moved(event: PointerEvent) {
    if (event.pointerType === "pen") pen = performance.now();
    if (phone) return;
    const frame = event.target instanceof HTMLIFrameElement ? event.target : null;
    if (out) over = !frame && event.clientX < 2 * side.offsetLeft + side.offsetWidth;
    if (!mouse(event)) return;
    if (over) called = false;
    if (frame) framed = frame.getBoundingClientRect().left < reach();
    else if (framed && event.clientX > reach()) framed = false;
    // Two steps, each long enough to be out of the window with one more, and then none: the desktop app's engine does not
    // tell that the pointer has left.
    // As it leaves, the last place is told once more: that is no move.
    if (event.clientX !== was || event.clientY !== wasY) {
      clearTimeout(flown);
      const step = was - event.clientX, flies = step > event.clientX && pace > event.clientX;
      was = event.clientX;
      wasY = event.clientY;
      pace = step;
      near = was < FAR && was < reach();
      if (flies && was < FAR && !near && !event.buttons && !out) flown = setTimeout(() => { near = true; come(); }, FLOWN);
    }
    // A press that goes to the edge draws or marks there; let go, it brings nothing.
    if (!near) armed = true;
    else if (event.buttons) armed = false;
    else if (!out) come();
  }
  /** A window need not be flush with the screen's edge: leaving it on the left is reaching for the bar. */
  function left(event: PointerEvent) {
    if (phone) return;
    framed = false;
    if (event.clientX < reach()) { wasY = event.clientY; if (!event.buttons && mouse(event)) { near = true; if (out) over = true; else come(); } }
    else over = false;
  }
  function pressed(event: PointerEvent) {
    clearTimeout(flown);
    // The page's name sends it off itself.
    if (out && !phone && !side.contains(event.target as Node) && !(event.target as Element).closest("[data-calls-sidebar]") && !dialog()) leave();
  }
  function escape(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented || held || dialog() || !out) return;
    event.preventDefault();
    event.stopPropagation();
    leave(true);
  }
  onMount(() => {
    const drawn = () => { pen = performance.now(); };
    window.addEventListener("kitty:pen", drawn);
    document.documentElement.addEventListener("pointerleave", left);
    return () => {
      clearTimeout(flown);
      window.removeEventListener("kitty:pen", drawn);
      document.documentElement.removeEventListener("pointerleave", left);
    };
  });

  const PHONE = ["home", "calendar", "study", "rika"];
  const onPhone = $derived(sections.flatMap((section) => section.places).filter((place) => PHONE.includes(place.id)));
</script>

<svelte:window bind:innerWidth={width} onpointermovecapture={moved} onpointerovercapture={moved} onpointerdowncapture={pressed} onkeydowncapture={escape} onblur={() => (over = false)} />

{#if !phone && !beside}
  <button type="button" class="line" style:width={list === "open" ? "14px" : list === "folded" ? "var(--gap)" : undefined} hidden={out} tabindex="-1" aria-label="Sidebar" onclick={() => { out = over = true; }}></button>
  {#if framed && !out}<div class="rim" style:width={`${reach()}px`}></div>{/if}
{/if}
<!-- svelte-ignore a11y_no_noninteractive_element_interactions (only holds it out while the keyboard or a drag is in it) -->
<aside bind:this={side} class="side pane" class:beside class:out class:goes aria-label="Sidebar"
  onpointerdowncapture={remember}
  onfocusin={(event) => {
    if (event.relatedTarget !== from && !side.contains(event.relatedTarget as Node | null)) { from = event.relatedTarget as HTMLElement | null; caret = null; }
    typed = (event.target as Element).matches(":focus-visible");
    if (!beside && !phone) out = true;
  }}
  onfocusout={(event) => { if (document.hasFocus() && !side.contains(event.relatedTarget as Node | null)) typed = false; }}
  ondragstart={() => (dragging = true)} ondragend={() => (dragging = false)}>
  <button type="button" class="find" aria-label="Search" aria-describedby={unread ? "search-news" : undefined} title="Ctrl K" onclick={onsearch}>
    <span class="cat"><BrandMark size={22} /></span><span class="label">Search</span>
    {#if unread}<i class="waits"></i><span class="sr-only" id="search-news">{unread} new</span>{/if}
  </button>
  {@render next()}
  <nav class="places" aria-label="Places">
    {#each sections as section (section.label)}
      <div class="group" role={section.label ? "group" : undefined} aria-label={section.label || undefined}>
        {#each section.places as place (place.id)}{@render row(place)}{/each}
      </div>
    {/each}
  </nav>
  {@render row(SETTINGS)}
</aside>

{#snippet row(place: Place)}
  <a class="place choice" href={`#${landing(place)}`} aria-current={place.id === current ? "page" : undefined} data-place={place.id}
    aria-label={marks[place.id] ? `${place.label}, ${marks[place.id]}` : undefined} title={marks[place.id]} onclick={(event) => press(event, landing(place))}>
    <Icon name={place.icon} size={17} /><span class="label">{place.label}</span>{#if marks[place.id]}<i class="waits" aria-hidden="true"></i>{/if}
  </a>
{/snippet}

{#if phone}
  <nav class="phone-bar" aria-label="Main">
    {#each onPhone as place (place.id)}
      <a class="choice" href={`#${landing(place)}`} aria-current={place.id === current && !out ? "page" : undefined} onclick={(event) => press(event, landing(place))}><Icon name={place.icon} size={20} />{place.label}</a>
    {/each}
    <button type="button" class="choice" aria-expanded={out} onclick={() => (out = !out)}><Icon name="menu" size={20} />More</button>
  </nav>
{/if}

<style>
  /* It lies on the page's left part, in the same cell of the window (App.svelte); beside the page, that steps aside. */
  .side {
    z-index: 55;
    grid-area: 1 / 1;
    justify-self: start;
    display: flex;
    flex-direction: column;
    width: 236px;
    min-height: 0;
    padding: 10px 8px 8px;
    translate: calc(-100% - 2 * var(--gap));
    opacity: 0;
    pointer-events: none;
    /* Away it is still there for the Tab key, so it is only out of sight. */
    transition: translate 140ms ease-in, opacity 0s 140ms;
  }
  .side:is(.beside, .out) {
    translate: none;
    opacity: 1;
    pointer-events: auto;
    transition: translate 140ms ease-out;
  }
  .side.goes:not(.out, .beside) {
    translate: -40px;
    transition: translate 320ms cubic-bezier(0.33, 1, 0.68, 1), opacity 160ms linear;
  }
  .side.out {
    box-shadow: 0 18px 60px color-mix(in srgb, var(--shadow-tint) 40%, transparent);
  }
  /* Glass over a page has to hold back more of it than glass over the backdrop. In a see-through window (styles.css) the
     blurred page is see-through too and lies over the sharp one: its own shadow, twice, closes it. */
  :global(:root[data-theme-surface="glass"]) .side.out::before {
    background: linear-gradient(165deg, color-mix(in srgb, var(--ink) 5%, transparent), transparent 46%), color-mix(in srgb, var(--solid-panel) 84%, transparent);
    --closed: drop-shadow(0 0 var(--solid-void));
    backdrop-filter: blur(24px) saturate(140%) var(--closed) var(--closed);
    -webkit-backdrop-filter: blur(24px) saturate(140%) var(--closed) var(--closed);
  }
  .line,
  .rim {
    z-index: 54;
    grid-area: 1 / 1;
    justify-self: start;
    margin-left: calc(-1 * var(--gap));
    background: none;
  }
  /* Room for a pen to hit it, but little over the rows of a list and none over a drawing. */
  .line {
    position: relative;
    align-self: center;
    width: 20px;
    height: 120px;
    padding: 0;
  }
  .line::before {
    content: "";
    position: absolute;
    top: calc(50% - 13px);
    left: 3px;
    width: 2px;
    height: 26px;
    background: var(--subtle);
    transition: background-color 140ms;
  }
  .line:hover::before {
    background: var(--ink);
  }
  .find {
    display: flex;
    align-items: center;
    flex: none;
    gap: 9px;
    height: 34px;
    padding: 0 10px 0 5px;
    border-radius: min(9px, var(--r-panel));
    background: color-mix(in srgb, var(--ink) 9%, transparent);
    color: var(--subtle);
    font: 400 var(--fs-control) / 1 var(--font-ui);
    text-align: left;
  }
  .find:hover {
    color: var(--ink);
  }
  .cat {
    display: grid;
    place-items: center;
    flex: none;
    width: 24px;
    height: 24px;
    color: var(--solid-void);
  }
  .places {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 18px;
    min-height: 0;
    margin-block: 14px 8px;
    overflow: hidden auto;
    scrollbar-width: none;
  }
  .group {
    display: grid;
    gap: 1px;
  }
  .place {
    position: relative;
    display: flex;
    align-items: center;
    flex: none;
    gap: 11px;
    min-height: 34px;
    padding: 0 10px;
    border-radius: var(--r-control);
    background: none;
    color: var(--muted);
    font: 500 var(--fs-control) / 1 var(--font-ui);
    text-align: left;
    text-decoration: none;
    white-space: nowrap;
  }
  .place:hover {
    color: var(--ink);
  }
  .place:focus-visible {
    outline-offset: -2px;
  }
  .label {
    flex: 1;
    overflow: hidden;
    /* Room for the tails of "Study" and "Applications" inside the cut. */
    line-height: 1.3;
    text-overflow: ellipsis;
  }

  @media (max-width: 760px) {
    .side {
      position: fixed;
      inset: var(--gap) var(--gap) calc(64px + env(safe-area-inset-bottom));
      z-index: 36;
      width: auto;
      translate: none;
      visibility: hidden;
      transition: opacity var(--motion-ms, 140ms) ease;
    }
    .side.side::before {
      background: var(--solid-panel);
    }
    .side.out {
      visibility: visible;
    }
    .side .place {
      min-height: 42px;
    }
    .phone-bar {
      display: flex;
      grid-column: 1 / -1;
      grid-row: 2;
      z-index: 37;
      margin: 0 calc(var(--gap) * -1) calc(var(--gap) * -1);
      padding: 0 4px env(safe-area-inset-bottom);
      border-top: 1px solid var(--hairline);
      background: color-mix(in srgb, var(--solid-panel) 94%, transparent);
    }
    .phone-bar > * {
      display: grid;
      flex: 1;
      justify-items: center;
      align-content: center;
      gap: 4px;
      min-height: 56px;
      padding: 0;
      background: none;
      color: var(--muted);
      font: 500 var(--fs-chrome) / 1 var(--font-ui);
      text-decoration: none;
    }
    .phone-bar > :is([aria-current="page"], [aria-expanded="true"]) {
      color: var(--ink);
    }
  }
</style>
