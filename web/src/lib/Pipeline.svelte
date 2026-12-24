<script lang="ts">
  import { onMount, tick } from "svelte";
  import { api } from "./api";
  import EmptyState from "./EmptyState.svelte";
  import Icon from "./Icon.svelte";
  import Loader from "./Loader.svelte";
  import PageActions from "./PageActions.svelte";
  import { beginDrag } from "./pointerDrag";
  import AddApplication from "./track/AddApplication.svelte";
  import { STAGES, allReminders, cardLine, isOpen, stageLabel, type Card, type Reminder } from "./track/board";
  import JobPanel from "./track/JobPanel.svelte";
  import type { Mail } from "./track/mail";
  import MailPanel from "./track/MailPanel.svelte";
  import Panel from "./track/Panel.svelte";
  import RemindersPanel from "./track/RemindersPanel.svelte";
  import { isSaid, type Run, type Said } from "./track/run";
  import Tile from "./ui/Tile.svelte";
  import UndoBar from "./UndoBar.svelte";
  import { usePageMenu, useWorkspaceContext } from "./workspaceContext.svelte";

  /** Track: what became of every application, a column to a stage. Everything about one stands in the panel beside them. */
  let { demo = false, onchange, onopenjob }: { demo?: boolean; onchange: () => Promise<void>; onopenjob: (id: number) => void } = $props();
  const pane = useWorkspaceContext();
  type Open = { kind: "job"; job: number } | { kind: "mail"; check: boolean } | { kind: "reminders" } | { kind: "closed" };
  let cards = $state<Card[] | null>(null);
  let reminders = $state<Reminder[]>([]);
  let mail = $state<Mail | null>(null);
  let open = $state<Open | null>(null);
  let adding = $state(false);
  let error = $state("");
  let said = $state<Said | null>(null);
  let at = $state<[column: number, row: number]>([0, 0]);
  let page: HTMLElement;
  let drag = $state<{ job: number; x: number; y: number; w: number; stage: string | null } | null>(null);

  const columns = $derived(STAGES.map((stage) => (cards ?? []).filter((card) => card.status === stage.id)));
  const closed = $derived((cards ?? []).filter((card) => !isOpen(card.status)));
  const opened = $derived(open?.kind === "job" ? cards?.find((card) => card.job_id === (open as { job: number }).job) : undefined);
  const dragged = $derived(drag && cards?.find((card) => card.job_id === drag!.job));
  const found = $derived(mail?.proposals.length ?? 0);

  async function load() {
    const read = async () => {
      const [board, list, inbox] = await Promise.all([
        api<{ columns: Record<string, Card[]> }>("/pipeline"), api<{ due: Reminder[]; upcoming: Reminder[] }>("/reminders"), api<Mail>("/mail"),
      ]);
      const found = Object.values(board.columns).flat();
      cards = found;
      // A panel goes with its card (a job deleted elsewhere).
      if (open?.kind === "job" && !found.some((card) => card.job_id === (open as { job: number }).job)) open = null;
      reminders = allReminders(list);
      mail = inbox;
    };
    try {
      await read();
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  onMount(() => void load());

  let queue = Promise.resolve(true);
  let waiting = 0;
  /** Changes run one after another, so quick key presses are never dropped; the columns load again after the last. */
  const run: Run = (work) => {
    waiting += 1;
    error = "";
    queue = queue.then(async () => {
      let done = true;
      try {
        const result = await work();
        if (isSaid(result)) said = result;
      } catch (cause) {
        error = (cause as Error).message;
        done = false;
      }
      waiting -= 1;
      if (!waiting) {
        const kept = error;
        await load();
        error ||= kept;
        await onchange();
      }
      return done;
    });
    return queue;
  };
  $effect(() => {
    if (!said) return;
    const timer = setTimeout(() => (said = null), 10_000);
    return () => clearTimeout(timer);
  });
  function undo() {
    const last = said;
    said = null;
    if (last) void run(last.undo);
  }

  const setStage = (job: number, stage: string) => api(`/jobs/${job}`, { action: "status", value: stage });
  /** The server never records "applied" a second time: every change since then is taken back, the last one first. */
  async function backToApplied(job: number) {
    do await api(`/job-tools/${job}`, { action: "undo" });
    while ((await api<{ application: { status: string } }>(`/jobs/${job}`)).application.status !== "applied");
  }
  async function move(card: Card, stage: string) {
    if (stage === card.status) return;
    cards = cards!.map((item) => (item === card ? { ...item, status: stage } : item));
    void focusCard(card.job_id);
    await run(async () => {
      const back = stage === "applied";
      await (back ? backToApplied(card.job_id) : setStage(card.job_id, stage));
      return { said: `${card.company_name}: ${stageLabel(stage)}`, undo: () => (back ? setStage(card.job_id, card.status) : api(`/job-tools/${card.job_id}`, { action: "undo" })) };
    });
    void focusCard(card.job_id);
  }
  async function focusCard(job: number) {
    await tick();
    if (!open) page.querySelector<HTMLElement>(`[data-job="${job}"]`)?.focus();
  }
  function close() {
    const was = open;
    open = null;
    if (was?.kind === "job") void focusCard(was.job);
  }

  /** On a phone a finger on a card scrolls the page, so a tap is a plain click and the panel changes the stage. */
  let tapping = false;
  function grab(event: PointerEvent, card: Card) {
    tapping = event.pointerType === "touch" && matchMedia("(max-width: 760px)").matches;
    if (tapping) return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const [dx, dy] = [event.clientX - box.left, event.clientY - box.top];
    const place = (x: number, y: number, stage: string | null) => {
      const frame = page.getBoundingClientRect();
      return { job: card.job_id, x: x - frame.left - dx, y: y - frame.top - dy, w: box.width, stage };
    };
    beginDrag(event, {
      start: (x, y) => (drag = place(x, y, null)),
      move: (x, y, stage) => (drag = place(x, y, stage)),
      drop: (stage) => {
        drag = null;
        if (stage) void move(card, stage);
      },
      cancel: () => (drag = null),
      click: () => (open = { kind: "job", job: card.job_id }),
    });
  }

  export async function handleKey(event: KeyboardEvent): Promise<boolean> {
    if (!pane.active || event.ctrlKey || event.metaKey || event.altKey) return false;
    const [column, row] = at;
    const current = columns[column]?.[row];
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (event.key === "Escape" && open) close();
    else if (event.key === "r") void load();
    else if (event.key === "Enter" && current) open = { kind: "job", job: current.job_id };
    else if (!arrow) return false;
    else if (event.shiftKey) {
      const next = STAGES[column + arrow[0]];
      if (current && arrow[0] && next) void move(current, next.id);
    } else {
      let next = column + arrow[0];
      while (arrow[0] && columns[next] && !columns[next].length) next += arrow[0];
      if (!columns[next]) next = column;
      at = [next, Math.max(0, Math.min(columns[next].length - 1, row + arrow[1]))];
      page.querySelector<HTMLElement>(`[data-pipeline="${at[0]}-${at[1]}"]`)?.focus();
    }
    event.preventDefault();
    return true;
  }
  usePageMenu(() => [
    { label: "Check email", icon: "mail", disabled: !mail, onselect: () => (open = { kind: "mail", check: true }) },
    { label: "Reminders", icon: "reminders", onselect: () => (open = { kind: "reminders" }) },
  ]);
</script>

<PageActions><button class="button" onclick={() => (adding = true)}><Icon name="plus" size={15} />Add</button></PageActions>

{#snippet face(card: Card)}
  {@const line = cardLine(card, reminders)}
  <Tile name={card.company_name} size={36} />
  <span class="who"><b>{card.title}</b><span>{card.company_name}</span><small class:soon={line.soon}>{line.text}</small></span>
{/snippet}

<div class="track" class:beside={open} data-fills-window bind:this={page}>
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  <div class="main" class:dragging={!!drag}>
    {#if found}<button type="button" class="slab found" onclick={() => (open = { kind: "mail", check: false })}
        ><Icon name="mail" size={16} />{found} {found === 1 ? "update" : "updates"} from email<Icon name="chevron-right" size={15} /></button
      >{/if}
    {#if !cards}{#if !error}<Loader label="Loading applications…" />{/if}
    {:else if !cards.length}<EmptyState title="Nothing sent yet" level={2} />
    {:else}
      <div class="columns" role="group" aria-label="Applications by stage">
        {#each STAGES as stage, column (stage.id)}
          <section class="slab column" aria-label={stage.label} data-drop={stage.id} class:over={drag?.stage === stage.id} class:none={!columns[column].length}>
            <h2>{stage.label}<small>{columns[column].length}</small></h2>
            <div class="cards">
              {#each columns[column] as card, row (card.job_id)}
                <button type="button" class="card" class:lifted={drag?.job === card.job_id} aria-current={opened === card ? "true" : undefined}
                  data-pipeline={`${column}-${row}`} data-job={card.job_id} onfocus={() => (at = [column, row])} onpointerdown={(event) => grab(event, card)}
                  onclick={(event) => {
                    // Other presses are the drag's; this is a tap, or Space.
                    if (tapping || event.detail === 0) open = { kind: "job", job: card.job_id };
                  }}>{@render face(card)}</button>
              {/each}
            </div>
          </section>
        {/each}
      </div>
      {#if closed.length}<button type="button" class="closed" onclick={() => (open = { kind: "closed" })}>{closed.length} closed</button>{/if}
    {/if}
    {#if drag && dragged}<div class="card ghost" style:left={`${drag.x}px`} style:top={`${drag.y}px`} style:width={`${drag.w}px`} aria-hidden="true">{@render face(dragged)}</div>{/if}
  </div>
  {#if open?.kind === "job" && opened}{#key opened.job_id}<JobPanel card={opened} reminders={reminders.filter((item) => item.job_id === opened.job_id && (item.kind !== "followup" || opened.status === "applied"))}
        {run} onstage={(stage) => move(opened, stage)} onposting={() => onopenjob(opened.job_id)} onclose={close} />{/key}
  {:else if open?.kind === "mail" && mail}<MailPanel {mail} check={open.check} {demo} {run} onclose={close} />
  {:else if open?.kind === "reminders"}<RemindersPanel {reminders} {run} onopen={(job) => (cards?.some((card) => card.job_id === job) ? (open = { kind: "job", job }) : onopenjob(job))} onclose={close} />
  {:else if open?.kind === "closed"}
    <Panel title="Closed" onclose={close}>
      <div class="ended">{#each closed as card (card.job_id)}<button type="button" class="card" data-job={card.job_id} onclick={() => (open = { kind: "job", job: card.job_id })}>{@render face(card)}</button>{/each}</div>
    </Panel>
  {/if}
  {#if said}<UndoBar onundo={undo}>{said.said}</UndoBar>{/if}
</div>

{#if adding}<AddApplication onclose={() => (adding = false)} onsaved={(job) => run(async () => {}).then(() => (open = { kind: "job", job }))} />{/if}

<style>
  .track {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
  }
  .track.beside {
    grid-template-columns: minmax(0, 1fr) 420px;
  }
  .track:has(> .error-banner) {
    grid-template-rows: auto minmax(0, 1fr);
  }
  .main {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
    min-height: 0;
    padding: 20px 22px;
  }
  .main:has(.closed) {
    padding-bottom: 6px;
  }
  .dragging {
    cursor: grabbing;
  }
  .error-banner {
    grid-column: 1 / -1;
    margin: 14px 22px 0;
  }
  .found {
    display: flex;
    align-items: center;
    flex: none;
    gap: 9px;
    min-height: 42px;
    padding: 0 16px;
    font: 600 14.5px / 1 var(--font-ui);
    text-align: left;
  }
  .found > :global(:last-child) {
    margin-left: auto;
    color: var(--subtle);
  }
  .found > :global(:first-child) {
    color: var(--accent);
  }
  .found:hover {
    background: var(--wash);
  }
  .columns {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    flex: 1;
    gap: 14px;
    min-height: 0;
  }
  .column {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    padding: 14px 0 0;
    transition: background-color var(--motion-ms, 140ms) var(--motion-ease, ease);
  }
  .column.over {
    background: var(--chosen);
  }
  h2 {
    display: flex;
    justify-content: space-between;
    margin: 0 16px 12px;
    font-size: 15.5px;
    font-weight: 620;
  }
  h2 small {
    color: var(--subtle);
    font-size: 14px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
  .cards {
    display: grid;
    flex: 1;
    align-content: start;
    gap: 10px;
    min-height: 0;
    padding: 0 12px 14px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .card {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    width: 100%;
    min-width: 0;
    padding: 13px;
    border-radius: var(--r-card);
    background: var(--solid-raised);
    color: var(--ink);
    font: 400 13.5px / 1.4 var(--font-ui);
    text-align: left;
    user-select: none;
  }
  .column .card {
    cursor: grab;
    touch-action: none;
  }
  .card:hover {
    background: color-mix(in srgb, var(--ink) 5%, var(--solid-raised));
  }
  .card[aria-current] {
    background: color-mix(in srgb, var(--accent) 14%, var(--solid-raised));
  }
  .card.lifted {
    opacity: 0.35;
  }
  .who {
    display: grid;
    flex: 1;
    gap: 1px;
    min-width: 0;
  }
  .who b {
    display: -webkit-box;
    overflow: hidden;
    font-size: 14.5px;
    font-weight: 600;
    line-height: 1.35;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  .who span,
  .who small {
    overflow: hidden;
    color: var(--muted);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .who small {
    margin-top: 4px;
    color: var(--subtle);
    font-size: 13px;
  }
  .who .soon {
    color: var(--warning);
  }
  .closed {
    align-self: center;
    flex: none;
    margin-top: -10px;
    min-height: 36px;
    padding: 0 16px;
    border-radius: var(--r-control);
    background: none;
    color: var(--subtle);
    font-size: 14px;
  }
  .closed:hover {
    background: var(--wash);
    color: var(--ink);
  }
  .ended {
    display: grid;
    gap: 10px;
    margin-top: 18px;
  }
  .ghost {
    position: absolute;
    z-index: 5;
    box-shadow: var(--overlay-shadow);
    pointer-events: none;
  }
  /* Beside a panel the columns are narrow: the words need the room more than the letters do. */
  @media (min-width: 761px) and (max-width: 1360px) {
    .beside .column :global(.tile) {
      display: none;
    }
  }
  @media (max-width: 760px) {
    /* One list, a heading to a stage; what is open takes the pane. */
    .track.beside {
      grid-template-columns: minmax(0, 1fr);
    }
    .beside .main {
      display: none;
    }
    .main {
      gap: 12px;
      padding: 14px;
      overflow-y: auto;
    }
    .columns {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      flex: none;
      gap: 18px;
    }
    .column {
      padding: 0;
      background: none;
    }
    .column.none {
      display: none;
    }
    h2 {
      margin: 0 2px 8px;
    }
    .cards {
      gap: 8px;
      padding: 0;
      overflow: visible;
    }
    .column .card {
      touch-action: pan-y;
    }
    .closed {
      margin-top: 0;
    }
  }
</style>
