<script lang="ts">
  import Icon from "../Icon.svelte";
  import QuickAdd from "../ui/QuickAdd.svelte";
  import Select from "../ui/Select.svelte";
  import { planQuick, type QuickKind, type QuickPlan, type QuickSlot } from "./quickAdd";
  import { clock12, dateAt, span12 } from "./dates";

  /**
   * The calendar's one way to add: a typed phrase ("gym tue 6pm 1h") becomes an event or a task; a clicked slot
   * fills in the time. The line under it reads back what was understood.
   */
  let { label, today, at, kind = $bindable("event"), open = $bindable(false), onsave }: {
    label: string;
    today: string;
    /** Where the add starts: the selected day, or a clicked slot or range. */
    at: QuickSlot;
    kind?: QuickKind;
    open?: boolean;
    /** `more` opens the created item in its editor. Return false to keep the popover open. */
    onsave: (plan: QuickPlan, kind: QuickKind, more: boolean) => Promise<boolean>;
  } = $props();
  let text = $state("");
  const plan = $derived(planQuick(text, today, at));
  const when = $derived(new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(dateAt(plan.day)));
  const span = $derived(plan.start === null ? (kind === "event" ? "All day" : "")
    : kind === "task" ? clock12(plan.start) : span12(plan.start, plan.end ?? plan.start + 60));
  const rest = $derived([plan.where, plan.repeat].filter(Boolean).join(", "));

  function more() {
    if (plan.title) void onsave(plan, kind, true).then((done) => done && (text = ""));
  }
</script>

<QuickAdd {label} bind:open bind:value={text} placement="bottom-end" placeholder={kind === "event" ? "gym tue 6pm 1h" : "pay rent fri"}
  onsave={() => (plan.title ? onsave(plan, kind, false) : false)} onmore={more}>
  {#snippet trigger(props)}
    <button type="button" class="button primary" title={`${label} (N)`} aria-label={label} aria-keyshortcuts="N" {...props}><Icon name="plus" size={15} /><span class="word">{label}</span></button>
  {/snippet}
  {#snippet chips()}
    <Select label="Kind" bind:value={kind} options={[{ value: "event", label: "Event" }, { value: "task", label: "Task" }]} />
    <p class="when" role="status">{when}{#if span} <b>{span}</b>{/if}{#if rest}<span>{rest}</span>{/if}</p>
  {/snippet}
</QuickAdd>

<style>
  .when {
    flex: 1;
    min-width: 0;
    margin: 0 0 0 6px;
    font-size: var(--fs-control);
  }
  .when b {
    margin-left: 4px;
    font-weight: 600;
  }
  .when span {
    display: block;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  @media (max-width: 760px) {
    .word {
      display: none;
    }
    .button {
      width: var(--control-h);
      padding: 0;
    }
  }
</style>
