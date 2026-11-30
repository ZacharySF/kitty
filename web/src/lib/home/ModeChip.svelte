<script lang="ts">
  import { tick } from "svelte";
  import { buildStore } from "../build.svelte";
  import Icon from "../Icon.svelte";
  import OverflowMenu from "../ui/OverflowMenu.svelte";
  import Popover from "../ui/Popover.svelte";
  import { MAX_MODES, MODE_CHORD, MODE_NAME_MAX, modeTemplate, resolveModes, templateOf } from "./modes";
  import { dropMode, modeUi, setModeName, useMode } from "./modes.svelte";

  /**
   * The top bar's mode chip: the mode in use. Pressed, the modes to switch between, each with
   * Rename, Change template and Remove in its ⋯ menu, and Add mode. ↑ / ↓ move down the list;
   * the live line says each switch.
   */
  const modes = $derived(resolveModes(buildStore.build.ui.modes));
  const current = $derived(modes.list.find((mode) => mode.id === modes.current) ?? modes.list[0]);
  let open = $state(false);
  let popover = $state<{ close: (refocus?: boolean) => void }>();
  let list = $state<HTMLElement>();
  /** The mode being renamed in place, and its name so far. */
  let renaming = $state<string | null>(null);
  let draft = $state("");

  const focusMode = (id: string) => list?.querySelector<HTMLElement>(`[data-mode="${id}"]`)?.focus();

  function pick(id: string) {
    popover?.close(true);
    void useMode(id);
  }
  async function rename(id: string, name: string) {
    renaming = id;
    draft = name;
    await tick();
    const field = list?.querySelector<HTMLInputElement>("input");
    field?.focus();
    field?.select();
  }
  async function stopRenaming(keep: boolean) {
    const id = renaming;
    if (!id) return;
    renaming = null;
    if (keep) await setModeName(id, draft);
    await tick();
    focusMode(id);
  }
  function renameKey(event: KeyboardEvent) {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    // Escape leaves the name as it was; the list stays open.
    event.preventDefault();
    event.stopPropagation();
    void stopRenaming(event.key === "Enter");
  }
  function openDialog(dialog: typeof modeUi.dialog) {
    popover?.close(false);
    modeUi.dialog = dialog;
  }
  async function remove(id: string) {
    await dropMode(id);
    await tick();
    focusMode(modes.current);
  }
  /** ↑ / ↓ between the modes and Add mode, wrapping. */
  function arrows(event: KeyboardEvent) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const stops = [...(list?.querySelectorAll<HTMLElement>("[data-mode], .add:not(:disabled)") ?? [])];
    if (!stops.length || event.target instanceof HTMLInputElement) return;
    event.preventDefault();
    const at = stops.indexOf(document.activeElement as HTMLElement);
    stops[(at + (event.key === "ArrowDown" ? 1 : -1) + stops.length) % stops.length].focus();
  }
</script>

<Popover bind:this={popover} bind:open label="Modes" placement="bottom-end" class="mode-menu" onclose={() => (renaming = null)}>
  {#snippet trigger(props)}
    <button type="button" class="mode-chip" data-mode-chip aria-label={`Mode: ${current.name}`} title={`Mode · ${MODE_CHORD.label}`} {...props}>
      {#key current.id}<span class="mode-name">{current.name}</span><span class="mode-initial" aria-hidden="true">{current.name.slice(0, 1)}</span>{/key}<span class="chevron" aria-hidden="true">▾</span>
    </button>
  {/snippet}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="modes" bind:this={list} onkeydown={arrows}>
    <ul>
      {#each modes.list as mode (mode.id)}
        <li class="row" class:current={mode.id === modes.current}>
          {#if renaming === mode.id}
            <input class="rename" aria-label={`Rename ${mode.name}`} maxlength={MODE_NAME_MAX} bind:value={draft}
              onkeydown={renameKey} onblur={() => void stopRenaming(true)} />
          {:else}
            <button type="button" class="pick" data-mode={mode.id} aria-current={mode.id === modes.current ? "true" : undefined}
              data-autofocus={mode.id === modes.current ? "" : undefined} onclick={() => pick(mode.id)}>
              <span class="name">{mode.name}</span>
              <span class="template">{templateOf(modeTemplate(mode, buildStore.build))?.name ?? ""}</span>
            </button>
          {/if}
          <OverflowMenu label={`More actions for ${mode.name}`} items={[
            { label: "Rename", onselect: () => void rename(mode.id, mode.name) },
            { label: "Change template", onselect: () => openDialog({ kind: "template", id: mode.id }) },
            { separator: true },
            { label: "Remove", danger: true, disabled: modes.list.length < 2, onselect: () => void remove(mode.id) },
          ]} />
        </li>
      {/each}
    </ul>
    <button type="button" class="add" disabled={modes.list.length >= MAX_MODES} title={modes.list.length >= MAX_MODES ? `Up to ${MAX_MODES} modes` : undefined}
      onclick={() => openDialog({ kind: "add" })}><Icon name="plus" size={14} />Add mode</button>
  </div>
</Popover>
<span class="sr-only" role="status">{modeUi.said}</span>

<style>
  .mode-chip {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 12px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--muted);
    font: inherit;
    font-size: 15px;
    white-space: nowrap;
    cursor: pointer;
  }
  .mode-chip:hover,
  .mode-chip[aria-expanded="true"] {
    background: var(--wash);
    color: var(--ink);
  }
  /* A switch slides the new name in. */
  .mode-name {
    display: inline-block;
    max-width: 14ch;
    overflow: hidden;
    text-overflow: ellipsis;
    animation: mode-name-in var(--motion-ms) var(--motion-ease);
  }
  .chevron {
    font-size: 11px;
  }
  /* A narrow bar has no room for the name: the mode's initial in a round chip, the name in its label. */
  .mode-initial {
    display: none;
    animation: mode-name-in var(--motion-ms) var(--motion-ease);
  }
  @media (max-width: 760px) {
    .mode-chip {
      justify-content: center;
      width: var(--control-h);
      height: var(--control-h);
      padding: 0;
      background: var(--wash);
      color: var(--ink);
      font: 600 var(--fs-control) / 1 var(--font-ui);
    }
    .mode-name,
    .chevron {
      display: none;
    }
    .mode-initial {
      display: inline;
    }
  }
  /* A phone's bar is already full: modes switch with the chord and Ctrl K there. */
  @media (max-width: 480px) {
    .mode-chip {
      display: none;
    }
  }
  :global(.kitty-popover.mode-menu) {
    width: 260px;
  }
  .modes ul {
    display: grid;
    gap: 1px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 2px;
    border-radius: var(--r-item);
  }
  .row.current {
    background: var(--wash);
  }
  .pick {
    flex: 1;
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
    height: var(--control-h);
    padding: 0 9px;
    border: 0;
    border-radius: var(--r-item);
    background: transparent;
    color: var(--muted);
    font: 400 var(--fs-control) / 1 var(--font-ui);
    text-align: left;
    cursor: pointer;
  }
  .pick:hover,
  .row.current .pick {
    color: var(--ink);
  }
  .row.current .name {
    font-weight: 600;
  }
  .name,
  .template {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .template {
    margin-left: auto;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .rename {
    flex: 1;
    min-width: 0;
    height: var(--control-h);
  }
  .add {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: var(--control-h);
    margin-top: 5px;
    padding: 0 9px;
    border: 0;
    border-top: 1px solid var(--hairline);
    border-radius: 0 0 var(--r-item) var(--r-item);
    background: transparent;
    color: var(--ink);
    font: 400 var(--fs-control) / 1 var(--font-ui);
    cursor: pointer;
  }
  .add:hover {
    background: var(--wash);
  }
  .add:disabled {
    color: var(--subtle);
    cursor: default;
  }
  @keyframes mode-name-in {
    from {
      opacity: 0;
      transform: translateY(4px);
    }
  }
</style>
