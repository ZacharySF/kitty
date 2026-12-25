<script lang="ts">
  import Icon from "../Icon.svelte";
  import Popover from "../ui/Popover.svelte";
  import type { Desk } from "./desk.svelte";
  import { addressed } from "./parts";
  import SectionBlock from "./SectionBlock.svelte";
  import TopRow from "./TopRow.svelte";
  import type { Doc } from "./types";
  import Writer from "./Writer.svelte";

  /** What a resume says, section by section, with everything known about the open line. */
  let { desk, doc }: { desk: Desk; doc: Doc } = $props();
  let choosing = $state(false);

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
  const left = $derived(USUAL.filter(([title]) => !doc.sections.some((section) => section.title.toLowerCase().includes(title.toLowerCase()))));
  function add(title: string, value: object) {
    choosing = false;
    void desk.step({ do: "insert", at: [doc.id, "sections"], index: doc.sections.length, value: { title, ...value } });
  }
</script>

<div class="about part" class:open={desk.sel?.kind === "about"}>
  {#if desk.sel?.kind === "about"}
    <Writer value={doc.about} waiting={desk.waiting(doc.top.about)} label="What this resume is for" placeholder="What this one is for" ontext={(text) => desk.write(doc.top.about, text)} ondone={() => desk.select(null)} />
  {:else}<button type="button" class="say" title="What this one is for. Not printed" onclick={() => desk.select({ kind: "about", id: "about" })}>{doc.about || "For…"}</button>{/if}
</div>
<TopRow {desk} {doc} />
<div class="sections">{#each doc.sections as section, i (addressed(section.at))}<SectionBlock {desk} {doc} {section} at={i} />{/each}</div>
{#if left.length}
  <div class="more">
    <Popover bind:open={choosing} label="Add a section" role="menu" placement="top-start">
      {#snippet trigger(props)}<button type="button" class="quiet choice" {...props}><Icon name="plus" size={14} />Section</button>{/snippet}
      <div class="menu">{#each left as [title, value] (title)}<button type="button" role="menuitem" class="choice" onclick={() => add(title, value)}>{title}</button>{/each}</div>
    </Popover>
  </div>
{/if}

<style>
  .about {
    margin-top: 14px;
    color: var(--muted);
  }
  .sections {
    position: relative;
  }
  .more {
    padding: 18px 20px 48px 15px;
  }
</style>
