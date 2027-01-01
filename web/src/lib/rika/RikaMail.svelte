<script lang="ts">
  import { letters } from "../home/letters.svelte";
  import { lettersWord } from "../home/things";
  import { holdLeft, type RikaDraft } from "./rika";
  import { rika } from "./session.svelte";

  /** Replies Rika drafted: those that wait are one line, which opens the letters; each that went, or is about to, is a line of its own. */
  let { drafts }: { drafts: RikaDraft[] } = $props();
  const waits = $derived(drafts.some((draft) => letters.waiting.some((one) => one.id === draft.id)));
  const gone = $derived(drafts.filter((draft) => draft.status === "scheduled" || draft.status === "sent"));
  let busy = $state(false);
  let now = $state(Date.now());
  const holding = $derived(drafts.some((draft) => draft.status === "scheduled"));
  $effect(() => {
    if (!holding) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });
  const stage = (draft: RikaDraft) => (draft.status === "scheduled" ? "Sending…" : draft.auto ? "Sent automatically" : "Sent");
  async function undo(draft: RikaDraft) {
    if (busy) return;
    busy = true;
    await rika.mailAction(draft.id, "undo");
    busy = false;
  }
</script>

<div class="letters">
  {#each gone as draft (draft.id)}
    <p class="rika-settled">{draft.to}, {draft.subject} <span>{stage(draft)}</span>
      {#if draft.status === "scheduled" && holdLeft(draft, now)}<button type="button" class="text-button" aria-label={`Undo: reply to ${draft.to}`} disabled={busy} onclick={() => void undo(draft)}>Undo</button>{/if}</p>
  {/each}
  {#if waits}<button type="button" class="open" onclick={() => letters.show()}>{lettersWord(letters.waiting.length)}</button>{/if}
</div>

<style>
  .letters {
    display: grid;
    justify-items: start;
    gap: 6px;
  }
  .open {
    padding: 0;
    background: none;
    color: var(--ink);
    font-size: var(--fs-subheading);
    line-height: 1.6;
  }
  .open:hover {
    text-decoration: underline;
    text-underline-offset: 4px;
  }
</style>
