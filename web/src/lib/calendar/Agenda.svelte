<script lang="ts">
  import EmptyState from "../EmptyState.svelte";
  import Icon from "../Icon.svelte";
  import type { Acts } from "./acts";
  import { dateAt } from "./dates";
  import EventDelete from "./EventDelete.svelte";
  import type { Item } from "./items";
  import TaskCheck from "./TaskCheck.svelte";

  /** A month of days, one after the other, those that hold something: a day beside its rows. */
  let { days, today, items, acts, onday }: {
    days: string[];
    today: string;
    items: (day: string) => Item[];
    acts: Acts;
    onday: (day: string) => void;
  } = $props();
  const title = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, { ...options, timeZone: "UTC" }).format(dateAt(day));
</script>

<div class="agenda" role="region" aria-label="Agenda">
  {#each days.filter((day) => items(day).length) as day (day)}
    <section class:today={day === today}>
      <h2><button type="button" onclick={() => onday(day)} aria-label={`Open ${title(day, { weekday: "long", month: "long", day: "numeric" })}`}
        >{title(day, { weekday: "short" })} <strong>{title(day, { month: "short", day: "numeric" })}</strong></button></h2>
      <div>
        {#each items(day) as item (item.key)}
          {@const event = acts.event(item.of)}{@const task = acts.task(item.of)}
          <div class="row" class:done={item.done} class:past={item.past} class:picked={acts.picked === item.of} data-event={item.of} style:--block={item.color}>
            {#if task}<TaskCheck {task} ontoggle={() => acts.tick(task)} />{/if}
            <button type="button" aria-current={acts.picked === item.of ? "true" : undefined} onclick={(click) => acts.open(item.of, click)}>
              {#if event}<i></i>{/if}<strong>{item.title}{#if event?.rrule}<span class="mark" role="img" aria-label="Repeats" title="Repeats"><Icon name="refresh" size={12} /></span>{/if}</strong>
              {#if event}<span class="where">{event.location}</span>{/if}<span class="when">{event ? item.when || "All day" : item.when}</span>
            </button>
            {#if task || (event && !acts.locked(event))}<EventDelete title={item.title} ondelete={() => acts.remove(item.of)} />{/if}
          </div>
        {/each}
      </div>
    </section>
  {:else}<EmptyState title="Nothing scheduled" />{/each}
</div>

<style>
  section {
    display: grid;
    grid-template-columns: 148px minmax(0, 1fr);
    margin-bottom: 14px;
  }
  h2 {
    margin: 0;
    font-size: var(--fs-control);
    font-weight: 400;
  }
  h2 button {
    min-height: 40px;
    padding: 0 0 0 var(--pad);
    background: none;
    color: var(--subtle);
    font: inherit;
    text-align: left;
  }
  h2 strong {
    font-weight: 400;
  }
  h2 button:hover,
  .today h2 button {
    color: var(--ink);
  }
  .row {
    position: relative;
    display: flex;
    align-items: center;
    min-height: 40px;
  }
  .row:hover {
    background: var(--wash);
  }
  .picked {
    outline: 2px solid var(--ink);
    outline-offset: -2px;
  }
  .row > button:not(:global(.event-x)) {
    display: grid;
    flex: 1;
    align-self: stretch;
    align-items: center;
    grid-template-columns: 17px minmax(0, 1fr) auto 148px;
    gap: 12px;
    min-width: 0;
    padding: 0 32px 0 12px;
    background: none;
    text-align: left;
  }
  .row > :global(.task-check) {
    margin-left: 4px;
  }
  /* The window draws its scrollbar over the right edge. */
  .row > :global(.event-x) {
    right: 14px;
  }
  .row > :global(.task-check + button) {
    grid-template-columns: minmax(0, 1fr) 148px;
  }
  i {
    justify-self: center;
    width: 2px;
    height: 18px;
    background: var(--block);
  }
  strong {
    overflow: hidden;
    font-weight: 400;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .past strong,
  .where,
  .when {
    color: var(--subtle);
  }
  .past i {
    opacity: 0.5;
  }
  .done strong {
    text-decoration: line-through;
  }
  .where,
  .when {
    font-size: var(--fs-label);
    white-space: nowrap;
  }
  .mark {
    display: inline-grid;
    margin-left: 6px;
    color: var(--subtle);
    vertical-align: -2px;
  }
  @container calendar (max-width: 560px) {
    section {
      grid-template-columns: minmax(0, 1fr);
    }
    h2 button {
      min-height: 36px;
      padding: 8px 14px 0;
    }
    .where {
      display: none;
    }
    .row > button:not(:global(.event-x)) {
      grid-template-columns: 17px minmax(0, 1fr) auto;
      padding-inline: 14px;
    }
    .row > :global(.task-check) {
      margin-left: 6px;
    }
    .row > :global(.task-check + button) {
      grid-template-columns: minmax(0, 1fr) auto;
      padding-left: 12px;
    }
  }
</style>
