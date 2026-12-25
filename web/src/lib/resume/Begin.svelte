<script lang="ts">
  import { tell } from "./api";
  import type { Desk } from "./desk.svelte";
  import { read64 } from "./files";

  /** The first resume: from a file the person already has, or an empty page with their name on it. */
  let { desk }: { desk: Desk } = $props();
  let busy = $state(false);
  let over = $state(false);
  let name = $state("");
  let problem = $state("");

  async function begin(body: object) {
    busy = true;
    problem = "";
    try {
      const { id } = await tell<{ id: string }>("start", body);
      await desk.refresh();
      await desk.open(id);
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    } finally {
      busy = false;
    }
  }
  async function take(file: File | undefined) {
    if (file) await begin({ title: "Resume", name: file.name, data: await read64(file) });
  }
  function drop(event: DragEvent) {
    event.preventDefault();
    over = false;
    void take(event.dataTransfer?.files[0]);
  }
</script>

<div class="begin">
  <label class="file slab" class:over ondragover={(event) => { event.preventDefault(); over = true; }} ondragleave={() => (over = false)} ondrop={drop}>
    <input type="file" accept=".pdf,.docx,.txt,.md" disabled={busy} onchange={(event) => void take(event.currentTarget.files?.[0])} />
    <b>Start with your resume</b><small>PDF, Word or text. It stays on this computer.</small><span class="button big primary">{busy ? "Reading it…" : "Choose a file"}</span>
  </label>
  <form class="empty" onsubmit={(event) => { event.preventDefault(); void begin({ title: "Resume", person: name.trim() }); }}>
    <input type="text" aria-label="Your name" placeholder="Or start empty: your name" bind:value={name} disabled={busy} /><button type="submit" class="button big" disabled={busy || !name.trim()}>Start</button>
  </form>
  {#if problem}<p role="alert">{problem}</p>{/if}
</div>

<style>
  .begin {
    display: grid;
    align-content: center;
    gap: 14px;
    width: min(480px, 100% - 28px);
    min-height: 100%;
    margin: auto;
    padding: 40px 0;
  }
  .file {
    position: relative;
    display: grid;
    justify-items: center;
    gap: 6px;
    padding: 48px 20px 40px;
    text-align: center;
  }
  .file.over {
    background: var(--chosen);
  }
  .file:focus-within {
    outline: 2px solid var(--focus-ring-color, var(--accent));
    outline-offset: 2px;
  }
  .file input {
    position: absolute;
    inset: 0;
    z-index: 1;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
  }
  b {
    font-size: 21px;
    font-weight: 650;
  }
  small {
    color: var(--muted);
    font-size: inherit;
  }
  .file .button {
    margin-top: 16px;
  }
  .empty {
    display: flex;
    gap: 8px;
  }
  :global(:root body) .empty input {
    flex: 1;
    min-width: 0;
    height: 42px;
    border-color: transparent;
    border-radius: min(11px, var(--r-card));
    background: var(--wash);
    font-size: inherit;
  }
  p {
    margin: 0;
    color: var(--error);
  }
</style>
