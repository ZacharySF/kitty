<script lang="ts" module>
  /** Where Cram was when Study was last on screen: it opens there again while this window lives. */
  let place = "/";
</script>

<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "./api";
  import type { CramState } from "./cram/courses";
  import { cramLook, wornTheme } from "./cram/look";
  import { onFiles } from "./dragged";
  import EmptyState from "./EmptyState.svelte";
  import Loader from "./Loader.svelte";
  import { useFocus } from "./rika/focus.svelte";
  import { THEME_EVENT } from "./themes";
  import { usePageList, useWorkspaceContext } from "./workspaceContext.svelte";

  /**
   * Study: Cram, the user's own study app, over the whole page. rika! shows the Cram that runs on this computer through
   * rika-server's door (server/src/cram) and starts it when none does. The script Cram's pages begin with there
   * (bridge.js) wears rika!'s look, says where Cram is and hands back rika!'s own keys; both sides speak to each other's
   * exact address only.
   */
  /** `problem`: why the last start came to nothing. */
  type State = { state: CramState; url: string | null; problem: string | null };
  type Said = { place?: string; title?: string; away?: true; press?: true; name?: true; key?: KeyboardEventInit };
  const RELEASES = "https://github.com/nunera/cram/releases/latest";

  const pane = useWorkspaceContext();
  let url = $state<string | null>(null);
  let phase = $state<"opening" | Exclude<CramState, "starting">>("opening");
  // Cram has a bar of its own.
  usePageList(() => phase === "opening" || phase === "running" ? { label: "courses" } : null);
  let problem = $state("");
  /** The names of files that were let go here and are too large for it. */
  let large = $state("");
  let frame = $state<HTMLIFrameElement>();
  /** Counts the frames opened, each on the place and in the look of its moment. */
  let opened = $state({ count: 0, at: "/", look: "" });
  /** The frame has shown a page of Cram's since it was opened. */
  let shown = false;
  /** Study was left. */
  let left = false;
  /** What Cram calls its page while that is a course's, for Rika. */
  let course = $state("");
  useFocus(() => (course ? { kind: "course", title: course } : null));

  async function open() {
    if (phase !== "missing") phase = "opening";
    problem = "";
    try {
      let cram = await api<State>("/cram");
      if (cram.state === "stopped") cram = await api<State>("/cram/start", {});
      // It starts in the background, asked by this window or another.
      for (; cram.state === "starting"; cram = await api<State>("/cram")) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        if (left) return;
      }
      url = cram.url;
      shown = false;
      if (cram.state === "running") opened = { count: opened.count + 1, at: asked() ?? place, look: JSON.stringify(cramLook(wornTheme())) };
      phase = cram.state === "running" && !url ? "missing" : cram.state;
      problem = cram.problem ?? "";
    } catch (cause) {
      phase = "stopped";
      problem = (cause as Error).message;
    }
  }
  /** The place a link names (`#study/c/12`), taken off the address so that it is followed once. */
  function asked(): string | null {
    const named = /^#study(\/.+)$/.exec(window.location.hash)?.[1] ?? null;
    if (named) window.history.replaceState(window.history.state, "", "#study");
    return named;
  }
  const tell = (what: Record<string, unknown>) => { if (url) frame?.contentWindow?.postMessage({ rika: what }, url); };

  function heard(event: MessageEvent) {
    if (event.origin !== url || event.source !== frame?.contentWindow) return;
    const said = (event.data as { cram?: Said }).cram;
    if (said?.place) {
      place = said.place;
      shown = true;
      course = place.startsWith("/c/") ? (said.title ?? "").replace(/ · CRAM$/, "") : "";
    }
    // It went away behind its page: started again, unless that is all it ever says.
    if (said?.away && shown) void open();
    else if (said?.away) phase = "stopped";
    // To whatever is open over the page, a press in the frame is one outside it.
    if (said?.press) frame?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    if (said?.name) pane.callSidebar(false);
    if (said?.key) document.body.dispatchEvent(new KeyboardEvent("keydown", { ...said.key, bubbles: true, cancelable: true }));
  }

  onMount(() => {
    void open();
    const follow = () => {
      if (!pane.active || phase !== "running") return;
      const named = asked();
      if (named) tell({ go: named });
    };
    const look = () => tell({ look: cramLook(wornTheme()) });
    // Installed or opened by hand meanwhile.
    const back = () => { if (phase === "missing" || (phase === "stopped" && !problem)) void open(); };
    const files = onFiles((given, at, tooLarge) => {
      if (!pane.active || !frame || !at) return;
      const box = frame.getBoundingClientRect();
      if (given.length) tell({ files: given, x: at.clientX - box.left, y: at.clientY - box.top });
      large = tooLarge.join(", ");
    });
    window.addEventListener("message", heard);
    window.addEventListener("hashchange", follow);
    window.addEventListener(THEME_EVENT, look);
    window.addEventListener("focus", back);
    return () => {
      left = true;
      files();
      window.removeEventListener("message", heard);
      window.removeEventListener("hashchange", follow);
      window.removeEventListener(THEME_EVENT, look);
      window.removeEventListener("focus", back);
    };
  });
</script>

{#if phase === "running"}
  {#key opened.count}
    <iframe bind:this={frame} title="Cram" src={`${url}${opened.at}`} name={opened.look} data-fills-window
      sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox"
      allow="microphone; clipboard-read; clipboard-write; fullscreen; autoplay"></iframe>
  {/key}
  {#if large}
    <p role="alert"><span>Too large to drop here (over 64 MB): {large}. Choose it in Cram instead.</span><button type="button" class="button" onclick={() => (large = "")}>Dismiss</button></p>
  {/if}
{:else}
  <section class="pane" data-fills-window aria-label="Study">
    {#if phase === "opening"}<Loader kind="view" label="Opening Cram…" />
    {:else if phase === "missing"}
      <EmptyState title="Study is Cram">
        <p>Your classes turned into courses, with exams, reviews and a tutor. It is an app of its own: once it is on this computer, it opens here.</p>
        {#snippet actions()}<a class="button primary" href={RELEASES} target="_blank" rel="noopener noreferrer">Get Cram</a>{/snippet}
      </EmptyState>
    {:else}
      <EmptyState title="Cram is not running">
        {#if problem}<p role="alert">{problem}</p>{/if}
        {#snippet actions()}<button type="button" class="button primary" onclick={open}>Start Cram</button>{/snippet}
      </EmptyState>
    {/if}
  </section>
{/if}

<style>
  iframe {
    width: 100%;
    height: 100%;
    border: 0;
    background: var(--solid-void);
  }
  /* Where the theme's art shows behind every page Cram has no ground (cram/look.ts), but what the theme lays over it. */
  :global(:root[data-theme-through]:not([data-panel-fullscreen])) iframe {
    background: var(--study-fill, transparent);
  }
  section {
    display: grid;
    place-items: center;
  }
  p[role="alert"]:has(button) {
    position: absolute;
    bottom: 20px;
    left: 50%;
    display: flex;
    align-items: center;
    gap: 14px;
    width: max-content;
    max-width: calc(100% - 40px);
    margin: 0;
    padding: 8px 8px 8px 16px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-panel);
    background: var(--solid-raised);
    translate: -50% 0;
  }
</style>
