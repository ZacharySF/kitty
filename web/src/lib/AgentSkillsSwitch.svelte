<script lang="ts">
  import type { KindCatalog } from "./agentSkills";
  import { agentSkills } from "./agentSkills.svelte";
  import { rika } from "./rika/session.svelte";

  /**
   * Lets rika! read one agent kind's folders: off by default, and until it is on rika! opens none of that agent's
   * files. Turning it on or off reloads the running agents, so what they use now follows at once.
   */
  let { entry }: { entry: KindCatalog } = $props();
  const id = $props.id();
  async function flip() {
    await agentSkills.setEnabled(entry.kind, !entry.enabled);
    await rika.loadAgents();
  }
</script>

<div class="opt-in">
  <label for={id}><span id={`${id}-name`}>Let rika! read {entry.label}'s skills</span><small>Names only, never credentials.</small></label>
  <button {id} type="button" class="switch" role="switch" aria-labelledby={`${id}-name`} aria-checked={entry.enabled} onclick={flip}><span class="track"><i></i></span></button>
</div>

<style>
  .opt-in {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: 40px;
  }
  label {
    color: var(--ink);
    font: 500 var(--fs-control) / 1.4 var(--font-ui);
    cursor: pointer;
  }
  small {
    display: block;
    color: var(--muted);
    font-size: var(--fs-label);
    font-weight: 400;
  }
  .switch {
    display: grid;
    flex: none;
    place-items: center;
    height: 30px;
    padding: 0;
    background: none;
  }
  .track {
    position: relative;
    width: 38px;
    height: 20px;
    overflow: hidden;
    border: 1px solid color-mix(in srgb, var(--ink) 34%, transparent);
    border-radius: var(--r-chip);
  }
  .track::after {
    content: "";
    position: absolute;
    inset: 0;
    background: var(--accent);
    mask: var(--dither-half);
    opacity: 0;
    transition: opacity var(--motion-ms, 140ms) ease;
  }
  i {
    position: absolute;
    top: 2px;
    left: 2px;
    z-index: 1;
    width: 14px;
    height: 14px;
    border-radius: min(3px, var(--r-panel));
    background: var(--muted);
    transition: transform var(--motion-ms, 140ms) var(--motion-ease, ease);
  }
  .switch[aria-checked="true"] .track::after {
    opacity: 1;
  }
  .switch[aria-checked="true"] i {
    transform: translateX(18px);
    background: var(--ink);
  }
</style>
