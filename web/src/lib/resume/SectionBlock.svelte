<script lang="ts">
  import Icon from "../Icon.svelte";
  import Popover from "../ui/Popover.svelte";
  import type { Desk } from "./desk.svelte";
  import { dragging } from "./drag";
  import EntryCard from "./EntryCard.svelte";
  import GroupRow from "./GroupRow.svelte";
  import LineRow from "./LineRow.svelte";
  import { addressed, entryWord, unprinted } from "./parts";
  import type { Doc, Line, Section } from "./types";

  /** One section of a resume. It is moved by its grip, and what it holds can grow. */
  let { desk, doc, section, at }: { desk: Desk; doc: Doc; section: Section; at: number } = $props();
  let choosing = $state(false);

  const word = $derived(entryWord(section));
  const left = $derived(unprinted(doc, section));
  const text = $derived<Line | null>(section.text && { at: section.text.at, whole: section.text.at, name: "", on: true, also: [], text: section.text.value, from: [], key: null, facts: [], ideas: [] });

  function key(event: KeyboardEvent) {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    const to = at + (event.key === "ArrowUp" ? -1 : 1);
    if (to >= 0 && to < doc.sections.length) void desk.moveSection(at, to);
  }
  async function add(value: object) {
    choosing = false;
    const index = section.entries.length;
    await desk.step({ do: "insert", at: section.entries_at, index, value });
    if (!("use" in value)) desk.select({ kind: "head", id: addressed([...section.entries_at, index]) });
  }
  const fresh = () => void add({ title: `New ${word}` });
  async function addItem() {
    const row = section.items[0].whole.slice(0, -1);
    await desk.step({ do: "insert", at: row, index: section.items.length, value: "New line" });
    desk.select({ kind: "line", id: addressed([...row, section.items.length]), place: "list" });
  }
  const addGroup = () => void desk.step({ do: "insert", at: section.groups[0].at.slice(0, -1), index: section.groups.length, value: { label: "More", items: ["Skill"] } });
  function remove() {
    desk.select(null);
    void desk.step({ do: "remove", at: section.at });
    desk.say(`${section.title} is off this resume`, { said: "Undo", then: () => void desk.undo() });
  }
</script>

<section data-row aria-label={section.title}>
  <header>
    {#if doc.sections.length > 1}<button type="button" class="grip" aria-label={`Move ${section.title}. Alt and the arrow keys also move it`} onkeydown={key}
      onpointerdown={(event) => dragging(event, (from, to) => void desk.moveSection(from, to))}><Icon name="grip" size={14} /></button>{/if}
    <h2>{section.title}</h2>
    <div class="tools">
      {#if section.entries.length}
        {#if left.length}
          <Popover bind:open={choosing} label={`Add a ${word}`} role="menu" placement="bottom-end">
            {#snippet trigger(props)}<button type="button" class="icon-button" aria-label={`Add a ${word}`} title={`Add a ${word}`} {...props}><Icon name="plus" size={15} /></button>{/snippet}
            <div class="menu">
              <button type="button" role="menuitem" class="choice" onclick={fresh}><b>New {word}</b></button>
              {#each left as block (block.name)}<button type="button" role="menuitem" class="choice" onclick={() => void add({ use: block.name })}>{block.title}</button>{/each}
            </div>
          </Popover>
        {:else}<button type="button" class="icon-button" aria-label={`Add a ${word}`} title={`Add a ${word}`} onclick={fresh}><Icon name="plus" size={15} /></button>{/if}
      {:else if section.groups.length}<button type="button" class="icon-button" aria-label="Add a row" title="Add a row" onclick={addGroup}><Icon name="plus" size={15} /></button>
      {:else if section.items.length}<button type="button" class="icon-button" aria-label="Add a line" title="Add a line" onclick={() => void addItem()}><Icon name="plus" size={15} /></button>{/if}
      {#if doc.sections.length > 1}<button type="button" class="icon-button" aria-label={`Take ${section.title} off this resume`} title="Take off this resume" onclick={remove}><Icon name="trash" size={15} /></button>{/if}
    </div>
  </header>
  {#if section.entries.length}<div class="entries">{#each section.entries as entry, i (addressed(entry.at))}<EntryCard {desk} {section} {entry} at={i} />{/each}</div>{/if}
  {#each section.groups as group (addressed(group.at))}<GroupRow {desk} {group} alone={section.groups.length === 1} />{/each}
  {#if section.items.length || text}
    <ul>{#each section.items as line (addressed(line.at))}<LineRow {desk} {line} loose={section.items.length > 1} />{/each}{#if text}<LineRow {desk} line={text} />{/if}</ul>
  {/if}
</section>

<style>
  header {
    position: relative;
    display: flex;
    align-items: center;
    min-height: 32px;
    margin-top: 22px;
    padding: 0 20px 0 24px;
  }
  h2 {
    flex: 1;
    margin: 0;
    font-size: calc(var(--fs-control) + 4px);
    font-weight: 650;
  }
  header > .grip {
    left: -2px;
    top: 4px;
  }
  .tools {
    display: flex;
    opacity: 0;
    transition: opacity var(--motion-ms, 140ms) ease;
  }
  header:hover .grip,
  header:hover .tools,
  .tools:is(:focus-within, :has([aria-expanded="true"])) {
    opacity: 1;
  }
  .entries {
    position: relative;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  @media (pointer: coarse) {
    .tools {
      opacity: 1;
    }
  }
</style>
