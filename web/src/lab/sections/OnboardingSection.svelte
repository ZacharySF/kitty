<script lang="ts">
  import { Button } from "@nunera/bracket";
  import type { Snippet } from "svelte";
  import TemplatePreview from "../../lib/home/TemplatePreview.svelte";
  import RikaMark from "../../lib/rika/RikaMark.svelte";
  import { GROUPS, byId, templatesIn } from "../mock/library";
  import QuestionCard from "../QuestionCard.svelte";
  import { question } from "../spec";

  /* Section 2: the first run's template step, drawn as the first-run card over the backdrop. */
  const suggested = byId("student");
  const study = templatesIn("study").slice(0, 10);
  const STEPS = { welcome: "Welcome", account: "Account", modules: "Modules", restart: "Restart", template: "Pick a home", tour: "Tour" };
  type Step = keyof typeof STEPS;
  const ORDERS: Record<string, Step[]> = {
    today: ["welcome", "account", "modules", "restart", "tour"],
    A: ["welcome", "account", "modules", "restart", "template", "tour"],
    B: ["welcome", "account", "template", "restart", "tour"],
    C: ["welcome", "account", "template", "modules", "restart", "tour"],
  };
</script>

{#snippet step(count: string, title: string, body: Snippet, wide = false)}
  <div class="first-run">
    <div class="card" class:wide>
      <p class="eyebrow">{count}</p>
      <h1>{title}</h1>
      {@render body()}
    </div>
  </div>
{/snippet}

{#snippet todayBody()}
  <div class="pills">
    {#each ["Studying", "Finding a job", "Building with agents", "Just planning"] as use, index (use)}
      <span class="pill" class:on={index === 0}>{use}</span>
    {/each}
  </div>
  <div class="actions"><Button variant="ghost">Skip</Button><Button>Continue</Button></div>
{/snippet}

{#snippet chips(active = "study")}
  <div class="pills">{#each GROUPS as group (group.id)}<span class="pill" class:on={group.id === active}>{group.label}</span>{/each}</div>
{/snippet}

{#snippet gridBody()}
  {@render chips()}
  <div class="cards">
    {#each study as template (template.id)}
      <div class="pick" class:suggested={template.id === suggested.id}>
        <TemplatePreview {template} />
        <b>{template.name}{#if template.id === suggested.id}<span class="tag">Suggested</span>{/if}</b>
        <span class="muted">{template.about}</span>
      </div>
    {/each}
  </div>
  <div class="actions"><Button variant="ghost">Keep this home</Button><Button>Use Student</Button></div>
{/snippet}

{#snippet listBody()}
  <div class="split">
    <ol class="names">
      {#each GROUPS.slice(0, 3) as group (group.id)}
        <li class="group-name">{group.label}</li>
        {#each templatesIn(group.id).slice(0, 4) as template (template.id)}
          <li class:on={template.id === suggested.id}>{template.name}</li>
        {/each}
      {/each}
    </ol>
    <div class="big"><TemplatePreview template={suggested} /><b>{suggested.name}</b><span class="muted">{suggested.about}</span></div>
  </div>
  <div class="actions"><Button variant="ghost">Keep this home</Button><Button>Use Student</Button></div>
{/snippet}

{#snippet carouselBody()}
  <div class="carousel">
    <span class="peek"><TemplatePreview template={byId("exam-week")} /></span>
    <div class="big"><TemplatePreview template={suggested} /><b>{suggested.name}</b><span class="muted">{suggested.about}</span></div>
    <span class="peek"><TemplatePreview template={byId("stem")} /></span>
  </div>
  <p class="keys"><kbd>←</kbd> <kbd>→</kbd> to move · <kbd>Enter</kbd> to use · 1 of 41</p>
{/snippet}

{#snippet quizBody()}
  <ol class="quiz">
    <li><span class="muted">What do you mostly do?</span><span class="pill on">Study</span></li>
    <li><span class="muted">Where should Rika sit?</span><span class="pill on">Left</span></li>
    <li><span class="muted">Chat or widgets first?</span><span class="pill on">Widgets</span></li>
  </ol>
  <div class="answer"><span class="small"><TemplatePreview template={suggested} /></span><span><b>{suggested.name}</b><br /><span class="muted">{suggested.about}</span></span></div>
  <div class="actions"><Button variant="ghost">See others</Button><Button>Use Student</Button></div>
{/snippet}

{#snippet q4(k: string)}
  {#if k === "today"}{@render step("Step 3 of 5", "What will you use rika! for?", todayBody)}
  {:else if k === "A"}{@render step("Step 5 of 6", "Pick a home", gridBody, true)}
  {:else if k === "B"}{@render step("Step 5 of 6", "Pick a home", listBody, true)}
  {:else if k === "C"}{@render step("Step 5 of 6", "Pick a home", carouselBody, true)}
  {:else if k === "D"}{@render step("Step 5 of 6", "Three questions, one home", quizBody)}
  {/if}
{/snippet}

{#snippet q5(k: string)}
  <div class="first-run">
    <div class="flow">
      <RikaMark size={28} />
      <ol class="steps">
        {#each ORDERS[k] as id, index (id)}
          <li class:template={id === "template"}><span class="num">{index + 1}</span>{STEPS[id]}</li>
        {/each}
      </ol>
      {#if k === "B"}<p class="muted note">No modules question: the home picked brings its modules.</p>{/if}
    </div>
  </div>
{/snippet}

<QuestionCard section="onboarding" q={question("q4")} mock={q4} />
<QuestionCard section="onboarding" q={question("q5")} mock={q5} />

<style>
  .first-run {
    height: 100%;
    display: grid;
    place-items: center;
    padding: 40px;
  }
  .card {
    display: grid;
    gap: 24px;
    width: 900px;
    padding: 44px 52px;
    font-size: 17px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-menu);
    background: var(--solid-void, var(--canvas));
    box-shadow: 0 24px 60px color-mix(in srgb, black 30%, transparent);
  }
  .card.wide {
    width: 1440px;
    padding: 32px 44px;
  }
  .eyebrow {
    margin: 0;
  }
  h1 {
    margin: -12px 0 0;
    font: 400 48px / 1.15 var(--font-title);
  }
  .pills {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .pill {
    font-size: 16px;
  }
  .pill.on {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 18%, transparent);
    color: var(--ink);
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 14px;
  }
  .pick {
    display: grid;
    gap: 6px;
    padding: 10px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-card, 12px);
    font-size: 14px;
  }
  .pick.suggested {
    border-color: var(--accent);
    box-shadow: inset 0 0 0 1px var(--accent);
  }
  .tag {
    margin-left: 8px;
    color: var(--accent);
    font-size: 12px;
    font-weight: 600;
  }
  .muted {
    color: var(--muted);
  }
  .split {
    display: grid;
    grid-template-columns: 280px minmax(0, 1fr);
    gap: 32px;
  }
  .names {
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 15px;
  }
  .names li {
    padding: 5px 10px;
    border-radius: var(--r-control);
  }
  .names .group-name {
    padding-top: 12px;
    color: var(--subtle);
    font-size: 12px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .names li.on {
    background: color-mix(in srgb, var(--accent) 18%, transparent);
  }
  .big {
    display: grid;
    gap: 8px;
    font-size: 16px;
  }
  .carousel {
    display: grid;
    grid-template-columns: 1fr 2.4fr 1fr;
    align-items: center;
    gap: 28px;
  }
  .peek {
    opacity: 0.45;
  }
  .keys {
    margin: 0;
    text-align: center;
    color: var(--muted);
  }
  kbd {
    padding: 1px 6px;
    border: 1px solid var(--border);
    border-radius: 5px;
    font: 12px var(--font-mono);
    color: var(--ink);
  }
  .quiz {
    display: grid;
    gap: 12px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 15px;
  }
  .quiz li {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .answer {
    display: grid;
    grid-template-columns: 320px 1fr;
    gap: 18px;
    align-items: center;
    padding: 14px;
    border: 1px solid var(--accent);
    border-radius: var(--r-card, 12px);
    font-size: 15px;
  }
  .flow {
    display: grid;
    justify-items: center;
    gap: 28px;
  }
  .steps {
    display: flex;
    gap: 12px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 22px;
  }
  .steps li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 14px 22px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-card, 12px);
  }
  .steps li.template {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 18%, transparent);
    font-weight: 600;
  }
  .num {
    color: var(--subtle);
    font-variant-numeric: tabular-nums;
  }
  .note {
    margin: 0;
    font-size: 18px;
  }
</style>
