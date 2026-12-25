<script lang="ts">
  import Icon from "../Icon.svelte";
  import type { ThemeTokens } from "./contract";

  /**
   * Settings → Look: a grid of themes, each a small window drawn in the theme's own colours over its name. As radios
   * they choose the theme in use; as checkboxes, which themes are kept (`locked` always is).
   */
  let { themes, selected, kind, name, label, locked, onpick }: {
    themes: readonly ThemeTokens[];
    selected: readonly string[];
    kind: "radio" | "checkbox";
    name: string;
    label: string;
    locked?: string;
    onpick: (id: string) => void;
  } = $props();
</script>

<div class="themes" role={kind === "radio" ? "radiogroup" : "group"} aria-label={label}>
  {#each themes as item (item.id)}
    {@const on = selected.includes(item.id)}
    <label class:on class={kind}>
      <input type={kind} {name} value={item.id} checked={on} disabled={item.id === locked} onchange={() => onpick(item.id)} />
      <span class="window" style:background={item.roles.void} style:--line={item.roles.line} aria-hidden="true">
        <span class="side" style:background={item.roles.panel}></span>
        <span class="page" style:background={item.roles.panel}>
          <i class="word" style:background={item.roles.ink}></i>
          <span class="marks">{#each [0, 1, 2] as at (at)}<i style:background={item.graph[at]}></i>{/each}</span>
        </span>
      </span>
      {#if kind === "checkbox"}<span class="tick" aria-hidden="true">{#if on}<Icon name="check" size={12} />{/if}</span>{/if}
      <span class="name">{item.label}</span>
    </label>
  {/each}
</div>

<style>
  .themes {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(90px, 1fr));
    gap: 12px 10px;
    padding: 2px 0 16px;
  }
  label {
    position: relative;
    display: grid;
    gap: 6px;
    min-width: 0;
    cursor: pointer;
  }
  /* The real input covers its whole tile, invisible, so clicks and keys reach it. */
  input {
    position: absolute;
    inset: 0;
    z-index: 1;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }
  label input[type="checkbox"] {
    min-width: 100%;
    max-width: none;
    min-height: 100%;
    max-height: none;
  }
  label input:disabled {
    opacity: 0;
    cursor: default;
  }
  .name {
    overflow: hidden;
    color: var(--muted);
    font-size: var(--fs-label);
    line-height: 1.3;
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  :is(.on, label:hover) .name {
    color: var(--ink);
  }
  /* The little window shows the theme's own colours, so they are literal by design. */
  .window {
    display: grid;
    grid-template-columns: 24% minmax(0, 1fr);
    gap: 4px;
    height: 56px;
    padding: 5px;
    border: 1px solid var(--line);
    border-radius: min(8px, var(--r-panel));
    transition: opacity var(--motion-ms, 140ms) ease;
  }
  .side,
  .page {
    border: 1px solid var(--line);
    border-radius: min(4px, var(--r-panel));
  }
  .page {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 6px;
  }
  .word {
    width: 60%;
    height: 3px;
    border-radius: 1px;
    opacity: 0.85;
  }
  .marks {
    display: flex;
    gap: 4px;
  }
  .marks i {
    width: 7px;
    height: 7px;
    border-radius: min(2px, var(--r-panel));
  }
  .radio.on .window,
  label:has(input:focus-visible) .window {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .checkbox:not(.on, :hover, :focus-within) .window {
    opacity: 0.5;
  }
  .tick {
    position: absolute;
    top: 5px;
    right: 5px;
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-chip);
    background: var(--solid-panel);
    color: var(--ink);
  }
</style>
