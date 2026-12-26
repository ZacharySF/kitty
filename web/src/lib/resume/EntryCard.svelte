<script lang="ts">
  import Icon from "../Icon.svelte";
  import Popover from "../ui/Popover.svelte";
  import type { Desk } from "./desk.svelte";
  import { dragging } from "./drag";
  import Heading from "./Heading.svelte";
  import LineRow from "./LineRow.svelte";
  import { addressed, isSchool, moved } from "./parts";
  import Problems from "./Problems.svelte";
  import Rich from "./Rich.svelte";
  import type { Entry, Section } from "./types";

  /** One project, job or school: its heading, the lines on the page, and folded away the shared lines that are not. */
  let { desk, section, entry, at }: { desk: Desk; section: Section; entry: Entry; at: number } = $props();

  const on = $derived(entry.lines.filter((line) => line.on));
  const off = $derived(entry.lines.filter((line) => !line.on));
  const heading = $derived(desk.is("head", entry.at));
  let more = $state(false);
  let adding = $state(false);
  const wide = $derived(more || off.some((line) => desk.is("line", line.at)));
  const name = $derived([...new Set([entry.values.org, entry.title])].filter(Boolean).join(" — ") || "Untitled");
  let card: HTMLElement;
  $effect(() => {
    if (heading) card.scrollIntoView({ block: "nearest" });
  });

  const reorder = (from: number, to: number) =>
    void desk.step(entry.block ? { do: "set", at: entry.chosen, value: moved(on.map((line) => line.name), from, to) } : { do: "move", at: entry.bullets, from, to });
  const move = (from: number, to: number) => void desk.step({ do: "move", at: section.entries_at, from, to });
  function key(event: KeyboardEvent) {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    event.stopPropagation();
    const to = at + (event.key === "ArrowUp" ? -1 : 1);
    if (to >= 0 && to < section.entries.length) move(at, to);
  }
  function add(text: string, from: string[]) {
    adding = false;
    void desk.addLine(entry, text, from);
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (Alt + the arrow keys move the card its grip drags) -->
<article bind:this={card} class="entry" class:wide data-row onkeydown={key}>
  <header class="part" class:open={heading}>
    {#if section.entries.length > 1}<button type="button" class="grip" aria-label={`Move ${name}. Alt and the arrow keys also move it`} onpointerdown={(event) => dragging(event, move)}><Icon name="grip" size={14} /></button>{/if}
    {#if heading}<Heading {desk} {section} {entry} />
    {:else}<h3><button type="button" class="say" title="Edit the heading" onclick={() => desk.select({ kind: "head", id: addressed(entry.at) })}><Rich text={name} /></button></h3>{/if}
    <div class="tools">
      {#if off.length}<button type="button" class="quiet choice" aria-expanded={wide} onclick={() => (more = !wide)}>{wide ? "Fewer" : `${off.length} unused`}</button>{/if}
      {#if !entry.roles.length && !isSchool(section)}
        {#if entry.spare?.length}
          <Popover bind:open={adding} label="Add a line" role="menu" placement="bottom-end">
            {#snippet trigger(props)}<button type="button" class="icon-button" aria-label="Add a line" title="Add a line" {...props}><Icon name="plus" size={15} /></button>{/snippet}
            <div class="menu">
              <button type="button" role="menuitem" class="choice" onclick={() => add("", [])}><b>New line</b></button>
              {#each entry.spare as fact (fact.id)}<button type="button" role="menuitem" class="choice" onclick={() => add(fact.text, [fact.id])}>{fact.text}</button>{/each}
            </div>
          </Popover>
        {:else}<button type="button" class="icon-button" aria-label="Add a line" title="Add a line" onclick={() => add("", [])}><Icon name="plus" size={15} /></button>{/if}
      {/if}
    </div>
  </header>
  <div class="told"><Problems {desk} found={desk.about(entry.at)} /></div>
  <ul>{#each on as line, i (addressed(line.at))}<LineRow {desk} {entry} {line} at={i} of={on.length} {reorder} />{/each}</ul>
  {#each entry.roles as role (addressed(role.at))}
    <h4><Rich text={role.title} /></h4>
    <ul>{#each role.lines as line (addressed(line.at))}<LineRow {desk} entry={role} {line} />{/each}</ul>
  {/each}
  {#if wide}<ul>{#each off as line (addressed(line.at))}<LineRow {desk} {entry} {line} />{/each}</ul>{/if}
</article>

<style>
  .entry {
    padding: 6px 0 10px;
  }
  header {
    position: relative;
    display: flex;
    align-items: baseline;
    gap: 12px;
  }
  h3 {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: inherit;
    line-height: inherit;
    text-wrap: pretty;
  }
  h3 button {
    font: inherit;
  }
  h4 {
    margin: 0;
    padding: 4px 20px 0 24px;
    color: var(--muted);
    font-size: inherit;
    font-weight: 600;
  }
  ul {
    position: relative;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .told:not(:empty) {
    padding: 0 20px 6px 24px;
  }
  header:hover .grip {
    opacity: 1;
  }
  .tools {
    display: flex;
    flex: none;
    align-items: center;
    align-self: start;
    opacity: 0;
    transition: opacity var(--motion-ms, 140ms) ease;
  }
  .entry:hover .tools,
  .tools:is(:focus-within, :has([aria-expanded="true"])) {
    opacity: 1;
  }
  @media (pointer: coarse) {
    .tools {
      opacity: 1;
    }
  }
</style>
