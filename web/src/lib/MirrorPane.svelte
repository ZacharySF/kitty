<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "./Icon.svelte";
  import { apiObjectUrl, safeUrl } from "./api";
  import { age, imageUrl, paragraphs, type Mirror } from "./mirror";
  import { followMirrors, mirrors } from "./mirrorStore.svelte";

  // The Mirror pane beside a note : the tab the rika! browser
  // extension mirrors, with its latest screenshot, title, URL and readable text. Quoting a
  // passage (a paragraph's Quote button, text selected here, or the selection made in
  // the browser) puts it into the open note.
  let { onquote, onclose }: { onquote: (passage: string, mirror: Mirror) => void; onclose: () => void } = $props();

  const SHOWN = 200;
  let chosen = $state<string | null>(null);
  let all = $state(false);
  let now = $state(Date.now());
  let picked = $state<{ text: string; x: number; y: number } | null>(null);
  let announcement = $state("");
  let reader = $state<HTMLElement>();

  const current = $derived(mirrors.list.find((item) => item.id === chosen) ?? mirrors.list[0] ?? null);
  const currentId = $derived(current?.id ?? null);
  const parts = $derived(current ? paragraphs(current.text) : []);
  const host = $derived.by(() => { try { return current ? new URL(current.url).host : ""; } catch { return ""; } });
  const shotPath = $derived(current ? imageUrl(current) : null);
  /** The screenshot as an object URL: an <img> cannot carry the UI secret's header. */
  let shot = $state<string | null>(null);
  $effect(() => {
    const path = shotPath;
    if (!path) { shot = null; return; }
    let done = false, made: string | null = null;
    apiObjectUrl(path.slice("/api".length)).then(
      (url) => { if (done) URL.revokeObjectURL(url); else shot = made = url; },
      () => { if (!done) shot = null; },
    );
    return () => { done = true; if (made) URL.revokeObjectURL(made); };
  });

  onMount(() => {
    followMirrors();
    const timer = setInterval(() => { now = Date.now(); }, 5000);
    return () => clearInterval(timer);
  });

  $effect(() => {
    void currentId;
    all = false;
    picked = null;
  });

  function quote(passage: string) {
    if (!current || !passage.trim()) return;
    onquote(passage, current);
    picked = null;
    window.getSelection()?.removeAllRanges();
    announcement = "Quoted into the note";
  }

  // Text selected inside the readable text offers a Quote button beside it.
  function pick() {
    const selection = window.getSelection();
    const text = selection?.toString().trim() ?? "";
    if (!selection || !text || !reader || selection.rangeCount === 0 || !reader.contains(selection.getRangeAt(0).commonAncestorContainer)) {
      picked = null;
      return;
    }
    const box = selection.getRangeAt(0).getBoundingClientRect();
    const frame = reader.getBoundingClientRect();
    picked = { text, x: Math.max(0, box.left - frame.left), y: box.bottom - frame.top + reader.scrollTop + 4 };
  }
</script>

<aside class="mirror" aria-label="Mirror">
  <header>
    <h3>Browser mirror</h3>
    <button class="icon-button" onclick={onclose} aria-label="Close the mirror" title="Close"><Icon name="close" size={14} /></button>
  </header>
  <p class="sr-only" aria-live="polite">{announcement}</p>
  {#if mirrors.error}<p role="alert">{mirrors.error}</p>{/if}
  {#if mirrors.list.length > 1}
    <div class="tabs" role="group" aria-label="Mirrored tabs">
      {#each mirrors.list as item (item.id)}
        <button aria-pressed={item.id === current?.id} onclick={() => { chosen = item.id; }} title={item.url}>{item.title}</button>
      {/each}
    </div>
  {/if}
  {#if current}
    <div class="source">
      {#if safeUrl(current.url)}
        <a class="title" href={safeUrl(current.url)} target="_blank" rel="noopener noreferrer">{current.title}</a>
      {:else}<strong class="title">{current.title}</strong>{/if}
      <small>{host}, {age(current.at, now)}</small>
    </div>
    {#if shot}
      <img class="shot" src={shot} alt={`Screenshot of ${current.title}`} width={current.image?.width} height={current.image?.height} />
    {/if}
    {#if current.selection}
      <section class="selection" aria-label="Selected in the browser">
        <blockquote>{current.selection}</blockquote>
        <button class="text-button" onclick={() => quote(current.selection)}>Quote the browser selection</button>
      </section>
    {/if}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="reader" bind:this={reader} onmouseup={pick} onkeyup={pick} aria-label="Readable text">
      {#each all ? parts : parts.slice(0, SHOWN) as part, index (index)}
        <div class="passage">
          <p>{part}</p>
          <button class="text-button quote" aria-label={`Quote passage ${index + 1}`} onclick={() => quote(part)}>Quote</button>
        </div>
      {:else}
        <p class="muted">No readable text on this page.</p>
      {/each}
      {#if !all && parts.length > SHOWN}
        <button class="text-button" onclick={() => { all = true; }}>Show all</button>
      {/if}
      {#if picked}
        <button class="button picked" style:left={`${picked.x}px`} style:top={`${picked.y}px`} onmousedown={(event) => event.preventDefault()}
          onclick={() => picked && quote(picked.text)}>Quote selection</button>
      {/if}
    </div>
  {:else}
    <p class="muted">Turn on “Mirror this tab” in the rika! browser extension.</p>
  {/if}
</aside>

<style>
  .mirror { display: flex; flex: none; flex-direction: column; gap: 12px; width: 380px; padding: 12px 18px 18px; overflow: auto; border-left: 1px solid var(--hairline); }
  header { display: flex; align-items: center; justify-content: space-between; margin-right: -8px; }
  h3, p { margin: 0; }
  .tabs { display: flex; flex-wrap: wrap; gap: 4px; }
  .tabs button { max-width: 160px; padding: 5px 8px; overflow: hidden; border-radius: var(--r-item); background: none; color: var(--muted); font-size: var(--fs-label); text-overflow: ellipsis; white-space: nowrap; }
  .tabs button:is(:hover, [aria-pressed="true"]) { background: var(--wash); color: var(--ink); }
  .source { display: grid; gap: 3px; }
  .title { font-weight: 500; overflow-wrap: anywhere; }
  .source small { color: var(--muted); font-size: var(--fs-label); }
  .shot { width: 100%; height: auto; border: 1px solid var(--hairline); border-radius: var(--r-field); }
  .selection { padding-block: 10px 4px; border-block: 1px solid var(--hairline); }
  .selection blockquote { margin: 0; white-space: pre-wrap; }
  .reader { position: relative; line-height: 1.6; }
  .passage { position: relative; padding: 8px 0; border-bottom: 1px solid var(--hairline); }
  .passage p { white-space: pre-wrap; overflow-wrap: anywhere; }
  .quote { position: absolute; top: 4px; right: 0; padding: 0 8px; border-radius: var(--r-item); background: var(--solid-raised); opacity: 0; }
  .passage:is(:hover, :focus-within) .quote { opacity: 1; }
  @media (hover: none) { .quote { opacity: 1; } }
  .picked { position: absolute; z-index: 2; background: var(--solid-raised); }
  @media (max-width: 760px) { .mirror { position: absolute; inset: 0; z-index: 4; width: auto; border-left: 0; background: var(--solid-panel); } }
</style>
