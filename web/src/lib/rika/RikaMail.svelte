<script lang="ts">
  import Icon from "../Icon.svelte";
  import { holdClock, holdLeft, type RikaDraft } from "./rika";
  import { rika } from "./session.svelte";

  /**
   * Replies Rika drafted, one card for those that came together. One alone shows its words; several are rows that open
   * to theirs. Sending waits a moment, during which Undo pulls it back. Send all and Discard all speak for the drafts
   * still waiting, never for one you pulled back.
   */
  let { drafts }: { drafts: RikaDraft[] } = $props();
  const single = $derived(drafts.length === 1);
  const waiting = $derived(drafts.filter((draft) => draft.status === "draft"));
  const open = (draft: RikaDraft) => draft.status === "draft" || draft.status === "cancelled";
  let shown = $state<string | null>(null);
  let busy = $state(false);
  let now = $state(Date.now());
  const holding = $derived(drafts.some((draft) => draft.status === "scheduled"));
  $effect(() => {
    if (!holding) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 250);
    return () => clearInterval(timer);
  });
  function stage(draft: RikaDraft): string {
    if (draft.status === "scheduled") return holdLeft(draft, now) ? `Sends in ${holdClock(holdLeft(draft, now))}` : "Sending…";
    if (draft.status === "sent") return draft.auto ? "Sent automatically" : "Sent";
    return draft.status === "cancelled" ? "Not sent" : draft.status === "failed" ? "Failed" : "";
  }
  async function act(verb: "send" | "undo" | "discard", chosen: RikaDraft[]) {
    if (busy) return;
    busy = true;
    for (const draft of chosen) await rika.mailAction(draft.id, verb);
    busy = false;
  }
</script>

{#snippet words(draft: RikaDraft)}
  <div class="words">
    <p>{draft.body}</p>
    {#if draft.error}<p class="error">{draft.error}</p>{/if}
  </div>
{/snippet}
{#snippet choose(draft: RikaDraft)}
  <button type="button" class="button" disabled={busy} onclick={() => void act("discard", [draft])}>Discard</button>
  <button type="button" class="button" class:primary={single} disabled={busy} onclick={() => void act("send", [draft])}>Send</button>
{/snippet}

<article class="rika-ask" aria-label={single ? `Reply to ${drafts[0].to}: ${drafts[0].subject}` : "Replies to send"}>
  {#if single}
    {@const draft = drafts[0]}
    <header><div class="who"><h3>{draft.to}</h3><span>{draft.subject}</span></div>{#if stage(draft)}<span class="state" class:error={draft.status === "failed"}>{stage(draft)}</span>{/if}</header>
    {#if draft.status !== "sent"}{@render words(draft)}{/if}
    {#if open(draft)}<footer>{@render choose(draft)}</footer>
    {:else if draft.status === "scheduled" && holdLeft(draft, now)}<footer><button type="button" class="button" disabled={busy} onclick={() => void act("undo", [draft])}>Undo</button></footer>{/if}
  {:else}
    <header><h3>{waiting.length ? `${waiting.length} ${waiting.length === 1 ? "reply" : "replies"} to send` : "Replies"}</h3></header>
    <ul>
      {#each drafts as draft (draft.id)}
        <li class:shown={shown === draft.id}>
          <div class="line">
            <button type="button" class="row" aria-expanded={shown === draft.id} onclick={() => (shown = shown === draft.id ? null : draft.id)}>
              <span class="who"><b>{draft.to}</b><span>{draft.subject}</span></span>
              {#if stage(draft)}<span class="state" class:error={draft.status === "failed"}>{stage(draft)}</span>{:else}<Icon name="chevron-down" size={15} />{/if}
            </button>
            {#if draft.status === "scheduled" && holdLeft(draft, now)}<button type="button" class="text-button" aria-label={`Undo: reply to ${draft.to}`} disabled={busy} onclick={() => void act("undo", [draft])}>Undo</button>{/if}
          </div>
          {#if shown === draft.id}{@render words(draft)}{#if open(draft)}<div class="acts">{@render choose(draft)}</div>{/if}{/if}
        </li>
      {/each}
    </ul>
    {#if waiting.length > 1}
      <footer>
        <button type="button" class="button" disabled={busy} onclick={() => void act("discard", waiting)}>Discard all</button>
        <button type="button" class="button primary" disabled={busy} onclick={() => void act("send", waiting)}>Send all</button>
      </footer>
    {/if}
  {/if}
</article>

<style>
  .who {
    display: grid;
    flex: 1;
    gap: 2px;
    min-width: 0;
  }
  .who span {
    color: var(--muted);
    font-size: var(--fs-control);
    line-height: 1.4;
  }
  .words {
    display: grid;
    gap: 8px;
    padding: 0 14px 14px;
  }
  p {
    margin: 0;
    color: var(--ink);
    font-size: var(--fs-control);
    line-height: 1.55;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .state.error,
  p.error {
    color: var(--error);
  }
  ul {
    margin: 0;
    padding: 0;
    border-block: 1px solid var(--hairline);
    list-style: none;
  }
  ul:last-child {
    border-bottom: 0;
  }
  ul + :global(footer) {
    padding-top: 12px;
  }
  li + li {
    border-top: 1px solid var(--hairline);
  }
  .line {
    display: flex;
    align-items: center;
  }
  .line:hover {
    background: var(--wash);
  }
  .row {
    display: flex;
    align-items: center;
    flex: 1;
    gap: 12px;
    min-width: 0;
    padding: 9px 14px;
    background: none;
    text-align: left;
  }
  .row:focus-visible {
    outline-offset: -3px;
  }
  .row b,
  .row .who span {
    overflow: hidden;
    font-size: var(--fs-control);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .row b {
    font-weight: 500;
  }
  .row > :global(svg) {
    color: var(--subtle);
    transition: rotate var(--motion-ms, 140ms) ease;
  }
  .shown .row > :global(svg) {
    rotate: 180deg;
  }
  .line > .text-button {
    flex: none;
    padding-right: 14px;
  }
  .shown .words {
    padding-top: 4px;
  }
  .acts {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
    padding: 0 14px 12px;
  }
</style>
