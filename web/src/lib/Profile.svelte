<script lang="ts">
  import { onMount } from "svelte";
  import { api, ApiError } from "./api";
  import Loader from "./Loader.svelte";
  import ImportApplications from "./profile/ImportApplications.svelte";
  import SettingsFiles from "./profile/SettingsFiles.svelte";
  import SetupChecks from "./profile/SetupChecks.svelte";
  import { useFocus } from "./rika/focus.svelte";
  import { usePageMenu, useWorkspaceContext } from "./workspaceContext.svelte";

  /** What Rika fills into forms about you. A field saves itself when you leave it. */
  let { onresume }: { onresume?: () => void } = $props();
  const pane = useWorkspaceContext();
  type Field = { key: string; label: string; type?: string; hint?: string };
  const CARDS: { title: string; fields: Field[] }[] = [
    { title: "You", fields: [
      { key: "name", label: "Full name" }, { key: "email", label: "Email", type: "email" }, { key: "phone", label: "Phone", type: "tel" },
      { key: "home_city", label: "City" }, { key: "home_state", label: "State or region" }, { key: "country", label: "Country" },
    ] },
    { title: "School", fields: [
      { key: "school", label: "School" }, { key: "degree", label: "Degree" }, { key: "major", label: "Major" },
      { key: "standing", label: "Year" }, { key: "graduation", label: "Graduation", hint: "YYYY-MM" },
    ] },
    { title: "Links", fields: [{ key: "linkedin", label: "LinkedIn", type: "url" }, { key: "github", label: "GitHub", type: "url" }, { key: "website", label: "Website", type: "url" }] },
    { title: "Work", fields: [{ key: "work_authorization", label: "Work permission", hint: "US citizen" }] },
  ];
  const FIELDS = CARDS.flatMap((card) => card.fields);
  /** The rest of the file allows an empty text; these have to be absent instead. */
  const OPTIONAL = new Set(["phone", "country", "degree", "linkedin", "github", "website", "work_authorization"]);
  const TOOLS = { import: "Import applications", files: "Settings files", checks: "Check setup" };
  type Tool = keyof typeof TOOLS;
  type Facts = Record<string, unknown>;

  let facts = $state<Facts | null>(null);
  let tracks = $state<{ name: string; default_resume: string | null }[]>([]);
  let version = "";
  let draft = $state<Record<string, string>>({});
  /** The field saved last, which says so. */
  let saved = $state("");
  let failed = $state<{ key: string; why: string } | null>(null);
  let error = $state("");
  let tool = $state<Tool | null>(null);
  let files = $state<SettingsFiles>();
  useFocus(() => ({ kind: "profile_section", id: "profile", title: "Your details" }));
  const stored = (key: string) => String(facts?.[key] ?? "");
  const cap = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);
  const resumes = $derived([...new Set(tracks.map((track) => track.default_resume))].filter((label) => label !== null).map((label) => {
    const used = tracks.filter((track) => track.default_resume === label);
    return { label, used: used.length === tracks.length ? "Every job" : used.map((track) => cap(track.name)).join(", ") };
  }));

  async function read() {
    // The version first: a change in between is then refused, never overwritten.
    version = (await api<{ version: string }>("/profile/config?section=profile")).version;
    const data = await api<{ profile: Facts; tracks: typeof tracks }>("/profile");
    // What is being written in a field stays.
    const kept = FIELDS.filter(({ key }) => facts && draft[key].trim() !== stored(key)).map(({ key }) => key);
    facts = data.profile;
    tracks = data.tracks;
    for (const { key } of FIELDS) if (!kept.includes(key)) draft[key] = stored(key);
  }
  async function load() {
    try {
      await read();
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  onMount(() => void load());

  let queue = Promise.resolve();
  /** One at a time: each save needs the version the one before it left. */
  function save(key: string) {
    queue = queue.then(async () => {
      const value = draft[key].trim();
      const before = stored(key);
      if (!facts || value === before) return;
      try {
        try {
          await write(key, value);
        } catch (cause) {
          if (!(cause instanceof ApiError) || cause.status !== 409) throw cause;
          // The file changed elsewhere: this one field joins what is there now, unless it is the one that changed.
          await read();
          if (stored(key) !== before && stored(key) !== value) {
            draft[key] = stored(key);
            failed = { key, why: "Changed elsewhere. This is the newer one." };
            return;
          }
          await write(key, value);
        }
        saved = key;
        failed = null;
      } catch (cause) {
        failed = { key, why: (cause as Error).message };
      }
    });
  }
  async function write(key: string, value: string) {
    const next = { ...$state.snapshot(facts), [key]: value || (OPTIONAL.has(key) ? null : "") };
    // JSON is YAML, so the file needs no writer here.
    version = (await api<{ version: string }>("/profile/config", { section: "profile", text: JSON.stringify(next), version, confirm: true })).version;
    facts = next;
    draft[key] = value;
  }
  export function hasUnsavedChanges(): boolean {
    return (files?.hasUnsavedChanges() ?? false) || (!!facts && FIELDS.some(({ key }) => (draft[key] ?? "").trim() !== stored(key)));
  }
  function show(next: Tool | null) {
    const go = () => { tool = next; };
    if (files) files.leave(go);
    else go();
  }
  usePageMenu(() => Object.entries(TOOLS).filter(([id]) => id !== tool).map(([id, label]) => ({ label, onselect: () => show(id as Tool) })));
</script>

<svelte:window onbeforeunload={(event) => { if (hasUnsavedChanges()) event.preventDefault(); }} />

<div class="details" class:files={tool === "files"}>
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  {#if tool}<header><h2>{TOOLS[tool]}</h2><button type="button" class="button" onclick={() => show(null)}>Done</button></header>{/if}
  {#if tool === "files"}<SettingsFiles bind:this={files} onsaved={load} />
  {:else if tool === "import"}<ImportApplications />
  {:else if tool === "checks"}<SetupChecks />
  {:else if !facts}{#if !error}<Loader label="Loading your details…" />{/if}
  {:else}
    {#each CARDS as card (card.title)}
      <section class="slab" aria-label={card.title}>
        <h2>{card.title}</h2>
        {#each card.fields as field (field.key)}
          <div class="field">
            <label for={`${pane.id}-${field.key}`}>{field.label}</label>
            <input id={`${pane.id}-${field.key}`} type={field.type ?? "text"} maxlength="5000" placeholder={field.hint} bind:value={draft[field.key]} aria-invalid={failed?.key === field.key}
              oninput={() => (saved = "")} onblur={() => save(field.key)} onkeydown={(event) => { if (event.key === "Enter") save(field.key); }} />
            <small role="status">{saved === field.key ? "Saved" : ""}</small>
            {#if failed?.key === field.key}<p role="alert">{failed.why}</p>{/if}
          </div>
        {/each}
      </section>
    {/each}
    <section class="slab" aria-label="Resumes">
      <h2>Resumes{#if onresume}<button type="button" class="button" onclick={onresume}>Open resumes</button>{/if}</h2>
      {#each resumes as resume (resume.label)}<div class="field"><span>{resume.label}</span><span class="used">{resume.used}</span></div>{/each}
    </section>
  {/if}
</div>

<style>
  .details {
    display: grid;
    gap: 14px;
    max-width: 700px;
    margin: 14px auto 0;
  }
  .details.files {
    display: flex;
    flex-direction: column;
    max-width: 900px;
    height: calc(100% - 14px);
  }
  .error-banner {
    margin: 0;
  }
  section {
    padding: 18px 22px 12px;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  header h2 {
    margin: 0;
    font-size: 21px;
    font-weight: 650;
  }
  h2 {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 30px;
    margin: 0 0 6px;
    font-size: 17px;
    font-weight: 620;
  }
  .field {
    position: relative;
    display: grid;
    grid-template-columns: 150px minmax(0, 1fr);
    align-items: center;
    gap: 0 12px;
    min-height: 46px;
    font-size: 14.5px;
  }
  label,
  .field > span:first-child {
    color: var(--muted);
  }
  /* A soft well, as soft as the card it is in. */
  :global(:root body) .field input {
    height: 36px;
    border-color: transparent;
    background: color-mix(in srgb, var(--ink) 5%, transparent);
    font-size: 14.5px;
  }
  :global(:root body) .field input[aria-invalid="true"] {
    border-color: var(--error);
  }
  small {
    position: absolute;
    top: 14px;
    right: 12px;
    color: var(--success);
    line-height: 18px;
    pointer-events: none;
    font-size: 13px;
  }
  .field p {
    grid-column: 2 / -1;
    margin: 4px 0 8px;
    color: var(--error);
    font-size: 13px;
    overflow-wrap: anywhere;
  }
  .used {
    grid-column: 2 / -1;
    overflow-wrap: anywhere;
  }
  @media (max-width: 760px) {
    .details {
      margin-top: 0;
    }
    section {
      padding: 14px 16px 10px;
    }
    .field {
      grid-template-columns: minmax(0, 1fr);
      gap: 3px;
      padding: 6px 0;
    }
    .field p,
    .used {
      grid-column: 1;
    }
    small {
      top: 7px;
      right: 0;
    }
  }
</style>
