<script lang="ts">
  import { inHead, type Bit } from "./bits";
  import type { Desk } from "./desk.svelte";
  import { brief, count, isSchool, split } from "./parts";
  import type { Field, Place } from "./types";

  /** What there is to know about the open piece, under it: a wording Rika left, what the checks say, a row that could be won back, what a heading does not say yet. */
  let { desk, bit, place, facts }: { desk: Desk; bit: Bit; place: Place | undefined; /** What the line rests on is shown. */ facts: boolean } = $props();

  const PARTS = [["implemented", "I built it"], ["designed", "I designed it"], ["contributed", "I did part of it"], ["assisted", "I helped"], ["owned", "It was all mine"], ["led", "I led it"]];
  let asking = $state(false);
  const line = $derived(bit.line);
  const found = $derived(bit.kind === "section" ? [] : desk.about(bit.part).filter((one) => one.level !== "info"));
  /** A last row that holds only a word or two: a few letters less win the row back. */
  const spills = $derived(line && place && place.rows > 1 && place.fill < 0.3 ? place.chars : 0);
  const entry = $derived(inHead(bit) ? bit.entry : undefined);
  const open = $derived.by(() => {
    if (!entry) return [];
    const all: [Field, string][] = [["org", "Organisation"], ["tags", "Tools"], ["location", "Place"], ["url", "Link"], ["note", "Note"]];
    const role = !bit.section!.entries.includes(entry); // one of several at the same employer has a title, dates and a note
    return all.filter(([field]) => !entry.values[field].length && !(field === "tags" && isSchool(bit.section!)) && (!role || field === "note"));
  });
  function write(field: Field, text: string): void {
    if (text.trim()) desk.write(entry!.fields[field], field === "tags" ? split(text) : text);
  }
  /** Typing in one of these is not typing on the sheet; Escape and Enter go back there. */
  function key(event: KeyboardEvent & { currentTarget: HTMLInputElement }): void {
    event.stopPropagation();
    if (event.key !== "Escape" && event.key !== "Enter") return;
    event.preventDefault();
    if (event.key === "Escape") event.currentTarget.value = "";
    desk.select(bit.id);
  }
</script>

{#each line?.ideas ?? [] as idea (idea.id)}
  <button type="button" class="wording" title={`${idea.why ? `${idea.why}. ` : ""}Tab takes it, Escape refuses it`} aria-label={`Rika suggests: ${idea.text}`} onclick={() => void desk.answer(idea, true)}>{idea.text}</button>
{/each}
{#each found as one (one.message)}<p title={one.message}>{brief(one)}</p>{/each}
{#if line && desk.unknown(found)}
  <p class="row">
    {#if asking}{#each PARTS as [role, said] (role)}<button type="button" onclick={() => void desk.confirm(line, role)}>{said}</button>{/each}
    {:else}<button type="button" title="Adds it to your facts" onclick={() => (asking = true)}>It is true</button>{/if}
  </p>
{/if}
{#if spills}<p>Cut {count(spills, "character")} to win back a row</p>{/if}
{#if facts && line}
  {#each line.facts as fact (fact.id)}<p title={fact.source}>{fact.text}</p>{:else}<p>No fact stands behind it yet</p>{/each}
  {#if bit.entry?.careful}<p>Careful: {bit.entry.careful}</p>{/if}
{/if}
{#if entry && (open.length || !entry.dates)}
  <p class="row">
    {#each open as [field, name] (field)}<input aria-label={name} placeholder={name} spellcheck="false" onkeydown={key} onchange={(event) => write(field, event.currentTarget.value)} />{/each}
    {#if !entry.dates}<input aria-label="Dates" placeholder="Dates" title="Jan 2026 – Present" spellcheck="false" onkeydown={key} onchange={(event) => void desk.date(entry, event.currentTarget.value)} />{/if}
  </p>
{/if}

<style>
  .wording {
    display: block;
    padding: 1px 0 2px;
    border: 0;
    background: none;
    color: #beafea;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .wording:hover {
    color: #d8cdf7;
  }
  p {
    margin: 0;
    padding: 1px 0;
    color: #86868b;
    font: 7.9px / 12px var(--font-ui, sans-serif);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 12px;
  }
  .row button {
    padding: 0;
    border: 0;
    background: none;
    color: #c7c7cc;
    font: inherit;
    cursor: pointer;
  }
  .row button:hover {
    color: #fff;
  }
  input {
    width: 64px;
    min-height: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    outline: 0;
    background: none;
    color: #f5f5f7;
    font: inherit;
    caret-color: #f5f5f7;
  }
  input:focus {
    width: 130px;
  }
  input::placeholder {
    color: #86868b;
  }
</style>
