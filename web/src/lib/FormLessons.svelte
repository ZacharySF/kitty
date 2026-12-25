<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "./api";
  import { dayWords } from "./dayWords";
  import { useWorkspaceContext } from "./workspaceContext.svelte";

  /** What Rika learns when a form stops her (kitty.web_learn): the switch, the facts she needs from you, and what she knows now. */
  let { demo = false }: { demo?: boolean } = $props();
  const pane = useWorkspaceContext();
  type Learning = {
    running: boolean;
    phase: string;
    questions: { id: string; question: string; why: string | null; options: string[] }[];
    auto: boolean;
    waiting: number[];
    blocked: string | null;
    history: { company: string; title: string; at: string | null; lessons: { summary: string; learned: boolean }[] }[];
    error: string | null;
  };
  let learning = $state<Learning | null>(null);
  let answers = $state<Record<string, string>>({});
  let busy = $state(false);
  let error = $state("");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const lessons = $derived((learning?.history ?? []).flatMap((run) => run.lessons.filter((lesson) => lesson.learned && lesson.summary)
    .map((lesson) => ({ text: lesson.summary, at: run.at, company: run.company }))));

  async function load() {
    clearTimeout(timer);
    try {
      learning = await api<Learning>("/learn/status");
      if (pane.active && (learning.running || learning.waiting.length)) timer = setTimeout(() => void load(), 3000);
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  async function act(path: string, body: Record<string, unknown>) {
    busy = true;
    error = "";
    try {
      await api(path, body);
      return true;
    } catch (cause) {
      error = (cause as Error).message;
      return false;
    } finally {
      await load();
      busy = false;
    }
  }
  async function answer(id: string) {
    if (await act("/learn/answer", { id, answer: answers[id] })) delete answers[id];
  }
  async function toggle(box: HTMLInputElement) {
    if (!(await act("/learn/auto", { enabled: box.checked }))) box.checked = !box.checked;
  }
  $effect(() => {
    if (pane.active) void load();
    return () => clearTimeout(timer);
  });
</script>

{#if error || learning?.error}<p class="error-banner" role="alert">{error || learning?.error}</p>{/if}
{#if learning}
  {#each learning.questions as item (item.id)}
    <form class="slab ask" onsubmit={(event) => { event.preventDefault(); void answer(item.id); }}>
      <label for={`learn-${item.id}`}>{item.question}{#if item.why}<small>{item.why}</small>{/if}</label>
      <input id={`learn-${item.id}`} required maxlength="2000" autocomplete="off" list={item.options.length ? `options-${item.id}` : undefined} bind:value={answers[item.id]} />
      {#if item.options.length}<datalist id={`options-${item.id}`}>{#each item.options as option (option)}<option value={option}></option>{/each}</datalist>{/if}
      <button class="button primary" disabled={busy}>Answer</button>
    </form>
  {/each}
  <section class="slab learn" aria-label="Learning">
    <label><span>Learn from forms I correct</span><input type="checkbox" checked={learning.auto} disabled={busy || demo} onchange={(event) => toggle(event.currentTarget)} /></label>
    {#if learning.running}<p>Learning now<button type="button" class="text-button" disabled={busy || learning.phase === "stopping"} onclick={() => act("/learn/stop", {})}>Stop</button></p>
    {:else if learning.auto && learning.blocked && !demo}<p class="warning">Can't learn: {learning.blocked}</p>{/if}
    {#if lessons.length}<details>
        <summary>{lessons.length} {lessons.length === 1 ? "thing" : "things"} learned</summary>
        <ul>{#each lessons as lesson, index (index)}<li>{lesson.text}<small>{lesson.company}{#if lesson.at}{lesson.company ? ", " : ""}{dayWords(lesson.at)}{/if}</small></li>{/each}</ul>
      </details>{/if}
  </section>
{/if}

<style>
  .error-banner,
  p {
    margin: 0;
  }
  .learn,
  .ask {
    display: grid;
    gap: 8px;
    padding: 16px 20px;
  }
  .learn label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    font-size: 15px;
    font-weight: 600;
    cursor: pointer;
  }
  .learn p {
    display: flex;
    align-items: center;
    gap: 12px;
    color: var(--muted);
  }
  .learn .warning {
    color: var(--warning);
  }
  .ask {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .ask label {
    grid-column: 1 / -1;
    font-size: 15px;
    font-weight: 600;
  }
  small {
    display: block;
    color: var(--muted);
    font-size: 13.5px;
    font-weight: 400;
  }
  summary {
    font-size: 13.5px;
    font-weight: 500;
  }
  ul {
    margin: 4px 0 0;
    padding: 0;
    list-style: none;
  }
  li {
    padding: 8px 0;
    overflow-wrap: anywhere;
  }
</style>
