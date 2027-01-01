<script lang="ts">
  import { api, openApi } from "../api";
  import Select from "../ui/Select.svelte";
  import { pdfPath, tell } from "./api";
  import type { Desk } from "./desk.svelte";
  import { read64 } from "./files";
  import { titled } from "./parts";
  import type { Doc, Start, Track } from "./types";

  /** The finished PDFs: which one each kind of job is sent, how often each went out, and where the resumes themselves are kept. */
  let { desk, doc, alone }: { desk: Desk; doc: Doc; alone: boolean } = $props();
  const start = $derived(desk.start!);
  const own = $derived(start.pdfs.filter((one) => !Object.values(start.filed).includes(one.id)));
  /** Resumes by their file, other PDFs by their number: a resume that has no PDF yet gets one when it is chosen. */
  const options = $derived([...start.versions.map((one) => ({ value: one.id, label: one.title })), ...own.map((one) => ({ value: String(one.id), label: one.label }))]);
  const chosen = (track: Track) => Object.entries(start.filed).find(([, id]) => id === track.resume)?.[0] ?? (track.resume === null ? "" : String(track.resume));
  let folder = $state<string | null>(null);

  const again = async (work: () => Promise<Partial<Start> | void>) => {
    try {
      desk.start = { ...desk.start!, ...(await work()) };
    } catch (error) {
      desk.warn(error);
    }
  };
  const use = (track: string, value: string) => again(async () => {
    let resume = start.filed[value] ?? Number(value);
    if (value.endsWith(".yaml") && !(value in start.filed)) {
      await desk.change("save", { ids: [value] });
      const { filed, pdfs } = await api<Start>("/resume");
      desk.start = { ...desk.start!, filed, pdfs };
      resume = filed[value];
    }
    return tell<Partial<Start>>("use", { track, resume });
  });
  const add = (file: File | undefined) => file && again(async () => {
    await api("/resumes/register", { label: file.name.replace(/\.pdf$/i, "").slice(0, 200), upload: await read64(file), filename: file.name, confirm: true });
    const { pdfs } = await api<Start>("/resume");
    return { pdfs };
  });
  async function move(event: SubmitEvent) {
    event.preventDefault();
    const path = (folder ?? "").trim();
    folder = null;
    await again(() => tell<Start>("folder", { path }));
    await desk.refresh();
  }
</script>

<div class="files">
  {#if start.tracks?.length}
    <section class="slab">
      <h2>Sent for</h2>
      {#each start.tracks as track (track.name)}
        <div class="row"><span>{track.name}</span><Select label={`Resume for ${track.name}`} kind="list" {options} value={chosen(track)} placeholder="None" onchange={(value) => void use(track.name, value)} /></div>
      {/each}
    </section>
  {/if}
  <section class="slab">
    <h2>PDFs</h2>
    {#each start.versions as one (one.id)}
      {@const count = start.outcomes[one.id]}
      {@const problem = desk.standing[one.id]?.problem}
      <div class="row">
        <button type="button" class="name" aria-current={one.id === desk.id || undefined} title={problem || `Open ${one.title}`} onclick={() => void desk.open(one.id)}>{one.title}</button>
        {#if problem}<small class="stale">{problem}</small>{/if}
        <small>{count?.sent ? `sent ${count.sent}, answered ${count.answered}` : ""}</small>
        {#if desk.standing[one.id]?.saved}<button type="button" class="button" onclick={() => void openApi(pdfPath(one.id))}>Open</button>
        {:else}<small class="stale">not exported</small>{/if}
      </div>
    {/each}
    {#each own as one (one.id)}
      <div class="row"><span>{one.label}</span><small>your own file</small><button type="button" class="button" onclick={() => void openApi(`/resumes/${one.id}/pdf`)}>Open</button></div>
    {/each}
    {#if start.tracks}
      <label class="add" title="A finished PDF, sent as it is"><input type="file" accept="application/pdf,.pdf" onchange={(event) => { void add(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} /><span class="button">Add a PDF</span></label>
    {/if}
  </section>
  <section class="slab">
    <h2>{doc.title} is for</h2>
    <input type="text" aria-label={`What ${doc.title} is for`} title="Not printed" placeholder="A kind of job" value={desk.newest(doc.top.about, doc.about)} oninput={(event) => desk.write(doc.top.about, event.currentTarget.value)} />
  </section>
  <section class="slab">
    <h2>Kept in</h2>
    {#if folder === null}<div class="row"><code>{start.folder}</code>{#if start.rika !== null}<button type="button" class="button" onclick={() => (folder = start.folder)}>Change</button>{/if}</div>
    {:else}
      <form class="row" onsubmit={move}>
        <!-- svelte-ignore a11y_autofocus (opened by the person to type in it) -->
        <input type="text" aria-label="Folder of the resumes" autofocus spellcheck="false" bind:value={folder} placeholder="Empty for the workspace's own" onkeydown={(event) => { if (event.key === "Escape") { event.stopPropagation(); folder = null; } }} />
        <button type="submit" class="button">Use</button>
      </form>
    {/if}
    {#if !alone}
      <label class="row rika"><span>Rika can read them<small>Your lines and facts go to the model you chose for her. Never your name or how to reach you.</small></span>
        <input type="checkbox" checked={start.rika === true} onchange={(event) => { const on = event.currentTarget.checked; void again(() => tell<Partial<Start>>("rika", { on })); }} /></label>
    {/if}
  </section>
</div>

<style>
  .files {
    display: grid;
    gap: 14px;
    padding: 0 12px 48px;
  }
  .files > section {
    padding: 16px 20px 12px;
  }
  h2 {
    margin: 0 0 6px;
    font-size: calc(var(--fs-control) + 4px);
    font-weight: 650;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 44px;
    padding: 4px 0;
  }
  .row > :first-child {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .name {
    padding: 0;
    background: none;
    color: inherit;
    text-align: start;
  }
  .name:is(:hover, [aria-current]) {
    font-weight: 600;
  }
  input[type="text"] {
    width: 100%;
  }
  small {
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .stale {
    color: var(--warning);
  }
  .rika small {
    display: block;
  }
  code {
    font-size: 12px;
  }
  .add {
    position: relative;
    display: inline-block;
    margin: 6px 0 4px;
  }
  .add input {
    position: absolute;
    inset: 0;
    width: 100%;
    opacity: 0;
    cursor: pointer;
  }
  .add:focus-within .button {
    outline: 2px solid var(--focus-ring-color, var(--accent));
    outline-offset: 2px;
  }
</style>
