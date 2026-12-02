<script lang="ts">
  import { buildStore } from "../build.svelte";
  import { activeModules } from "../modules.svelte";
  import TemplatePreview from "./TemplatePreview.svelte";
  import { MODE_IDLE_MS, isModeChord, modePreview, nextMode, resolveModes } from "./modes";

  /**
   * Ctrl + Shift + M: the modes on a strip, each drawn as its home in miniature, the next one
   * centred and raised. The chord again (or →) steps on, ← back. Letting go of Ctrl, Enter, a
   * click or a moment untouched switches to the centred mode; Escape stays in the one in use.
   */
  let { onchoose, oncancel }: { onchoose: (id: string) => void; oncancel: () => void } = $props();

  const modes = $derived(resolveModes(buildStore.build.ui.modes));
  /** Opening steps once past the mode in use. */
  function opening() {
    const { list, current } = resolveModes(buildStore.build.ui.modes);
    return Math.max(0, list.findIndex((mode) => mode.id === nextMode(list, current)));
  }
  let index = $state(opening());
  const at = $derived(Math.min(index, modes.list.length - 1));
  const centred = $derived(modes.list[at]);

  let dialog = $state<HTMLDialogElement>();
  let idle: ReturnType<typeof setTimeout> | undefined;
  /** Each step starts the wait again; once it runs out, the centred mode is the one. */
  function wait() {
    clearTimeout(idle);
    idle = setTimeout(() => choose(), MODE_IDLE_MS);
  }
  $effect(() => {
    const node = dialog;
    if (!node) return;
    node.showModal();
    node.focus();
    wait();
    return () => {
      clearTimeout(idle);
      node.close();
    };
  });

  let chosen = false;
  function choose(id = centred?.id) {
    if (chosen || !id) return;
    chosen = true;
    clearTimeout(idle);
    onchoose(id);
  }
  function step(by: number) {
    const count = modes.list.length;
    if (count) index = (at + by + count) % count;
    wait();
  }
  /** Where a mode sits from the centre, the short way round. */
  function offset(position: number) {
    const count = modes.list.length;
    let distance = position - at;
    if (distance > count / 2) distance -= count;
    if (distance < -count / 2) distance += count;
    return distance;
  }
  function cancel() {
    if (chosen) return;
    chosen = true;
    clearTimeout(idle);
    oncancel();
  }
  function key(event: KeyboardEvent) {
    const chord = isModeChord(event);
    if (chord || event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      // Held down, the chord does not spin through the modes.
      if (!(chord && event.repeat)) step(event.key === "ArrowLeft" ? -1 : 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose();
    } else if (event.key === "Escape") {
      // With Ctrl still held, Escape may not reach the dialog's own cancel.
      event.preventDefault();
      cancel();
    }
  }
</script>

<svelte:window onkeyup={(event) => { if (event.key === "Control" || event.key === "Meta") choose(); }} />
<dialog bind:this={dialog} class="mode-switcher" aria-label="Switch mode" tabindex="-1"
  oncancel={(event) => { event.preventDefault(); cancel(); }}
  onkeydown={key}>
  <div class="strip">
    {#each modes.list as mode, position (mode.id)}
      {@const away = offset(position)}
      <button type="button" class="card" data-mode-card aria-label={`${mode.name} mode`} aria-current={position === at ? "true" : undefined}
        tabindex={position === at ? 0 : -1} class:far={Math.abs(away) > 2}
        style:--away={away} style:--distance={Math.abs(away)}
        onclick={() => choose(mode.id)}>
        <TemplatePreview template={modePreview(mode, buildStore.build, activeModules.enabled)} />
        <span class="name">{mode.name}</span>
      </button>
    {/each}
  </div>
  <p class="sr-only" role="status">{centred ? `${centred.name} mode` : ""}</p>
</dialog>

<style>
  :global(:root body) dialog.mode-switcher {
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100dvh;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    color: var(--ink);
    overflow: hidden;
  }
  /* The centred card's accent ring is where focus is; the full-window dialog draws none of its own. */
  .mode-switcher:focus-visible {
    outline: none;
  }
  .mode-switcher[open] {
    display: grid;
    align-content: center;
  }
  .mode-switcher::backdrop {
    background: var(--overlay-backdrop);
    backdrop-filter: blur(6px);
    animation: mode-switcher-fade var(--motion-ms) ease-out;
  }
  .strip {
    position: relative;
    height: 260px;
    animation: mode-switcher-in var(--motion-ms) ease-out;
  }
  /* Each card sits by its distance from the centre: the centred one raised, the rest smaller and dimmer. */
  .card {
    --width: min(260px, 64vw);
    position: absolute;
    top: 50%;
    left: 50%;
    display: grid;
    gap: 10px;
    width: var(--width);
    padding: 10px 10px 12px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-menu);
    background: var(--surface-raised);
    box-shadow: var(--overlay-shadow);
    color: var(--muted);
    font: 600 var(--fs-control) / 1.2 var(--font-ui);
    text-align: center;
    cursor: pointer;
    opacity: calc(1 - var(--distance) * 0.32);
    transform: translate(calc(-50% + var(--away) * (var(--width) + 20px)), -50%) scale(calc(1 - var(--distance) * 0.12));
    transition: transform var(--motion-ms) var(--motion-ease), opacity var(--motion-ms) var(--motion-ease);
    z-index: calc(10 - var(--distance));
  }
  .card.far {
    opacity: 0;
    pointer-events: none;
  }
  .card[aria-current="true"] {
    border-color: var(--accent);
    box-shadow: 0 0 0 1px var(--accent), var(--overlay-shadow);
    color: var(--ink);
    transform: translate(-50%, calc(-50% - 8px)) scale(1.04);
  }
  .name {
    justify-self: center;
    padding-bottom: 4px;
    border-bottom: 2px solid transparent;
  }
  .card[aria-current="true"] .name {
    border-bottom-color: var(--accent);
  }
  @keyframes mode-switcher-in {
    from {
      opacity: 0;
      transform: scale(0.96);
    }
  }
  @keyframes mode-switcher-fade {
    from {
      opacity: 0;
    }
  }
</style>
