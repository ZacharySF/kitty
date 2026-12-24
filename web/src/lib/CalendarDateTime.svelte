<script lang="ts">
  import { clock12, dateAt } from "./calendar/dates";
  import DatePicker from "./ui/DatePicker.svelte";
  import Select from "./ui/Select.svelte";

  /** A date and its time, as two buttons that open a month and a list of quarter hours. */
  let {
    value = $bindable(""),
    label,
    timed = true,
    required = false,
  }: {
    /** `YYYY-MM-DDTHH:MM`, `YYYY-MM-DD`, or empty. */
    value?: string;
    label: string;
    /** `optional` offers "No time", which leaves the date alone. */
    timed?: boolean | "optional";
    required?: boolean;
  } = $props();
  const id = $props.id();
  const day = $derived(value.slice(0, 10));
  const time = $derived(value.slice(11, 16));
  const quarterHours = Array.from({ length: 96 }, (_, i) =>
    `${String(Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`,
  );
  const choices = $derived([
    ...(timed === "optional" ? [{ value: "", label: "No time" }] : []),
    ...(time && !quarterHours.includes(time) ? [...quarterHours, time].sort() : quarterHours)
      .map((choice) => ({ value: choice, label: clock12(Number(choice.slice(0, 2)) * 60 + Number(choice.slice(3))) })),
  ]);
  const shown = $derived(day
    ? new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC",
        ...(Number(day.slice(0, 4)) === new Date().getFullYear() ? {} : { year: "numeric" }) }).format(dateAt(day))
    : "No date");
  const join = (nextDay: string, nextTime: string) => (nextDay && nextTime && timed ? `${nextDay}T${nextTime}` : nextDay);
</script>

<div class="date-time">
  <!-- Not a <label>: the button names itself with its date. -->
  <span>{label}</span>
  <div class="pair">
    <DatePicker {id} label={`${label} date`} display={shown} action={required ? "today" : "clear"}
      bind:value={() => day, (next) => (value = join(next, time || (timed === true ? "09:00" : "")))} />
    {#if timed}
      <Select kind="list" label={`${label} time`} value={time || (timed === "optional" ? "" : "09:00")} disabled={!day} options={choices}
        onchange={(next) => (value = join(day, next))} />
    {/if}
  </div>
</div>

<style>
  .date-time {
    display: grid;
    gap: 6px;
  }
  span {
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .pair {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 128px;
    gap: 8px;
  }
  .pair > :global(:only-child) {
    grid-column: 1 / -1;
  }
</style>
