<script lang="ts">
  import { KIND_LABEL, goalHash, type Match } from "./goals";

  /** The morning brief's items: what Rika found and the goal it is for. An item opens that goal, where it can be linked. */
  let { items, onopen }: { items: Match[]; onopen?: (item: Match) => void } = $props();
</script>

<ul class="brief-items">
  {#each items as item (item.id)}
    <li>
      <a href={goalHash(item.goal_id)} onclick={() => onopen?.(item)}>
        <span class="kind">{KIND_LABEL[item.kind]}</span>
        <span class="what"><b>{item.title}</b><small class="goal">{item.goal_title}</small></span>
        {#if item.detail}<span class="when" class:soon={item.urgent}>{item.detail}</span>{/if}
      </a>
    </li>
  {/each}
</ul>

<style>
  .brief-items {
    container-type: inline-size;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  a {
    display: flex;
    align-items: baseline;
    gap: 10px;
    padding-block: 8px;
    color: var(--ink);
    text-decoration: none;
  }
  /* In home's popover the rows are inset with its notes; in the conversation they line up with the text. */
  :global(.rika-brief-popover) a {
    padding-inline: 10px;
  }
  li + li {
    border-top: 1px solid var(--hairline);
  }
  a:hover b,
  a:focus-visible b {
    color: var(--accent);
  }
  .kind {
    flex: none;
    width: 76px;
  }
  .kind,
  .when,
  small {
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .what {
    display: grid;
    flex: 1;
    gap: 2px;
    min-width: 0;
  }
  b {
    font-size: var(--fs-control);
    font-weight: 500;
  }
  b,
  small,
  .when {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .when {
    flex: none;
    max-width: 40%;
  }
  .when.soon {
    color: var(--warning);
  }
  /* In Rika's dock, a popover or a phone: the title, and its detail under it. */
  @container (max-width: 520px) {
    a {
      flex-direction: column;
      align-items: stretch;
      gap: 2px;
    }
    .kind,
    .goal {
      display: none;
    }
    .when {
      max-width: none;
    }
  }
</style>
