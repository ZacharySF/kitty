<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Template } from "../../lib/home/templates";
  import TemplatePreview from "../../lib/home/TemplatePreview.svelte";
  import AppFrame from "../mock/AppFrame.svelte";
  import { TODAY_HOME } from "../mock/data";
  import HomeMock from "../mock/HomeMock.svelte";
  import { GROUPS, SAMPLE, TEMPLATES, templatesIn, tonesOf } from "../mock/library";
  import QuestionCard from "../QuestionCard.svelte";
  import Screen from "../Screen.svelte";
  import { question } from "../spec";

  /* Section 3: template cards. The library drawn as a page of cards. */
  const study = templatesIn("study");
  const featured = TEMPLATES.slice(0, 8);
</script>

{#snippet todayPills()}
  <AppFrame><HomeMock side="left" body="templates" columns={TODAY_HOME.columns} tones={TODAY_HOME.tones} /></AppFrame>
{/snippet}

{#snippet abstract(template: Template)}
  <div class="abstract" style:--cols={template.home.columns.length}>
    {#if template.home.panel}<i class="rika-block" class:right={template.home.rika_side === "right"}></i>{/if}
    {#each template.home.columns as items, index (index)}
      <span class="col">{#each items as id, row (id)}<i style:background={`var(--c${((index * 3 + row) % 6) + 1})`}></i>{/each}</span>
    {/each}
  </div>
{/snippet}

{#snippet card(template: Template, kind: string)}
  <div class="tcard" class:words={kind === "D"}>
    {#if kind === "A"}<TemplatePreview {template} />
    {:else if kind === "B"}
      <div class="live"><Screen plain width={1300} height={760}><HomeMock side={template.home.panel ? template.home.rika_side : "none"} columns={template.home.columns} tones={tonesOf(template)} /></Screen></div>
    {:else if kind === "C"}{@render abstract(template)}{/if}
    <b>{template.name}</b>
    {#if kind !== "C"}<span class="muted">{template.about}</span>{/if}
  </div>
{/snippet}

{#snippet page(head: string, body: Snippet)}
  <AppFrame>
    <div class="library">
      <h1>{head}</h1>
      {@render body()}
    </div>
  </AppFrame>
{/snippet}

{#snippet chips()}
  <div class="pills">{#each GROUPS as group, index (group.id)}<span class="pill" class:on={index === 1}>{group.label}</span>{/each}</div>
{/snippet}

{#snippet q6(k: string)}
  {#if k === "today"}{@render todayPills()}
  {:else}
    {#snippet grid()}
      <div class="grid" class:list={k === "D"}>{#each SAMPLE as template (template.id)}{@render card(template, k)}{/each}</div>
    {/snippet}
    {@render page("Templates", grid)}
  {/if}
{/snippet}

{#snippet q7(k: string)}
  {#if k === "today"}{@render todayPills()}
  {:else if k === "A"}
    {#snippet all()}{@render chips()}<div class="grid four">{#each study as template (template.id)}{@render card(template, "A")}{/each}</div>{/snippet}
    {@render page("Templates · 41", all)}
  {:else if k === "B"}
    {#snippet some()}
      <p class="eyebrow">Featured</p>
      <div class="grid four">{#each featured as template (template.id)}{@render card(template, "A")}{/each}</div>
      <span class="text-button more">More templates (33)</span>
    {/snippet}
    {@render page("Templates", some)}
  {:else if k === "C"}
    {#snippet search()}
      <div class="search"><span class="muted">Search 41 templates…</span><kbd>/</kbd></div>
      {@render chips()}
      <div class="grid four">{#each study as template (template.id)}{@render card(template, "A")}{/each}</div>
    {/snippet}
    {@render page("Templates", search)}
  {/if}
{/snippet}

<QuestionCard section="cards" q={question("q6")} mock={q6} />
<QuestionCard section="cards" q={question("q7")} mock={q7} />

<style>
  .library {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 18px;
    padding: 20px 40px;
    overflow: hidden;
  }
  h1 {
    margin: 0;
    font: 400 36px / 1.15 var(--font-title);
  }
  .pills {
    display: flex;
    gap: 8px;
  }
  .pill {
    font-size: 14px;
  }
  .pill.on {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 18%, transparent);
    color: var(--ink);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 20px;
  }
  .grid.four {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .grid.list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px 32px;
  }
  .tcard {
    display: grid;
    align-content: start;
    gap: 6px;
    padding: 12px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-card, 12px);
    font-size: 15px;
  }
  .tcard.words {
    padding: 16px 18px;
    font-size: 17px;
  }
  .muted {
    color: var(--muted);
  }
  .live {
    border-radius: 8px;
    overflow: hidden;
    outline: 1px solid var(--hairline);
  }
  .abstract {
    display: flex;
    gap: 8px;
    height: 180px;
    padding: 10px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--ink) 5%, transparent);
  }
  .rika-block {
    flex: 0 0 30%;
    border-radius: 6px;
    background: color-mix(in srgb, var(--accent) 40%, transparent);
  }
  .rika-block.right {
    order: 9;
  }
  .col {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .col i {
    flex: 1;
    border-radius: 6px;
    opacity: 0.55;
  }
  .more {
    align-self: center;
    font-size: 15px;
    color: var(--ink);
  }
  .search {
    display: flex;
    justify-content: space-between;
    align-items: center;
    width: 520px;
    padding: 12px 16px;
    border: 1px solid var(--border);
    border-radius: var(--r-control);
    font-size: 15px;
  }
  kbd {
    padding: 1px 6px;
    border: 1px solid var(--border);
    border-radius: 5px;
    font: 12px var(--font-mono);
  }
</style>
