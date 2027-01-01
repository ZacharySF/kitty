<script lang="ts">
  import { onMount } from "svelte";
  import { innerWidth } from "svelte/reactivity/window";
  import { api } from "./api";
  import EmptyState from "./EmptyState.svelte";
  import Icon from "./Icon.svelte";
  import Loader from "./Loader.svelte";
  import PageActions from "./PageActions.svelte";
  import AddApplication from "./track/AddApplication.svelte";
  import { allReminders, stageLabel, type Card, type Reminder } from "./track/board";
  import JobPanel from "./track/JobPanel.svelte";
  import { mailNews, type Mail } from "./track/mail";
  import MailPanel from "./track/MailPanel.svelte";
  import RemindersPanel from "./track/RemindersPanel.svelte";
  import River from "./track/River.svelte";
  import { isSaid, type Run, type Said } from "./track/run";
  import UndoBar from "./UndoBar.svelte";
  import { usePageMenu, useWorkspaceContext } from "./workspaceContext.svelte";

  /** Track: what became of every application, as a river of dots. Everything about one stands in the panel beside it. */
  let { demo = false, onchange, onopenjob }: { demo?: boolean; onchange: () => Promise<void>; onopenjob: (id: number) => void } = $props();
  const pane = useWorkspaceContext();
  type Open = { kind: "job"; job: number } | { kind: "mail"; check: boolean } | { kind: "reminders" };
  let cards = $state<Card[] | null>(null);
  let reminders = $state<Reminder[]>([]);
  let mail = $state<Mail | null>(null);
  let open = $state<Open | null>(null);
  let adding = $state(false);
  let error = $state("");
  let said = $state<Said | null>(null);
  let river = $state<River>();
  /** A panel is so wide, in px; on a phone it takes the page. */
  const PANEL = 420, phone = $derived((innerWidth.current ?? PANEL) <= 760);

  const opened = $derived(open?.kind === "job" ? cards?.find((card) => card.job_id === (open as { job: number }).job) : undefined);
  const news = $derived(mailNews(mail));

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
  /** Changes run one after another, so quick key presses are never dropped; the applications load again after the last. */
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
    void back(card.job_id);
    await run(async () => {
      const first = stage === "applied";
      await (first ? backToApplied(card.job_id) : setStage(card.job_id, stage));
      return { said: `${card.company_name}: ${stageLabel(stage)}`, undo: () => (first ? setStage(card.job_id, card.status) : api(`/job-tools/${card.job_id}`, { action: "undo" })) };
    });
    void back(card.job_id);
  }
  /** The keyboard is at its dot, unless a panel has it. */
  const back = (job: number) => (open ? undefined : river?.focus(job));
  function close() {
    const was = open;
    open = null;
    if (was?.kind === "job") void back(was.job);
  }

  /** With nothing pointed at, → goes into the river; ← is the page before this one. */
  export const goesRight = () => !!cards?.length;
  export function handleKey(event: KeyboardEvent): boolean {
    if (!pane.active || event.ctrlKey || event.metaKey || event.altKey) return false;
    if (event.key === "Escape" && open) close();
    else if (event.key === "r") void load();
    else if (!river?.handleKey(event)) return false;
    event.preventDefault();
    return true;
  }
  usePageMenu(() => [
    { label: "Check email", icon: "mail", disabled: !mail, onselect: () => (open = { kind: "mail", check: true }) },
    { label: "Reminders", icon: "reminders", onselect: () => (open = { kind: "reminders" }) },
  ]);
</script>

<PageActions><button class="button" onclick={() => (adding = true)}><Icon name="plus" size={15} />Add</button></PageActions>

<div class="track" style:--panel={`${PANEL}px`} data-fills-window>
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  {#if !cards}{#if !error}<Loader label="Loading applications…" />{/if}
  {:else if !cards.length}<EmptyState title="Nothing sent yet" level={2} />
  {:else}<River bind:this={river} {cards} {reminders} opened={open?.kind === "job" ? open.job : null} beside={open && !phone ? PANEL : 0} active={pane.active && !(open && phone)}
      onopen={(job) => (open = { kind: "job", job })} onmove={move} />{/if}
  {#if news}<button type="button" class="news" onclick={() => (open = { kind: "mail", check: false })}>{news}</button>{/if}
  {#if open?.kind === "job" && opened}{#key opened.job_id}<JobPanel card={opened} reminders={reminders.filter((item) => item.job_id === opened.job_id && (item.kind !== "followup" || opened.status === "applied"))}
        {run} onstage={(stage) => move(opened, stage)} onposting={() => onopenjob(opened.job_id)} onclose={close} />{/key}
  {:else if open?.kind === "mail" && mail}<MailPanel {mail} check={open.check} {demo} {run} onclose={close} />
  {:else if open?.kind === "reminders"}<RemindersPanel {reminders} {run} onopen={(job) => (cards?.some((card) => card.job_id === job) ? (open = { kind: "job", job }) : onopenjob(job))} onclose={close} />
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
  .track:has(> .error-banner) {
    grid-template-rows: auto minmax(0, 1fr);
  }
  .error-banner {
    margin: 14px 22px 0;
  }
  /* The river keeps the whole page and goes aside for the panel. */
  .track > :global(:is(.river, .panel-side)) {
    grid-row: -2 / -1;
    grid-column: 1;
  }
  .track > :global(.panel-side) {
    z-index: 1;
    justify-self: end;
    width: var(--panel);
  }
  .news {
    position: absolute;
    bottom: 22px;
    left: 7.1%;
    padding: 8px 0;
    background: none;
    color: var(--muted);
    font: 400 15px / 20px var(--font-ui);
  }
  .news:hover {
    color: var(--ink);
  }
  @media (max-width: 760px) {
    .track > :global(.panel-side) {
      width: 100%;
      background: var(--solid-void);
    }
  }
</style>
