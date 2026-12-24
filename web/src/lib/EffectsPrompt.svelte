<script lang="ts">
  // What an agent or a connected app proposed and waits for you (effects.ts), above whatever page is open and never in
  // its way: one at a time, with what would happen, who asked and the values it was proposed against. Approve binds to
  // that exact digest and is refused if anything changed since. It polls while the window is visible.
  import { onMount } from "svelte";
  import ActorName from "./ActorName.svelte";
  import { actorName } from "./actors";
  import Icon from "./Icon.svelte";
  import "./rika/rika.css";
  import {
    EFFECTS_EVENT, approveEffect, conditionText, denyEffect, loadEffects, previewLines, refusalText,
    type Effect, type EffectsState,
  } from "./effects";

  let pending = $state<Effect[]>([]);
  let busy = $state("");
  let error = $state("");
  let notice = $state("");
  const effect = $derived(pending[0]);

  async function refresh() {
    try { pending = (await loadEffects()).pending; }
    catch { /* The prompt stays quiet; a decision reports its own error. */ }
  }
  onMount(() => {
    void refresh();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 4000);
    const adopt = (event: Event) => { pending = (event as CustomEvent<EffectsState>).detail.pending; };
    window.addEventListener(EFFECTS_EVENT, adopt);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener(EFFECTS_EVENT, adopt);
      window.removeEventListener("focus", refresh);
    };
  });

  async function answer(chosen: Effect, approve: boolean) {
    if (busy) return;
    busy = chosen.id; error = ""; notice = "";
    try {
      const decision = approve ? await approveEffect(chosen) : await denyEffect(chosen);
      pending = decision.pending;
      notice = !approve ? `Denied: ${chosen.title}.`
        : decision.notice ?? (decision.effect.state === "executed" ? `Done: ${chosen.title}.` : "");
    } catch (cause) {
      error = refusalText(cause);
      await refresh();
    } finally { busy = ""; }
  }
</script>

{#if effect}
  {#key effect.id}
    <article class="rika-ask effect" role="group" aria-label={`Approval request: ${effect.title}`} data-kind={effect.kind}>
      <header><h3>{effect.title}</h3><span class="state">{pending.length > 1 ? `1 of ${pending.length}` : ""}</span></header>
      <div class="what">
        <ActorName actor={effect.actor} label={actorName(effect.actor)} />
        <dl>{#each previewLines(effect) as line (line.label)}<dt>{line.label}</dt><dd>{line.value}</dd>{/each}</dl>
        {#if effect.handoff}<p>{effect.handoff}</p>{/if}
        <details>
          <summary>What is checked before it runs</summary>
          <dl>
            {#each Object.entries(effect.preconditions) as [name, value] (name)}<dt>{name}</dt><dd>{conditionText(value)}</dd>{/each}
            <dt>Digest</dt><dd>{effect.digest}</dd>
            {#each Object.entries(effect.preview ?? {}).filter(([, value]) => !previewLines(effect).some((line) => line.value === String(value))) as [name, value] (name)}<dt>{name}</dt><dd>{conditionText(value)}</dd>{/each}
          </dl>
        </details>
      </div>
      <footer>
        <button type="button" class="button" disabled={!!busy} onclick={() => answer(effect, false)}>Deny</button>
        <button type="button" class="button primary" disabled={!!busy} onclick={() => answer(effect, true)}>Approve</button>
      </footer>
    </article>
  {/key}
{/if}
{#if notice}<div class="demo-notice" role="status">{notice}<button type="button" class="icon-button" aria-label="Dismiss" onclick={() => (notice = "")}><Icon name="close" size={14} /></button></div>{/if}
{#if error}<div class="error-banner" role="alert">{error}<button type="button" class="icon-button" aria-label="Dismiss" onclick={() => (error = "")}><Icon name="close" size={14} /></button></div>{/if}

<style>
  .effect {
    flex: none;
    max-height: 50%;
    margin: 12px 12px 0;
    overflow-y: auto;
  }
  .what {
    display: grid;
    justify-items: start;
    gap: 8px;
    margin-top: -6px;
    padding: 0 14px 10px;
    font-size: var(--fs-control);
  }
  dl {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 3px 16px;
    margin: 0;
    line-height: 1.45;
  }
  dt,
  p {
    color: var(--muted);
  }
  dd {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  p {
    margin: 0;
  }
  details dl {
    padding-bottom: 6px;
    font-size: var(--fs-label);
  }
</style>
