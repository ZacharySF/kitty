<script lang="ts">
  import Icon from "../Icon.svelte";
  import DatePicker from "../ui/DatePicker.svelte";
  import { addDays, classWords, formatDay, hoursMinutes, localDay, localTime, shortDay, subjectOf, weekDays } from "./planning";
  import { UNASSIGNED_COLOR, type Collection, type Item, type Session, type Workspace } from "./types";
  import WeekChart from "./WeekChart.svelte";

  /** Progress: one week of study at a time, its total and chart, its sessions, and every goal. A chosen class shows its own. */
  let { data, subjectId, date, onnavigate, onedit, onsession }: {
    data: Workspace;
    subjectId: string;
    /** The day whose week is asked for; empty for today. */
    date: string;
    onnavigate: (day: string) => void;
    onedit: (kind: Collection, item?: Item, defaults?: Partial<Item>) => void;
    onsession: (session: Session) => void;
  } = $props();
  const id = $props.id();

  const history = $derived(data.stats.history);
  const today = $derived(data.stats.today);
  // Study cannot lie ahead, so the week holding today is the last one.
  const last = $derived(history.end > today);
  const minutes = (seconds: number) => hoursMinutes(Math.round(seconds / 60));
  const range = $derived.by(() => {
    if (last) return "This week";
    const end = addDays(history.end, -1);
    const text = `${formatDay(history.start, { month: "short", day: "numeric" })} – ${history.start.slice(0, 7) === end.slice(0, 7) ? Number(end.slice(8)) : formatDay(end, { month: "short", day: "numeric" })}`;
    return end.slice(0, 4) === today.slice(0, 4) ? text : `${text}, ${end.slice(0, 4)}`;
  });
  const days = $derived(weekDays(history.days, history.start, subjectId));
  const total = $derived(days.reduce((sum, day) => sum + day.seconds, 0));
  const goal = $derived(data.targets.find((item) => item.period === "weekly" && !item.project_id && (subjectId ? String(item.subject_id) === subjectId : item.subject_id == null)));
  const goals = $derived(data.targets.filter((item) => !subjectId || String(item.subject_id) === subjectId));
  const sessions = $derived(data.sessions.filter((session) => !subjectId || String(session.subject_id) === subjectId));
  const topic = (session: Session) => session.notes.split("\n")[0].trim() || data.projects.find((item) => item.id === session.project_id)?.name || (session.source === "focus" ? "Focus" : "Study");
</script>

<section class="progress" aria-label="Progress">
  <div class="week">
    <button type="button" class="icon-button back" aria-label="Previous week" title="Previous week" onclick={() => onnavigate(history.previous)}><Icon name="chevron-right" size={18} /></button>
    <DatePicker id="{id}-jump" label="week" display={range} look="button" action="today" max={today} value={date || today} onpick={onnavigate} />
    <button type="button" class="icon-button" aria-label="Next week" title="Next week" disabled={last} onclick={() => onnavigate(history.next)}><Icon name="chevron-right" size={18} /></button>
  </div>
  <div class="numbers">
    <div>
      <strong data-testid="progress-total">{minutes(total)}</strong>
      {#if goal}<button type="button" title="Edit goal" onclick={() => onedit("targets", goal)}>of {hoursMinutes(goal.minutes ?? 0)}</button>
      {:else}<button type="button" onclick={() => onedit("targets", undefined, { title: classWords(subjectOf(data, Number(subjectId))?.name ?? "Weekly study").code, period: "weekly", minutes: subjectId ? 180 : 600, subject_id: subjectId ? Number(subjectId) : null })}>Set a goal</button>{/if}
    </div>
    <div><strong>{data.stats.daily_streak}</strong><span>{data.stats.daily_streak === 1 ? "day" : "days"} in a row</span></div>
  </div>
  <WeekChart {data} {days} large />
  {#if sessions.length}
    <ul aria-label="Sessions">
      {#each sessions as session (session.id)}
        {@const owner = subjectOf(data, session.subject_id)}
        <li>
          <button type="button" class="session choice" onclick={() => onsession(session)}>
            <i style:background={owner?.color ?? UNASSIGNED_COLOR}></i>
            <span class="topic">{topic(session)}</span>
            {#if !subjectId && owner}<span class="class">{classWords(owner.name ?? "").code}</span>{/if}
            <span class="when">{shortDay(localDay(session.started_at, session.timezone || "UTC"))}, {localTime(session.started_at, session.timezone || "UTC")}</span>
            <span class="length">{minutes(session.duration_seconds)}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
  {#if goals.length}
    <div>
      <h2 id="{id}-goals">Goals</h2>
      <ul aria-labelledby="{id}-goals">
        {#each goals as item (item.id)}
          {@const owner = subjectOf(data, item.subject_id)}
          <li>
            <button type="button" class="session choice" onclick={() => onedit("targets", item)}>
              <i style:background={owner?.color ?? UNASSIGNED_COLOR}></i>
              <span class="topic">{item.title}</span>
              {#if !subjectId && owner}<span class="class">{classWords(owner.name ?? "").code}</span>{/if}
              <span class="length">{hoursMinutes(item.minutes ?? 0)} {item.period === "daily" ? "a day" : "a week"}</span>
            </button>
          </li>
        {/each}
      </ul>
    </div>
  {/if}
</section>

<style>
  .progress {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 26px;
    width: min(100%, 1040px);
    margin-inline: auto;
    padding: 26px 26px 40px;
  }
  .week {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .back {
    margin-left: -6px;
  }
  .back :global(svg) {
    transform: rotate(180deg);
  }
  .numbers {
    display: flex;
    flex-wrap: wrap;
    gap: 18px 56px;
  }
  .numbers > div {
    display: flex;
    align-items: baseline;
    gap: 10px;
  }
  strong {
    font: 650 44px / 1.05 var(--font-ui);
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.035em;
  }
  .numbers :is(button, span) {
    padding: 0;
    background: none;
    color: var(--muted);
    font-size: 15px;
  }
  .numbers button:hover {
    color: var(--ink);
  }
  h2 {
    margin: 0;
    font: 600 15px / 1.3 var(--font-ui);
  }
  ul {
    margin: 4px -12px 0;
    padding: 0;
    list-style: none;
  }
  .session {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 48px;
    padding: 6px 12px;
    border-radius: var(--r-control);
    background: none;
    text-align: left;
  }
  i {
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: min(50%, calc(var(--r-panel) * 99));
  }
  .topic {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 15px;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .class,
  .when {
    flex: none;
    color: var(--muted);
    font-size: 13.5px;
  }
  .class {
    width: 130px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .when {
    width: 140px;
  }
  .length {
    flex: none;
    min-width: 60px;
    font-size: 14px;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }
  @media (max-width: 760px) {
    .progress {
      padding: 14px 14px 28px;
    }
    .numbers {
      gap: 10px 28px;
    }
    strong {
      font-size: 34px;
    }
    .class {
      display: none;
    }
    .when {
      width: auto;
      font-size: 13px;
    }
    .length {
      min-width: 44px;
    }
  }
</style>
