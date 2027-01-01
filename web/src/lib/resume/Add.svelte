<script lang="ts">
  import type { Desk } from "./desk.svelte";
  import { addressed, entryWord, freshName, unprinted } from "./parts";
  import { plain } from "./marks";
  import type { Doc, Entry, Line, Section, Step } from "./types";

  /** What could be on the page and is not: lines other resumes print, facts no line uses, projects and jobs, and new ones of each. */
  let { desk, doc }: { desk: Desk; doc: Doc } = $props();

  /** Sections a resume may have, each with what it starts with. */
  const USUAL: [string, object][] = [
    ["Summary", { text: "Two lines on what you do and what you want to do next." }],
    ["Education", { entries: [{ title: "Degree", org: "School" }] }],
    ["Skills", { groups: [{ label: "Tools", items: ["Skill"] }] }],
    ["Projects", { entries: [{ title: "New project" }] }],
    ["Experience", { entries: [{ title: "New job", org: "Employer" }] }],
    ["Certifications", { items: ["New line"] }],
    ["Awards", { items: ["New line"] }],
    ["Volunteering", { entries: [{ title: "Role", org: "Organisation" }] }],
  ];
  const sections = $derived(USUAL.filter(([title]) => !doc.sections.some((section) => section.title.toLowerCase().includes(title.toLowerCase()))));
  const entries = $derived(doc.sections.flatMap((section) => section.entries).map((entry) => ({ entry, lines: entry.lines.filter((line) => !line.on && line.text.trim()), facts: entry.spare ?? [] })).filter((one) => one.lines.length || one.facts.length));
  const names = (entry: Entry) => entry.lines.filter((line) => line.on).map((line) => line.name);

  const print = (entry: Entry, line: Line) => desk.put({ do: "set", at: entry.chosen, value: [...names(entry), line.name] }, addressed(line.at));
  function say(entry: Entry, text: string, from: string): void {
    const value = { text, from: [from] };
    if (!entry.block) return desk.put({ do: "insert", at: entry.bullets, index: entry.lines.length, value }, addressed([...entry.bullets, entry.lines.length, "text"]));
    const name = freshName(entry.lines);
    const row = entry.lines[0].whole.slice(0, -1);
    desk.put([{ do: "insert", at: row, index: name, value }, { do: "set", at: entry.chosen, value: [...names(entry), name] }], addressed([...row, name, "text"]));
  }
  function enter(section: Section, value: object): void {
    const index = section.entries.length;
    desk.put({ do: "insert", at: section.entries_at, index, value }, "use" in value ? undefined : addressed([...section.entries_at, index, "title"]));
  }
  function start(title: string, value: object): void {
    const index = doc.sections.length;
    const step: Step = { do: "insert", at: [doc.id, "sections"], index, value: { title, ...value } };
    const [kind] = Object.keys(value);
    desk.put(step, addressed([doc.id, "sections", index, ...(kind === "entries" ? ["entries", 0, "title"] : kind === "groups" ? ["groups", 0, "label"] : kind === "items" ? ["items", 0] : ["text"])]));
  }
</script>

<div class="add">
  {#each entries as { entry, lines, facts } (entry.key)}
    <section>
      <h3>{plain(entry.title)}</h3>
      {#each lines as line (line.name)}<button type="button" class="choice" title={line.also.length ? undefined : "No resume prints it now"} onclick={() => print(entry, line)}>{plain(line.text)}</button>{/each}
      {#each facts as fact (fact.id)}<button type="button" class="choice fact" title="One of your facts, as a line" onclick={() => say(entry, fact.text, fact.id)}>{fact.text}</button>{/each}
    </section>
  {/each}
  {#each doc.sections.filter((section) => section.entries.length) as section (section.key)}
    <section>
      <h3>{section.title}</h3>
      {#each unprinted(doc, section) as block (block.name)}<button type="button" class="choice" onclick={() => enter(section, { use: block.name })}>{block.title}</button>{/each}
      <button type="button" class="choice fact" onclick={() => enter(section, { title: `New ${entryWord(section)}` })}>New {entryWord(section)}</button>
    </section>
  {/each}
  {#if sections.length}
    <section>
      <h3>A new section</h3>
      <div>{#each sections as [title, value] (title)}<button type="button" class="button" onclick={() => start(title, value)}>{title}</button>{/each}</div>
    </section>
  {/if}
</div>

<style>
  .add {
    display: grid;
    gap: 20px;
    padding: 4px 20px 48px;
  }
  section {
    display: grid;
    gap: 2px;
  }
  h3 {
    margin: 0 0 4px;
    color: var(--ink);
    font-size: calc(var(--fs-control) + 2px);
    font-weight: 600;
  }
  .choice {
    margin-inline: -10px;
    padding: 7px 10px;
    border-radius: min(10px, var(--r-card));
    background: none;
    color: var(--ink);
    text-align: start;
    overflow-wrap: anywhere;
  }
  .choice:hover {
    background: color-mix(in srgb, var(--ink) 6%, transparent);
  }
  .fact {
    color: var(--muted);
  }
  div > :global(.button) {
    margin: 0 8px 8px 0;
  }
</style>
