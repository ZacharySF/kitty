<script lang="ts">
  import CalendarDateTime from "../CalendarDateTime.svelte";
  import OverflowMenu from "../ui/OverflowMenu.svelte";
  import { otherDate, radioStep, type PlanChoice, type PlanItem, type RikaPlan } from "./rika";
  import { rika } from "./session.svelte";

  /**
   * A question of Rika's, as one card.
   *
   * A date question ("Is “Lab report” on Fri 20 Nov or Fri 27 Nov?"): before adding a dated item whose date is not
   * clear, Rika offers each reading, plus another date. Pick one and Add; the item is then added with Undo.
   *
   * A check-in ("Did you finish “X”?"): Done and Tomorrow apply at once, with Undo; another day, Drop and Not now
   * (which leaves the task as it is) are in ⋯.
   */
  let { plan }: { plan: RikaPlan } = $props();
  type Pick = number | "other";
  const checkin = $derived(plan.plan_kind === "checkin");
  const pending = $derived(plan.status === "pending");
  const asked = $derived(plan.items.filter((item) => item.question));
  // svelte-ignore state_referenced_locally
  let picked = $state<Record<string, Pick>>(Object.fromEntries(plan.items.map((item) => [item.id, item.choice ?? 0])));
  // svelte-ignore state_referenced_locally
  let other = $state<Record<string, string>>(Object.fromEntries(plan.items.map((item) => [item.id, ""])));
  let busy = $state(false);

  /** A date question's choices, in order, then another date. */
  function dates(item: PlanItem): { value: Pick; label: string }[] {
    const choices = (item.question?.choices ?? []).map((label, value) => ({ value: value as Pick, label }));
    return item.date ? [...choices, { value: "other", label: "Another date" }] : choices;
  }
  function choice(item: PlanItem): PlanChoice | null {
    const pick = picked[item.id];
    return pick === "other" ? otherDate(other[item.id] ?? "") : pick;
  }
  const ready = $derived(asked.every((item) => choice(item) !== null));

  async function send(decision: "approve" | "dismiss") {
    if (busy) return;
    busy = true;
    const choices = Object.fromEntries(asked.map((item) => [item.id, choice(item) ?? 0]));
    await rika.decidePlan(plan.id, decision, plan.items.map((item) => item.id), choices);
    busy = false;
  }
  /** A check-in's answer applies at once; another day waits for its date. */
  function reply(item: PlanItem, value: Pick) {
    picked[item.id] = value;
    if (value !== "other") void send("approve");
  }
  const rest = (item: PlanItem) => [
    ...(item.date ? [{ label: "Another day…", onselect: () => reply(item, "other") }] : []),
    ...(item.question?.choices ?? []).slice(2).map((label, index) => ({ label, onselect: () => reply(item, index + 2) })),
    { separator: true as const },
    { label: "Not now", onselect: () => void send("dismiss") },
  ];
  /** Arrow keys move the choice within a question; Enter adds. */
  function keys(event: KeyboardEvent, item: PlanItem) {
    const options = dates(item);
    const at = options.findIndex((option) => option.value === picked[item.id]);
    if (event.key === "Enter") {
      event.preventDefault();
      if (ready) void send("approve");
      return;
    }
    const next = radioStep(at, options.length, event.key);
    if (next === null) return;
    event.preventDefault();
    picked[item.id] = options[next].value;
    (event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("button")[next]?.focus();
  }
  /** What was answered, once it was. */
  function answer(item: PlanItem): string {
    if (plan.status === "dismissed") return "Not now";
    if (item.result?.status === "failed") return item.result.summary;
    return item.question?.choices[item.choice ?? 0] ?? "";
  }
</script>

{#if !pending}
  <div role="article" aria-label={checkin ? "Check-in" : "Date question"} data-status={plan.status}>
    {#each asked as item (item.id)}<p class="rika-settled"><span>{item.question?.text}</span><span class:failed={item.result?.status === "failed"}>{answer(item)}</span></p>{/each}
  </div>
{:else}
  <article class="rika-ask" class:checkin aria-label={checkin ? "Check-in" : "Date question"} data-status={plan.status}>
    {#each asked as item (item.id)}
      <header><h3>{item.question?.text}</h3></header>
      {#if !checkin}
        <div class="dates" role="radiogroup" tabindex="-1" aria-label={item.question?.text} onkeydown={(event) => keys(event, item)}>
          {#each dates(item) as option (option.value)}
            {@const on = picked[item.id] === option.value}
            <button type="button" class="button" class:on role="radio" aria-checked={on} tabindex={on ? 0 : -1} disabled={busy} onclick={() => (picked[item.id] = option.value)}>{option.label}</button>
          {/each}
        </div>
      {/if}
      {#if picked[item.id] === "other"}
        <div class="other"><CalendarDateTime bind:value={other[item.id]} label={checkin ? "New" : "On"} timed={!checkin && item.area === "calendar"} /></div>
      {/if}
      {#if checkin}
        <footer>
          <OverflowMenu items={rest(item)} label="More answers" />
          {#if picked[item.id] === "other"}
            <button type="button" class="button" disabled={busy} onclick={() => (picked[item.id] = 0)}>Cancel</button>
            <button type="button" class="button primary" disabled={busy || !choice(item)} onclick={() => send("approve")}>Move</button>
          {:else}
            {#if item.question?.choices[1]}<button type="button" class="button" disabled={busy} onclick={() => reply(item, 1)}>{item.question.choices[1]}</button>{/if}
            <button type="button" class="button primary" disabled={busy} onclick={() => reply(item, 0)}>{item.question?.choices[0]}</button>
          {/if}
        </footer>
      {/if}
    {/each}
    {#if !checkin}
      <footer>
        <button type="button" class="button" disabled={busy} onclick={() => send("dismiss")}>Not now</button>
        <button type="button" class="button primary" disabled={busy || !ready} onclick={() => send("approve")}>Add</button>
      </footer>
    {/if}
  </article>
{/if}

<style>
  /* A check-in is one line while there is room: the question, then its answers. */
  .checkin {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
  }
  .checkin header {
    flex: 1 1 15rem;
  }
  .checkin footer {
    margin-left: auto;
    padding: 8px 14px 8px 0;
  }
  .checkin .other {
    order: 1;
    width: 100%;
    max-width: none;
  }
  .dates {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 0 14px 14px;
  }
  .button {
    font-variant-numeric: tabular-nums;
  }
  :global(:root body) .dates .button.on:not(.primary) {
    border-color: var(--ink);
    background: var(--wash);
  }
  .other {
    max-width: 24rem;
    padding: 0 14px 14px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .failed {
    color: var(--error);
  }
</style>
