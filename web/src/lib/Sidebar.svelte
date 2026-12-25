<script lang="ts">
  import type { Snippet } from "svelte";
  import BrandMark from "./BrandMark.svelte";
  import Icon from "./Icon.svelte";
  import { landing, type Place, type PlaceSection } from "./places";
  import type { AnyView } from "./workspace";

  /**
   * The app's one navigation: the logo (Home) with the open tabs, search, notifications and Settings, the next step, then
   * every place in four short sections. `[` or the row at its foot folds it to icons, which it also does by itself in a
   * narrow window; on a phone it is a sheet behind the bar at the bottom. `marks` puts a dot on a place that waits
   * for you, with why.
   */
  let { sections, current, view, marks, unread, onplace, onsearch, onnotices, onsettings, tabs, next, notices }: {
    sections: PlaceSection[];
    /** The place on screen. */
    current: string | null;
    view: AnyView;
    marks: Record<string, string>;
    unread: number;
    onplace: (view: AnyView, newTab: boolean) => void;
    onsearch: () => void;
    /** Opens the notification centre; absent when nothing sends any. */
    onnotices?: () => void;
    onsettings: () => void;
    /** The open tabs, beside the logo. */
    tabs: Snippet;
    next: Snippet<[boolean]>;
    notices: Snippet;
  } = $props();

  const KEY = "rika.sidebar";
  const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  let pick = $state(saved());
  let width = $state(innerWidth);
  /** On a phone: the sheet is out. */
  let sheet = $state(false);
  const phone = $derived(width <= 760);
  const folded = $derived(!phone && (pick === "folded" || (pick !== "open" && width <= 1080)));
  $effect(() => {
    void view;
    sheet = false;
  });
  /** Puts the phone's sheet away, for what was chosen in it. */
  export function close() {
    sheet = false;
  }

  export function toggle() {
    pick = folded ? "open" : "folded";
    try { localStorage.setItem(KEY, pick); } catch { /* It still folds in this window. */ }
  }
  function press(event: MouseEvent, to: AnyView) {
    event.preventDefault();
    close();
    onplace(to, event.ctrlKey || event.metaKey);
  }
  const PHONE = ["home", "calendar", "study", "rika"];
  const onPhone = $derived(sections.flatMap((section) => section.places).filter((place) => PHONE.includes(place.id)));
</script>

<svelte:window bind:innerWidth={width} onkeydown={(event) => { if (event.key === "Escape" && sheet && !event.defaultPrevented) sheet = false; }} />

{#snippet row(place: Place)}
  <a class="place choice" href={`#${landing(place)}`} aria-current={place.id === current ? "page" : undefined} data-place={place.id}
    aria-label={marks[place.id] ? `${place.label}, ${marks[place.id]}` : undefined} title={marks[place.id] ?? (folded ? place.label : undefined)} onclick={(event) => press(event, landing(place))}>
    <Icon name={place.icon} size={17} /><span class="label">{place.label}</span>{#if marks[place.id]}<i class="mark" aria-hidden="true"></i>{/if}
  </a>
{/snippet}

<aside class="side pane" class:folded class:sheet aria-label="Sidebar">
  <div class="head">
    <div class="brand">
      <a class="wordmark" href="#today" aria-label="rika! home" title="Home" onclick={(event) => press(event, "today")}>
        <span class="brand-mark"><BrandMark size={24} /></span>
        {#if !folded}<span class="word" aria-hidden="true">rika<span class="brand-dot">!</span></span>{/if}
      </a>
      {@render tabs()}
    </div>
    <div class="tools">
      <button type="button" class="icon-button" aria-label="Search" title="Search · Ctrl K" onclick={() => { close(); onsearch(); }}><Icon name="search" size={17} /></button>
      {#if onnotices}<button type="button" class="icon-button" data-notification-anchor aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} title="Notifications" onclick={() => { close(); onnotices(); }}><Icon name="bell" size={17} />{#if unread}<i class="mark" aria-hidden="true"></i>{/if}</button>{/if}
      <button type="button" class="icon-button" aria-label="Settings" title="Settings" aria-current={view === "settings" ? "page" : undefined} onclick={() => { close(); onsettings(); }}><Icon name="settings" size={17} /></button>
    </div>
  </div>
  <div class="up">{@render next(folded)}</div>
  <nav class="places" aria-label="Places">
    {#each sections as section (section.label)}
      <div class="group" role={section.label ? "group" : undefined} aria-label={section.label || undefined}>
        {#if section.label}<span class="group-label" aria-hidden="true">{section.label}</span>{/if}
        {#each section.places as place (place.id)}{@render row(place)}{/each}
      </div>
    {/each}
  </nav>
  {#if !phone}
    <button type="button" class="place choice fold" aria-expanded={!folded} aria-label={folded ? "Expand the sidebar" : "Collapse the sidebar"} title={folded ? "Expand · [" : undefined} onclick={toggle}>
      <Icon name={folded ? "sidebar-open" : "sidebar-close"} size={17} /><span class="label">Collapse</span><kbd>[</kbd>
    </button>
  {/if}
  {#if !phone}{@render notices()}{/if}
</aside>

{#if phone}
  {@render notices()}
  <nav class="phone-bar" aria-label="Main">
    {#each onPhone as place (place.id)}
      <a class="choice" href={`#${landing(place)}`} aria-current={place.id === current && !sheet ? "page" : undefined} onclick={(event) => press(event, landing(place))}><Icon name={place.icon} size={20} />{place.label}</a>
    {/each}
    <button type="button" class="choice" aria-expanded={sheet} onclick={() => (sheet = !sheet)}><Icon name="menu" size={20} />More</button>
  </nav>
{/if}

<style>
  .side {
    z-index: 3;
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 236px;
    min-height: 0;
    padding: 10px 8px 8px;
  }
  .head,
  .brand,
  .tools {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .head {
    justify-content: space-between;
    min-height: 34px;
  }
  .wordmark {
    display: flex;
    align-items: center;
    gap: 9px;
    height: 34px;
    padding: 0 8px 0 5px;
    border-radius: var(--r-control);
    color: var(--ink);
    font: 600 20px/1 var(--font-wordmark);
    text-decoration: none;
  }
  .wordmark:hover {
    background: var(--wash);
  }
  .brand-mark {
    display: grid;
    place-items: center;
    color: var(--solid-void);
  }
  .brand-dot {
    color: var(--accent);
  }
  .icon-button {
    position: relative;
    width: 30px;
    height: 30px;
  }
  .icon-button[aria-current="page"] {
    background: var(--wash);
    color: var(--ink);
  }
  .up {
    display: grid;
    gap: 4px;
  }
  .up:empty {
    display: none;
  }
  .places {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 14px;
    min-height: 0;
    overflow: hidden auto;
    scrollbar-width: none;
  }
  .group {
    display: grid;
    gap: 1px;
  }
  .group-label {
    padding: 0 10px 4px;
    color: var(--subtle);
    font: 500 var(--fs-chrome) / 1.4 var(--font-ui);
  }
  .place {
    position: relative;
    display: flex;
    align-items: center;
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
  /* Something here waits for you. */
  .mark {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: min(2px, var(--r-panel));
    background: var(--accent);
  }
  .icon-button .mark {
    position: absolute;
    top: 5px;
    right: 5px;
  }
  .fold {
    flex: none;
  }
  .fold kbd {
    opacity: 0;
  }
  .fold:is(:hover, :focus-visible) kbd {
    opacity: 1;
  }

  .folded {
    width: 56px;
  }
  .folded :is(.head, .brand, .tools) {
    flex-direction: column;
  }
  .folded .wordmark {
    padding: 0 5px;
  }
  .folded .head {
    gap: 8px;
  }
  .folded .places {
    gap: 8px;
  }
  .folded .group + .group {
    padding-top: 8px;
    border-top: 1px solid var(--hairline);
  }
  .folded .place {
    justify-content: center;
    padding: 0;
  }
  .folded .place .mark {
    position: absolute;
    top: 6px;
    right: 8px;
  }
  .folded :is(.label, .group-label, .fold kbd) {
    display: none;
  }

  @media (max-width: 760px) {
    .side {
      position: fixed;
      inset: var(--gap) var(--gap) calc(64px + env(safe-area-inset-bottom));
      z-index: 36;
      width: auto;
      visibility: hidden;
      opacity: 0;
      transition: opacity var(--motion-ms, 140ms) ease;
    }
    .side::before {
      background: var(--solid-panel);
    }
    .side.sheet {
      visibility: visible;
      opacity: 1;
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
