<script lang="ts">
  import Icon from "../Icon.svelte";
  import { tickBox } from "../ui/tickBox";
  import type { Desk } from "./desk.svelte";
  import { dragging } from "./drag";
  import { addressed, count, difference, sourceCaret, titled } from "./parts";
  import Problems from "./Problems.svelte";
  import Rich from "./Rich.svelte";
  import type { Entry, Line } from "./types";
  import Writer from "./Writer.svelte";

  /** One line, and with it open everything known about it: what the checks say, the facts it rests on, a wording left beside it. */
  let { desk, line, entry = null, loose = false, at = 0, of = 1, reorder }: {
    desk: Desk;
    line: Line;
    entry?: Entry | null;
    /** Standing in a section by itself, with others beside it, so it can be deleted. */
    loose?: boolean;
    /** Its place among the lines on the page. */
    at?: number;
    of?: number;
    reorder?: (from: number, to: number) => void;
  } = $props();

  const id = $derived(addressed(line.at));
  const open = $derived(desk.is("line", line.at));
  const typing = $derived(open && desk.sel?.place !== "page");
  const text = $derived(desk.newest(line.at, line.text));
  const found = $derived(desk.about(line.at));
  const worst = $derived(found.some((one) => one.level !== "info"));
  const place = $derived(desk.place(line.at));
  /** A last row that holds only a word or two: a few letters less win the row back. */
  const spills = $derived(place !== undefined && place.rows > 1 && place.fill < 0.3);
  const advice = $derived(place ? `Cut ${count(place.chars, "character")} to win back a row` : "");
  const seen = $derived(desk.seen.get(id));
  /** Whether it can be deleted here: not while another resume prints it. */
  const own = $derived(loose || (entry !== null && (!line.name || !line.also.length)));
  let facts = $state(false);
  let row: HTMLLIElement;

  $effect(() => {
    if (!open) return;
    const grows = new ResizeObserver(() => row.scrollIntoView({ block: "nearest" })); // an open line stays in sight while it grows
    grows.observe(row);
    return () => grows.disconnect();
  });

  function key(event: KeyboardEvent) {
    if (!event.altKey || !reorder || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    event.stopPropagation();
    const to = at + (event.key === "ArrowUp" ? -1 : 1);
    if (to >= 0 && to < of) reorder(at, to);
  }

  /** Where in the source text a click on the printed words landed. */
  function caret(event: MouseEvent & { currentTarget: HTMLElement }): number | undefined {
    const spot = document.caretPositionFromPoint?.(event.clientX, event.clientY);
    const range = spot ? null : document.caretRangeFromPoint?.(event.clientX, event.clientY);
    const node = spot?.offsetNode ?? range?.startContainer;
    if (node?.nodeType !== Node.TEXT_NODE) return undefined;
    const walk = document.createTreeWalker(event.currentTarget, NodeFilter.SHOW_TEXT);
    let before = spot?.offset ?? range?.startOffset ?? 0;
    for (let next = walk.nextNode(); next && next !== node; next = walk.nextNode()) before += next.textContent?.length ?? 0;
    return sourceCaret(text, before);
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (Alt + the arrow keys move the line its grip drags) -->
<li bind:this={row} class="line part" class:open class:off={!line.on} class:worst data-line={id} data-row={reorder ? "" : undefined} data-focus-box={typing ? "" : undefined} onkeydown={key}>
  {#if reorder && of > 1}<button type="button" class="grip" tabindex="-1" aria-hidden="true" onpointerdown={(event) => dragging(event, reorder)}><Icon name="grip" size={14} /></button>{/if}
  {#if line.name && entry}<input type="checkbox" class="check" aria-label="On the page" checked={line.on} onchange={(event) => void tickBox(event, desk.toggle(entry, line), () => line.on)} />
  {:else}<i class="still"></i>{/if}
  {#if typing}
    <div class="write"><Writer bare value={text} waiting={desk.waiting(line.at)} caret={desk.sel?.caret} label="The line" placeholder="What you built, with what, and why it mattered"
      ontext={(next) => desk.write(line.at, next)} ondone={() => desk.select(null)} /></div>
  {:else}
    <button type="button" class="say" onclick={(event) => desk.select({ kind: "line", id, place: "list", caret: caret(event) })}>{#if text}<Rich {text} />{:else}<span class="faint">Empty</span>{/if}</button>
  {/if}
  {#if desk.look?.seen}{#if seen !== undefined}<span class="seen" title="Simulated recruiters who read part of this line">{Math.round(seen * 100)}%</span>{/if}
  {:else if spills}<i class="spill" title={advice}></i>{/if}
  {#if open || line.ideas.length}
    <div class="more">
      {#each line.ideas as idea (idea.id)}
        <div class="idea slab">
          <p>{#each difference(line.text, idea.text) as { word, fresh }, i (i)}{i ? " " : ""}{#if fresh}<ins>{word}</ins>{:else}{word}{/if}{/each}</p>
          <p class="faint">Suggested{idea.why ? `: ${idea.why}` : ""}</p>
          <div class="actions"><button type="button" class="button" onclick={() => void desk.answer(idea, true)}>Use</button><button type="button" class="quiet choice" onclick={() => void desk.answer(idea, false)}>Dismiss</button></div>
        </div>
      {/each}
      {#if open}
        <Problems {desk} {found} {line} />
        {#if spills}<p class="advice">{advice}</p>{/if}
        {#if line.facts.length || line.also.length || own}
          <div class="actions">
            {#if line.facts.length}<button type="button" class="quiet choice" aria-expanded={facts} onclick={() => (facts = !facts)}>{count(line.facts.length, "fact")}</button>{/if}
            {#each line.also as other (other)}<button type="button" class="quiet choice" title="Also printed there" onclick={() => void desk.open(other)}>{titled(other)}</button>{/each}
            {#if own}<button type="button" class="icon-button last" aria-label="Delete this line" title="Delete" onclick={() => desk.deleteLine(entry, line)}><Icon name="trash" size={15} /></button>{/if}
          </div>
        {/if}
        {#if facts}
          <div class="facts">
            {#each line.facts as fact (fact.id)}<p>{fact.text}<small>{fact.source}</small></p>{/each}
            {#if entry?.careful}<p><b>Careful:</b> {entry.careful}</p>{/if}
          </div>
        {/if}
      {/if}
    </div>
  {/if}
</li>

<style>
  .line {
    position: relative;
    display: grid;
    grid-template-columns: 17px minmax(0, 1fr) auto;
    column-gap: 10px;
    align-items: start;
    scroll-margin: 16px;
  }
  .off {
    color: var(--subtle);
  }
  /* The words stay where they were; the whole card shows that they are being written. */
  .write {
    padding: 4px 0;
  }
  .open:has(:global(textarea:focus-visible)) {
    outline: 1.5px solid var(--focus-ring-color, var(--accent));
    outline-offset: -1.5px;
  }
  .faint {
    color: var(--subtle);
  }
  .line:hover > .grip {
    opacity: 1;
  }
  .check,
  .still {
    margin-top: 6px;
  }
  .still {
    position: relative;
    height: 17px;
  }
  .still::after {
    content: "";
    position: absolute;
    inset: 6px;
    border-radius: min(50%, calc(var(--r-panel) * 9));
    background: var(--subtle);
  }
  /* The box is a quiet bullet until the pointer or the keyboard is on its project. */
  @media (pointer: fine) {
    :global(.entry:not(:hover, :focus-within, .wide)) .check.check {
      border-color: transparent;
      background: none;
    }
    :global(.entry:not(:hover, :focus-within, .wide)) .check.check::after {
      inset: 4.5px;
      border-radius: min(50%, calc(var(--r-panel) * 9));
      background: var(--subtle);
      mask: none;
    }
    :global(.entry:not(:hover, :focus-within, .wide)) .worst > .check.check::after {
      background: var(--warning);
    }
  }
  .worst > .still::after {
    background: var(--warning);
  }
  .spill {
    width: 16px;
    height: 4px;
    margin-top: 13px;
    border-radius: min(2px, var(--r-panel));
    background: var(--warning);
  }
  .more {
    grid-column: 2 / -1;
    display: grid;
    gap: 8px;
    padding-top: 8px;
  }
  .more:empty {
    display: none;
  }
  p {
    margin: 0;
    color: inherit;
  }
  .idea {
    display: grid;
    gap: 8px;
    margin-bottom: 8px;
    padding: 12px 14px;
  }
  .idea ins {
    border-radius: var(--r-chip);
    background: var(--chosen);
    text-decoration: none;
  }
  .advice {
    color: var(--warning);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
  }
  .actions > .quiet:first-child {
    margin-left: -9px;
  }
  .last {
    margin-left: auto;
  }
  .facts {
    display: grid;
    gap: 8px;
    padding-top: 2px;
    color: var(--muted);
  }
  .facts small {
    display: block;
    color: var(--subtle);
    font-size: var(--fs-control);
  }
  .facts b {
    color: var(--warning);
    font-weight: 550;
  }
</style>
