<script lang="ts">
  import HelpersView from "./HelpersView.svelte";
  import HistoryView from "./HistoryView.svelte";
  import { hoursMinutes } from "./planning";
  import { UNASSIGNED_COLOR, type Session, type StudyTool, type Workspace } from "./types";

  /**
   * Study's Tools tab: a rail switches between History (the period's records beside the picked
   * record's editor) and each helper. Each tool has a letter key; L logs study.
   */
  let {
    data, tool = $bindable("history"), aiText = $bindable(""), period, date, onnavigate,
    subjectId, projectId, disabled, change, ondelete, demo, active, ontemplate, onresult,
  }: {
    data: Workspace;
    tool?: StudyTool;
    aiText?: string;
    period: "week" | "month";
    date: string;
    onnavigate: (anchor: string, period?: "week" | "month") => void;
    subjectId: string;
    projectId: string;
    disabled: boolean;
    change: (path: string, body: unknown) => Promise<boolean>;
    ondelete: (session: Session) => Promise<boolean>;
    demo: boolean;
    active: boolean;
    ontemplate: (template: string) => void;
    onresult: (text: string) => void;
  } = $props();

  const RAIL: { id: StudyTool; name: string; key: string }[] = [
    { id: "history", name: "History", key: "h" },
    { id: "recall", name: "Recall note", key: "c" },
    { id: "reflect", name: "Reflection note", key: "e" },
    { id: "ai", name: "AI suggestions", key: "a" },
  ];
  let logging = $state(false);

  const history = $derived(data.stats.history);
  /** "This week" for the period holding today, else the period itself. */
  const splitLabel = $derived.by(() => {
    if (history.start <= data.stats.today && data.stats.today < history.end) return period === "week" ? "This week" : "This month";
    const start = new Date(`${history.start}T12:00:00Z`);
    return period === "month"
      ? start.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" })
      : `Week of ${start.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" })}`;
  });

  /** The rail's keys and L (Log study); Study calls this outside fields and dialogs. */
  export function handleKey(event: KeyboardEvent): boolean {
    if (event.shiftKey) return false;
    const key = event.key.toLowerCase();
    const item = RAIL.find((entry) => entry.key === key);
    if (!item && key !== "l") return false;
    event.preventDefault();
    tool = item?.id ?? "history";
    if (!item) logging = true;
    return true;
  }
</script>

<div class="tools">
  <nav class="rail" aria-label="Tools">
    <div class="items">
      {#each RAIL as entry (entry.id)}
        <button type="button" class="item" aria-current={tool === entry.id ? "page" : undefined} aria-keyshortcuts={entry.key}
          onclick={() => (tool = entry.id)}>{entry.name}<kbd aria-hidden="true">{entry.key.toUpperCase()}</kbd></button>
      {/each}
    </div>
    {#if history.subjects.length}
      <div class="split">
        <hr class="rule" />
        <p class="label">{splitLabel}</p>
        <ul>
          {#each history.subjects as subject (subject.id ?? "none")}
            <li><span class="dot" style:background={subject.color || UNASSIGNED_COLOR}></span><span class="name">{subject.name}</span><span class="num">{hoursMinutes(Math.round(subject.seconds / 60))}</span></li>
          {/each}
        </ul>
      </div>
    {/if}
  </nav>
  <div class="pane">
    {#if tool === "history"}
      <HistoryView {data} {period} {date} {onnavigate} {subjectId} {projectId} {disabled} {change} {ondelete} bind:logging />
    {:else}
      <HelpersView helper={tool} bind:text={aiText} {demo} {active} {ontemplate} {onresult} />
    {/if}
  </div>
</div>

<style>
  .tools {
    display: grid;
    grid-template-columns: 172px minmax(0, 1fr);
    min-width: 0;
    min-height: 100%;
  }
  .rail {
    position: sticky;
    top: 0;
    align-self: start;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
    padding: 12px 10px;
  }
  .pane {
    display: grid;
    min-width: 0;
    border-left: 1px solid var(--hairline);
  }
  .items {
    display: grid;
    gap: 2px;
  }
  .item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    height: var(--control-h);
    padding: 0 8px;
    border: 0;
    border-radius: var(--r-item);
    background: transparent;
    color: var(--muted);
    font: 500 var(--fs-control) / 1 var(--font-ui);
    white-space: nowrap;
  }
  .item:hover {
    color: var(--ink);
    background: color-mix(in srgb, var(--ink) 5%, transparent);
  }
  .item[aria-current="page"] {
    color: var(--ink);
    background: color-mix(in srgb, var(--accent) 16%, transparent);
  }
  kbd {
    display: inline-grid;
    place-items: center;
    min-width: 18px;
    height: 18px;
    padding: 0 4px;
    box-sizing: border-box;
    border-color: var(--hairline);
    background: transparent;
    color: var(--muted);
    font: 500 var(--fs-chrome) / 1 var(--font-code);
  }
  .rule {
    height: 1px;
    margin: 10px 0;
    border: 0;
    background: var(--hairline);
  }
  .split .label {
    margin: 0;
    padding: 0 8px 4px;
    color: var(--muted);
    font: 600 var(--fs-label) / 1.3 var(--font-ui);
  }
  ul {
    display: grid;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    min-height: 26px;
    padding: 0 8px;
    font: 400 var(--fs-control) / 1.2 var(--font-ui);
  }
  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }
  .name {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .num {
    margin-left: auto;
    color: var(--muted);
    font: 400 var(--fs-label) / 1 var(--font-code);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  /* Narrow: the rail becomes a row of tools above the pane. */
  @container study (max-width: 900px) {
    .tools {
      grid-template-columns: minmax(0, 1fr);
    }
    .rail {
      position: static;
      padding: 8px;
      border-bottom: 1px solid var(--hairline);
    }
    .items {
      display: flex;
      flex-wrap: wrap;
    }
    .split {
      display: none;
    }
    .pane {
      border-left: 0;
    }
  }
</style>
