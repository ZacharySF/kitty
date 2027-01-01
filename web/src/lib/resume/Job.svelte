<script lang="ts">
  import { tick } from "svelte";
  import { late, used } from "./asked";
  import type { Desk } from "./desk.svelte";

  /** What the job asks for and the sheet does not say, beside it. A press asks where the person used it, and the answer becomes a line. */
  let { desk, missing, before, left, top }: { desk: Desk; missing: string[]; /** How many words light up on the sheet first. */ before: number; left: number; top: number } = $props();
  let asking = $state("");
  let answer = $state("");
  let box = $state<HTMLInputElement>();

  async function ask(word: string) {
    [asking, answer] = [word, ""];
    await tick();
    box?.focus({ preventScroll: true });
  }
  function key(event: KeyboardEvent) {
    event.stopPropagation();
    if (event.key === "Escape") asking = "";
    if (event.key !== "Enter" || !answer.trim() || !desk.doc) return;
    const done = used(desk.doc, asking, answer);
    asking = "";
    if (!done) return desk.warn("There is no project or job on this resume to say it in.");
    desk.put(done.steps);
    desk.flash(JSON.stringify(done.at));
  }
</script>

<div class="missing" style={`left:${left}px;top:${top}px`}>
  <ul aria-label="Not on the sheet">
    {#each missing as word, i (word)}<li style:animation-delay={`${late(before + i)}ms`}><button type="button" aria-expanded={asking === word} onclick={() => void ask(word)}>{word}</button></li>{/each}
  </ul>
  {#if asking}<label>used it?<input bind:this={box} bind:value={answer} spellcheck="false" autocomplete="off" aria-label={`Where you used ${asking}`} onkeydown={key} /></label>{/if}
</div>

<style>
  .missing {
    position: absolute;
    width: 300px;
    color: #86868b;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    margin-bottom: 12px;
    animation: come 0.3s both;
  }
  @keyframes come {
    from {
      opacity: 0;
    }
  }
  button {
    display: block;
    min-height: 0;
    padding: 0;
    border: 0;
    border-bottom: 2px dotted #6a6a70;
    border-radius: 0;
    background: none;
    color: inherit;
    font: 400 22px / 30px var(--font-ui);
    text-align: start;
    cursor: pointer;
    transition: color 0.2s;
  }
  button:is(:hover, [aria-expanded="true"]) {
    color: #f5f5f7;
  }
  label {
    display: block;
    margin-top: 12px;
    color: inherit;
    font: 15px / 22px var(--font-ui);
  }
  input {
    display: block;
    width: 100%;
    min-height: 0;
    padding: 0;
    border: 0;
    border-bottom: 1px solid #2c2c2e;
    border-radius: 0;
    outline: 0;
    background: none;
    box-shadow: none;
    color: #f5f5f7;
    font: 22px / 34px var(--font-ui);
    caret-color: #f5f5f7;
  }
</style>
