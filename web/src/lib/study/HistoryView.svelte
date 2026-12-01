<script lang="ts">
  import HistoryNav from "./HistoryNav.svelte";
  import SessionEditor from "./SessionEditor.svelte";
  import { localDay, localTime } from "./planning";
  import { UNASSIGNED_COLOR, minutesLabel, type Session, type Workspace } from "./types";

  /**
   * The period's study records as a compact list, grouped by day, with the picked record open
   * for editing beside it. With `logging` (or no record to pick) the editor logs a new one.
   */
  let { data, period, date, onnavigate, subjectId, projectId, disabled, change, ondelete, logging = $bindable(false) }: {
    data: Workspace;
    period: "week" | "month";
    date: string;
    onnavigate: (anchor: string, period?: "week" | "month") => void;
    /** Defaults for a new record. */
    subjectId: string;
    projectId: string;
    disabled: boolean;
    change: (path: string, body: unknown) => Promise<boolean>;
    ondelete: (session: Session) => Promise<boolean>;
    logging?: boolean;
  } = $props();

  let picked = $state<number | null>(null);
  /** A just-logged record's start: it is picked once it shows in the list. */
  let landed = $state<number | null>(null);
  /** Bumped by Cancel, so the editor starts again from the saved record. */
  let resets = $state(0);

  const current = $derived(
    data.sessions.find((item) => item.id === picked)
      ?? (landed === null ? undefined : data.sessions.find((item) => Date.parse(item.started_at) === landed))
      ?? data.sessions[0],
  );
  const editing = $derived(logging || !current ? null : current);
  const subjectOf = (id: number | null) => data.subjects.find((item) => item.id === id);
  const conceptOf = (id: number | null) => data.projects.find((item) => item.id === id);
  /** What a row is about: its concept, else the first line of its notes. */
  const topic = (session: Session) =>
    conceptOf(session.project_id)?.name || session.notes.split("\n")[0].trim() || (session.source === "focus" ? "Focus session" : "Logged study");
  const dayTitle = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
  const rows = $derived(data.sessions.map((session) => ({ session, day: localDay(session.started_at, session.timezone || "UTC") })));

  function pick(session: Session) {
    picked = session.id;
    landed = null;
    logging = false;
  }
  function closed(saved?: string) {
    if (!saved) {
      if (logging) logging = false;
      else resets++;
      return;
    }
    if (!logging) return;
    logging = false;
    picked = null;
    landed = Date.parse(saved);
    // Show the new record's period, where it is picked.
    const day = localDay(saved, data.stats.timezone || "UTC");
    if (day < data.stats.history.start || day >= data.stats.history.end) onnavigate(day);
  }
  async function remove(session: Session) {
    if (await ondelete(session)) picked = null;
  }
</script>

<div class="history">
  <section class="list" aria-label="Study records">
    <HistoryNav stats={data.stats} {period} {date} {onnavigate} onlog={() => (logging = true)} />
    {#if rows.length}
      <ul class="rows">
        {#each rows as { session, day }, index (session.id)}
          {@const subject = subjectOf(session.subject_id)}
          {#if index === 0 || rows[index - 1].day !== day}<li class="day">{dayTitle(day)}</li>{/if}
          <li>
            <button type="button" class="record" aria-current={!logging && session.id === current?.id ? "true" : undefined} onclick={() => pick(session)}
              title={session.period_seconds !== session.duration_seconds ? `${minutesLabel(session.period_seconds)} in this ${period}` : undefined}>
              <span class="dot" style:background={subject?.color || UNASSIGNED_COLOR}></span>
              <span class="topic">{topic(session)}</span>
              <span class="subject">{subject?.name || "Unassigned"}</span>
              <span class="num muted">{localTime(session.started_at, session.timezone || "UTC")}</span>
              <span class="num minutes">{Math.round(session.duration_seconds / 60)}</span>
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="empty muted">No study records in this {period}.</p>
    {/if}
  </section>
  <div class="docked-editor">
    {#key `${editing?.id ?? "new"}:${editing?.revision ?? 0}:${resets}`}
      <SessionEditor docked session={editing} {data} {subjectId} {projectId} {disabled} {change} onclose={closed} ondelete={remove} />
    {/key}
  </div>
</div>

<style>
  .history {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(290px, 320px);
    min-width: 0;
  }
  .list {
    container: records / inline-size;
    display: grid;
    align-content: start;
    min-width: 0;
    border-right: 1px solid var(--hairline);
  }
  .rows {
    margin: 0;
    padding: 4px 8px 16px;
    list-style: none;
  }
  .day {
    padding: 12px 8px 4px;
    color: var(--muted);
    font: 600 var(--fs-label) / 1.3 var(--font-ui);
  }
  .record {
    display: grid;
    grid-template-columns: 8px minmax(0, 1fr) minmax(0, 110px) 46px 34px;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 32px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--r-item);
    background: transparent;
    color: var(--ink);
    font: 400 var(--fs-control) / 1 var(--font-ui);
    text-align: left;
  }
  .record:hover {
    background: color-mix(in srgb, var(--ink) 5%, transparent);
  }
  .record[aria-current="true"] {
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }
  .topic,
  .subject {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .subject {
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .num {
    font-family: var(--font-code);
    font-variant-numeric: tabular-nums;
  }
  .minutes {
    text-align: right;
  }
  .list .empty {
    margin: 0;
    padding: 24px 16px;
  }
  .docked-editor {
    position: sticky;
    top: 0;
    align-self: start;
    min-width: 0;
    background: color-mix(in srgb, var(--ink) 2%, transparent);
  }
  @container study (max-width: 720px) {
    .history {
      grid-template-columns: minmax(0, 1fr);
    }
    .list {
      border-right: 0;
      border-bottom: 1px solid var(--hairline);
    }
    .docked-editor {
      position: static;
    }
  }
  @container records (max-width: 380px) {
    .record {
      grid-template-columns: 8px minmax(0, 1fr) 46px 30px;
    }
    .subject {
      display: none;
    }
  }
</style>
