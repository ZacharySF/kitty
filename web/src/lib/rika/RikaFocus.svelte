<script lang="ts">
  import Icon from "../Icon.svelte";
  import { activeModules } from "../modules.svelte";
  import { rikaFocus } from "./focus.svelte";
  import { cleanFocus, focusSuggestions } from "./rika";
  import { rika } from "./session.svelte";

  /**
   * Above Rika's field: what is open, which her next message is told about (focus.svelte.ts), with an × to leave it out
   * of that one message, and a few things worth asking about it. Nothing shows while nothing is open.
   */
  const item = $derived(cleanFocus(rikaFocus.item));
  const suggestions = $derived(rikaFocus.skip ? [] : focusSuggestions(item?.kind, activeModules.enabled).slice(0, 2));
</script>

{#if item}
  {#if suggestions.length}<div class="suggestions" role="group" aria-label="Ask about this">
      {#each suggestions as suggestion (suggestion)}<button type="button" class="button" disabled={rika.streaming} onclick={() => void rika.send(suggestion)}>{suggestion}</button>{/each}
    </div>{/if}
  <div class="rika-focus">
    <span class="title" class:skipped={rikaFocus.skip} title={item.detail ? `${item.title}, ${item.detail}` : item.title}><span class="sr-only">{rikaFocus.skip ? "Not sharing" : "Looking at"}</span>{` ${item.title}`}</span>
    {#if rikaFocus.skip}<button type="button" class="text-button" onclick={() => (rikaFocus.skip = false)}>Share</button>
    {:else}<button type="button" class="icon-button" aria-label={`Don't share ${item.title} with the next message`} title="Leave it out of the next message" onclick={() => (rikaFocus.skip = true)}><Icon name="close" size={13} /></button>{/if}
  </div>
{/if}

<style>
  .rika-focus {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    min-height: 34px;
    padding-left: 3px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  /* What she looks at, by the accent's square. */
  .rika-focus::before {
    content: "";
    flex: none;
    width: 6px;
    height: 6px;
    margin-right: 3px;
    border-radius: min(2px, var(--r-panel));
    background: var(--accent);
  }
  .rika-focus:has(.skipped)::before {
    background: var(--subtle);
  }
  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .skipped {
    color: var(--subtle);
    text-decoration: line-through;
  }
  .suggestions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding-top: 10px;
  }
  :global(:root body) .suggestions .button {
    padding-inline: 10px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  :global(:root body) .suggestions .button:hover:not(:disabled) {
    color: var(--ink);
  }
  @media (max-width: 760px) {
    .suggestions .button + .button {
      display: none;
    }
  }
</style>
