<script lang="ts">
  import Icon from "../Icon.svelte";
  import Popover from "../ui/Popover.svelte";
  import type { Against, Desk } from "./desk.svelte";
  import type { Fit } from "./score";

  /** A job description to hold the resume against, and what was read out of it: a skill it does not ask for can be taken out. */
  let { desk, fit, onhold }: { desk: Desk; fit: Fit | null; onhold: (one: Against | null) => void } = $props();
  const now = $derived(desk.against[desk.id]);
  const posting = $derived(now?.kind === "posting" ? now : null);
  const asks = $derived(posting && fit ? ([["Required", fit.asks.required], ["Preferred", fit.asks.preferred]] as const).filter(([, names]) => names.length) : []);
  let open = $state(false);
  let typed = $state("");

  /** A whole posting is long or has lines; a few words are not read yet. */
  function write(text: string) {
    typed = text;
    if (text.trim().length > 160 || text.trim().includes("\n")) onhold({ kind: "posting", text, before: posting ? posting.before : now });
  }
  function drop(name: string) {
    if (posting) onhold({ ...posting, without: [...(posting.without ?? []), name] });
  }
  function back() {
    const { before } = posting!;
    typed = "";
    open = false;
    onhold(before ?? null);
  }
</script>

<Popover bind:open label="Job description" class="posting-box">
  {#snippet trigger(props)}<button type="button" class="button" class:on={posting} {...props}>{posting ? "Job description" : "Paste a job description"}</button>{/snippet}
  <div class="box">
    <textarea data-autofocus rows="8" spellcheck="false" aria-label="Job description" placeholder="Paste the whole posting" value={typed || (posting?.text ?? "")} oninput={(event) => write(event.currentTarget.value)}></textarea>
    {#each asks as [kind, names] (kind)}
      <h4>{kind}</h4>
      <div class="chips">{#each names as name (name)}<button type="button" class="chip" aria-label={`Take out ${name}`} title="Take it out if the posting does not ask for it" onclick={() => drop(name)}>{name}<Icon name="close" size={12} /></button>{/each}</div>
    {/each}
    {#if posting}<button type="button" class="button" onclick={back}>Back to a listed role</button>{/if}
  </div>
</Popover>

<style>
  .on {
    background: var(--chosen);
  }
  .box {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
    width: min(400px, calc(100vw - 30px));
    padding: 7px;
  }
  textarea {
    width: 100%;
    min-height: 0;
    max-height: 40dvh;
    resize: vertical;
  }
  h4 {
    margin: 6px 2px 0;
    color: var(--muted);
    font-size: var(--fs-control);
    font-weight: 500;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chip {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 28px;
    padding: 0 10px 0 12px;
    border-radius: min(14px, var(--r-panel) * 2);
    background: var(--wash);
    font-size: var(--fs-control);
  }
  .chip:hover {
    background: var(--chosen);
  }
  .box > .button {
    justify-self: start;
    margin-top: 4px;
  }
</style>
