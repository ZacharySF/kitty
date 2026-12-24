<script lang="ts">
  import Icon from "../Icon.svelte";
  import OverflowMenu from "../ui/OverflowMenu.svelte";
  import QuickAdd from "../ui/QuickAdd.svelte";
  import { classWords, formatDay, hoursMinutes, weekDays } from "./planning";
  import type { Collection, Item, Workspace } from "./types";

  /** The classes, each a card in its colour. Pressing one filters Study by it; its round button starts a focus on it at once. */
  let { data, subjectId, disabled, onpick, onstart, onedit, ondelete, oncreate }: {
    data: Workspace;
    subjectId: string;
    disabled: boolean;
    onpick: (id: string) => void;
    onstart: (subject: Item) => void;
    onedit: (kind: Collection, item?: Item, defaults?: Partial<Item>) => void;
    ondelete: (kind: Collection, item: Item) => Promise<boolean>;
    oncreate: (kind: Collection, fields: Record<string, unknown>) => Promise<boolean>;
  } = $props();

  const PALETTE = ["#e0567a", "#4c9be8", "#46b38a", "#e2a33b", "#a07be0", "#e07b4c"];
  /** The next class takes a colour none has yet. */
  const color = $derived(PALETTE.find((tone) => !data.subjects.some((item) => item.color === tone)) ?? PALETTE[data.subjects.length % PALETTE.length]);
  const week = $derived(weekDays(data.stats.days, data.stats.week_start));
  const cards = $derived(data.subjects.map((item) => {
    const minutes = Math.round(week.reduce((sum, day) => sum + (day.subjects.find((part) => part.id === item.id)?.seconds ?? 0), 0) / 60);
    const exam = data.exams.filter((entry) => entry.subject_id === item.id && entry.exam_date! >= data.stats.today).sort((a, b) => a.exam_date!.localeCompare(b.exam_date!))[0];
    return { item, id: String(item.id), ...classWords(item.name ?? ""), exam, week: minutes ? `${hoursMinutes(minutes)} this week` : "Nothing yet this week" };
  }));
</script>

{#snippet add()}
  <QuickAdd label="Add class" placeholder="CHEM 117 General chemistry" placement="bottom-start"
    onsave={(name) => oncreate("subjects", { name, color })} onmore={(name) => onedit("subjects", undefined, { name })}>
    {#snippet trigger(props)}
      {#if cards.length}<button type="button" class="new" {disabled} {...props}><Icon name="plus" size={18} />Add a class</button>
      {:else}<button type="button" class="button primary big" {disabled} {...props}><Icon name="plus" size={16} />Add a class</button>{/if}
    {/snippet}
  </QuickAdd>
{/snippet}

{#if cards.length}
  <ul class="cards" aria-label="Classes">
    {#each cards as { item, id, code, rest, exam, week } (id)}
      <li class="card" class:chosen={subjectId === id} style:--k={item.color}>
        <button type="button" class="cover" aria-label={item.name} aria-pressed={subjectId === id} onclick={() => onpick(subjectId === id ? "" : id)}></button>
        <span class="top"><b title={item.name}>{code}</b>{#if exam}<small title={exam.title}><span>{exam.title}</span> {formatDay(exam.exam_date!, { month: "short", day: "numeric" })}</small>{/if}</span>
        {#if rest}<span class="rest">{rest}</span>{/if}
        <span class="foot">
          <em>{week}</em>
          <span class="more"><OverflowMenu label={`More for ${item.name}`} items={[
            { label: "Name and colour", onselect: () => onedit("subjects", item) },
            { label: "Delete", danger: true, disabled, onselect: () => void ondelete("subjects", item) },
          ]} /></span>
          <button type="button" class="play" aria-label={`Start ${item.name}`} title="Start" {disabled} onclick={() => onstart(item)}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 5.6v12.8a.8.8 0 0 0 1.2.7l10.2-6.4a.8.8 0 0 0 0-1.4L9.2 4.9A.8.8 0 0 0 8 5.6Z" /></svg>
          </button>
        </span>
      </li>
    {/each}
    <li class="last">{@render add()}</li>
  </ul>
{:else}
  <div class="first"><h2>Add a class to start studying</h2>{@render add()}</div>
{/if}

<style>
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 290px), 1fr));
    gap: 14px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .card {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    min-height: 158px;
    padding: 18px;
    border-radius: var(--r-card);
    background: color-mix(in srgb, var(--k) 17%, var(--solid-panel));
    transition: background-color var(--motion-ms, 140ms) var(--motion-ease, ease);
  }
  .card:hover {
    background: color-mix(in srgb, var(--k) 22%, var(--solid-panel));
  }
  .chosen {
    outline: 2px solid var(--k);
    outline-offset: -2px;
  }
  /* The whole card is the press; what stands on it is above. */
  .cover {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: none;
  }
  .top,
  .rest,
  em {
    pointer-events: none;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 12px;
    position: relative;
  }
  b {
    flex: 1 1 auto;
    display: -webkit-box;
    min-width: 0;
    overflow: hidden;
    font: 650 21px / 1.2 var(--font-ui);
    letter-spacing: -0.01em;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  small {
    display: flex;
    flex: 0 1 auto;
    gap: 0.3em;
    min-width: 0;
    max-width: 56%;
    padding: 3px 9px;
    border-radius: calc(var(--r-panel) * 2);
    background: color-mix(in srgb, var(--k) 24%, transparent);
    font-size: 12.5px;
    font-weight: 500;
    white-space: nowrap;
  }
  small span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .rest {
    position: relative;
    overflow: hidden;
    color: var(--muted);
    font-size: 14px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .foot {
    display: flex;
    align-items: center;
    gap: 6px;
    position: relative;
    margin: auto -3px -4px 0;
    padding-top: 12px;
    pointer-events: none;
  }
  .foot > :not(em) {
    pointer-events: auto;
  }
  em {
    flex: 1;
    font-size: 14px;
    font-style: normal;
    font-weight: 500;
  }
  .more {
    opacity: 0;
  }
  .card:hover .more,
  .more:focus-within,
  .more:has(:global([aria-expanded="true"])) {
    opacity: 1;
  }
  @media (hover: none) {
    .more {
      opacity: 1;
    }
  }
  .play {
    display: grid;
    place-items: center;
    flex: none;
    width: 42px;
    height: 42px;
    padding: 0;
    border-radius: min(50%, calc(var(--r-panel) * 99));
    background: var(--k);
    color: color-mix(in srgb, var(--k) 12%, black);
  }
  .play:hover:not(:disabled) {
    background: color-mix(in srgb, var(--k) 84%, white);
  }
  .last {
    display: grid;
  }
  .new {
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 6px;
    width: 100%;
    min-height: 158px;
    border: 1px dashed color-mix(in srgb, var(--ink) 20%, transparent);
    border-radius: var(--r-card);
    background: none;
    color: var(--muted);
    font-size: 14px;
  }
  .new:hover:not(:disabled) {
    background: var(--wash);
    color: var(--ink);
  }
  .first {
    display: grid;
    align-content: center;
    justify-items: center;
    gap: 20px;
    height: 100%;
    padding: 24px;
    text-align: center;
  }
  .first h2 {
    margin: 0;
    font: 650 24px / 1.25 var(--font-ui);
    letter-spacing: -0.015em;
  }
  @media (max-width: 760px) {
    .card {
      min-height: 132px;
    }
    .new {
      min-height: 76px;
    }
  }
</style>
