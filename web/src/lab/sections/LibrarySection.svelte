<script lang="ts">
  import TemplatePreview from "../../lib/home/TemplatePreview.svelte";
  import { GROUPS, TEMPLATES, sideLabel, startLabel, templatesIn } from "../mock/library";

  /* Section 5: every template, by group, as the reference the cards answer to. */
</script>

<p class="count">{TEMPLATES.length} templates in {GROUPS.length} groups.</p>
{#each GROUPS as group (group.id)}
  <section class="group" id={`library:${group.id}`} aria-labelledby={`library-${group.id}`}>
    <h3 id={`library-${group.id}`}>{group.label} <span class="n">{templatesIn(group.id).length}</span></h3>
    <ul class="grid">
      {#each templatesIn(group.id) as template (template.id)}
        <li class="item">
          <TemplatePreview {template} />
          <b>{template.name}</b>
          <span class="about">{template.about}</span>
          <span class="chips"><span class="chip">{sideLabel(template)}</span><span class="chip">{startLabel(template)}</span></span>
        </li>
      {/each}
    </ul>
  </section>
{/each}

<style>
  .count {
    margin: 0;
    color: var(--muted);
  }
  .group {
    display: grid;
    gap: 14px;
    padding-top: 24px;
    scroll-margin-top: 132px;
  }
  h3 {
    margin: 0;
    font: 600 var(--fs-heading) / 1.3 var(--font-ui);
  }
  .n {
    color: var(--subtle);
    font-weight: 500;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: 20px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .item {
    display: grid;
    align-content: start;
    gap: 6px;
    min-width: 0;
  }
  .about {
    color: var(--muted);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chip {
    padding: 2px 8px;
    border: 1px solid var(--hairline);
    border-radius: 999px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
</style>
