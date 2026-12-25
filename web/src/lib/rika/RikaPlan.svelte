<script lang="ts">
  import { approveLabel, planGroups, type PlanArea, type RikaPlan } from "./rika";
  import { rika } from "./session.svelte";

  /**
   * A brain dump's one plan, grouped by area. Every item starts ticked; untick what was misheard (or a whole area),
   * answer the plan's one question if it has one, then approve all of it or only the ticked items. The items run
   * through Rika's ordinary tools, so in-app changes come with Undo; approving the plan is the approval for its outward
   * items (starting a worker). Once it has run each item links to what it made, and the dump's note keeps the transcript.
   */
  let { plan }: { plan: RikaPlan } = $props();
  const LABELS: Record<PlanArea, string> = { notes: "Notes", tasks: "Tasks", calendar: "Calendar", cards: "Cards", jobs: "Jobs", agents: "Agents" };
  const STATUS = { pending: "", running: "Running", applied: "Done", dismissed: "Dismissed", failed: "Failed" } as const;

  // svelte-ignore state_referenced_locally
  let ticked = $state<Record<string, boolean>>(Object.fromEntries(plan.items.map((item) => [item.id, item.picked ?? true])));
  // svelte-ignore state_referenced_locally
  let choices = $state<Record<string, number>>(Object.fromEntries(plan.items.filter((item) => item.question).map((item) => [item.id, item.choice ?? 0])));
  let busy = $state(false);
  const pending = $derived(plan.status === "pending");
  /** Once it ran, what you left out is left out here too. */
  const groups = $derived(planGroups(pending ? plan.items : plan.items.filter((item) => item.result?.status !== "skipped")));
  const picked = $derived(plan.items.filter((item) => ticked[item.id]).length);

  function area(area: PlanArea) {
    const items = plan.items.filter((item) => item.area === area);
    const on = items.filter((item) => ticked[item.id]).length;
    return { all: on === items.length, some: on > 0 && on < items.length };
  }
  function toggleArea(name: PlanArea) {
    const next = !area(name).all;
    for (const item of plan.items) if (item.area === name) ticked[item.id] = next;
  }
  async function decide(decision: "approve" | "dismiss") {
    busy = true;
    await rika.decidePlan(plan.id, decision, plan.items.filter((item) => ticked[item.id]).map((item) => item.id), choices);
    busy = false;
  }
  /** A link in the dump's note: `[[Page]]`, or `[label](#view)`. */
  function linkText(link: string) {
    const page = link.match(/^\[\[(.+)\]\]$/);
    if (page) return { label: page[1], view: "notes" };
    const other = link.match(/^\[(.+)\]\(#([\w-]+)\)$/);
    return other ? { label: other[1], view: other[2] } : { label: link, view: "" };
  }
</script>

{#if plan.status === "dismissed"}
  <article class="rika-settled" aria-label="Brain dump plan"><span>Brain dump plan</span><span>Dismissed</span></article>
{:else}
  <article class="rika-ask" data-status={plan.status} aria-label="Brain dump plan">
    <header><h3>From your brain dump</h3>{#if STATUS[plan.status]}<span class="state" class:failed={plan.status === "failed"}>{STATUS[plan.status]}</span>{/if}</header>
    {#each groups as group (group.area)}
      {@const state = area(group.area)}
      <section aria-label={LABELS[group.area]}>
        <label class="area">
          {#if pending}<input type="checkbox" checked={state.all} indeterminate={state.some} onchange={() => toggleArea(group.area)} aria-label={`All of ${LABELS[group.area]}`} />{/if}{LABELS[group.area]}
        </label>
        {#each group.items as item (item.id)}
          <div class="item" class:off={pending && !ticked[item.id]} title={item.source || undefined}>
            {#if pending}<input type="checkbox" bind:checked={ticked[item.id]} aria-label={item.title} />{/if}
            <div class="what">
              {#if item.result?.status === "failed"}<span>{item.title}</span><small class="failed">{item.result.summary}</small>
              {:else if item.result?.links.length}
                <!-- A page and the block added to it link to the same page once. -->
                {#each [...new Set(item.result.links)] as link, index (index)}
                  {@const target = linkText(link)}
                  {#if target.view}<button type="button" class="link" onclick={() => rika.navigate(target.view)}>{target.label}</button>{:else}<span>{target.label}</span>{/if}
                {/each}
              {:else}
                <span>{item.title}</span>
                {#if item.detail || item.count > 1}<small>{[item.detail, item.count > 1 ? `${item.count} changes` : ""].filter(Boolean).join(", ")}</small>{/if}
                {#if item.outward && pending}<small class="outward">Approving starts it</small>{/if}
              {/if}
              {#if item.question && pending}
                <div class="ask" role="group" aria-label={`Rika asks: ${item.question.text}`}>
                  <small>{item.question.text}</small>
                  {#each item.question.choices as choice, index (index)}
                    <button type="button" class="button" class:on={choices[item.id] === index} aria-pressed={choices[item.id] === index} onclick={() => (choices[item.id] = index)}>{choice}</button>
                  {/each}
                </div>
              {/if}
            </div>
          </div>
        {/each}
      </section>
    {/each}
    {#if plan.note}<p>Transcript in <a class="link" href={`#notes/${plan.note.page_id}`}>{plan.note.title}</a></p>{/if}
    {#if pending}
      <footer>
        <button type="button" class="button" disabled={busy} onclick={() => decide("dismiss")}>Dismiss</button>
        <button type="button" class="button primary" disabled={busy || !picked} onclick={() => decide("approve")}>{approveLabel(picked, plan.items.length)}</button>
      </footer>
    {/if}
  </article>
{/if}

<style>
  section {
    padding: 8px 14px;
    border-top: 1px solid var(--hairline);
  }
  .area,
  .item {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding-block: 5px;
  }
  .area {
    align-items: center;
    color: var(--muted);
    font-size: var(--fs-label);
    font-weight: 500;
  }
  .item input {
    margin-top: 2px;
  }
  .off .what {
    opacity: 0.5;
  }
  .what {
    display: grid;
    flex: 1;
    justify-items: start;
    gap: 2px;
    min-width: 0;
    font-size: var(--fs-control);
    line-height: 1.45;
    overflow-wrap: anywhere;
  }
  small {
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .outward {
    color: var(--warning);
  }
  .failed {
    color: var(--error);
  }
  .ask {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding-top: 4px;
  }
  .ask small {
    margin-right: 4px;
  }
  :global(:root body) .ask .button.button {
    border-color: var(--hairline);
    background: none;
    color: var(--muted);
  }
  :global(:root body) .ask .button.button.on {
    border-color: var(--ink);
    background: var(--wash);
    color: var(--ink);
  }
  .link {
    padding: 0;
    background: none;
    color: var(--ink);
    font: inherit;
    text-align: left;
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, var(--ink) 30%, transparent);
    text-underline-offset: 3px;
  }
  .link:hover {
    color: var(--accent);
  }
  p {
    margin: 0;
    padding: 10px 14px;
    border-top: 1px solid var(--hairline);
    color: var(--muted);
    font-size: var(--fs-label);
  }
  footer {
    border-top: 1px solid var(--hairline);
  }
  :global(.rika-ask) > footer {
    padding-top: 12px;
  }
</style>
