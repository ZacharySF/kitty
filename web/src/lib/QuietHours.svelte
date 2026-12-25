<script lang="ts">
  import { buildStore, setPreferences } from "./build.svelte";
  import { notifier } from "./notifications.svelte";
  import { clock, digestLine, inQuietHours, minuteOfDay, quietOf, quietPreference, type QuietHours } from "./notify";
  import SettingSwitch from "./SettingSwitch.svelte";

  /** Settings → Notifications: where notices show, and the hours they wait. Quiet hours are a build preference. */
  const quiet = $derived(quietOf(buildStore.build.ui.notifications.quiet));
  const quietNow = $derived(inQuietHours(quiet, minuteOfDay(new Date())));

  function save(next: Partial<QuietHours>) {
    void setPreferences({ ui: { notifications: { quiet: quietPreference({ ...quiet, ...next }) } } });
  }
  function setTime(which: "from" | "to", field: HTMLInputElement) {
    // A cleared field has no time: the saved one comes back.
    if (Number.isNaN(field.valueAsNumber)) field.value = clock(quiet[which]);
    else save({ [which]: field.valueAsNumber / 60_000 });
  }
</script>

<section class="set-group" aria-label="Alerts">
  <SettingSwitch label="System alerts" note="Outside the rika! window" checked={notifier.system} onchange={() => void notifier.toggleSystem()} />
  {#if notifier.error}<p class="set-note bad" role="alert">{notifier.error}</p>{/if}
</section>
<section class="set-group" aria-label="Quiet hours">
  <SettingSwitch label="Quiet hours" note={quiet.enabled && quietNow ? "On now" : ""} checked={quiet.enabled} onchange={() => save({ enabled: !quiet.enabled })} />
  {#if quiet.enabled}
    <div class="set-row">
      <span class="set-label">Hours</span>
      <span class="set-end">
        <input type="time" aria-label="Quiet from" value={clock(quiet.from)} onchange={(event) => setTime("from", event.currentTarget)} />
        to
        <input type="time" aria-label="Quiet until" value={clock(quiet.to)} onchange={(event) => setTime("to", event.currentTarget)} />
      </span>
    </div>
    <SettingSwitch label="Let calendar events through" checked={quiet.letCalendar} onchange={() => save({ letCalendar: !quiet.letCalendar })} />
    <SettingSwitch label="Morning digest" note="What waited arrives when they end" checked={quiet.digest} onchange={() => save({ digest: !quiet.digest })} />
    {#if notifier.heldNotices.length}<p class="set-note" role="status">Waiting now: {digestLine(notifier.heldNotices)}</p>{/if}
  {/if}
</section>
<p class="set-note">Reminders arrive only while rika! runs.</p>
