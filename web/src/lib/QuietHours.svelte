<script lang="ts">
  import { buildStore, setPreferences } from "./build.svelte";
  import { notifier } from "./notifications.svelte";
  import { digestLine, inQuietHours, minuteOfDay, quietOf, quietPreference, type QuietHours } from "./notify";
  import Row from "./settings/Row.svelte";
  import Word from "./settings/Word.svelte";
  import { ON_OFF, onOff, TIME } from "./settings/words";

  /** Settings → Notifications: where notices show, and the hours they wait. Quiet hours are a build preference. */
  const quiet = $derived(quietOf(buildStore.build.ui.notifications.quiet));
  const quietNow = $derived(inQuietHours(quiet, minuteOfDay(new Date())));
  const save = (next: Partial<QuietHours>) => setPreferences({ ui: { notifications: { quiet: quietPreference({ ...quiet, ...next }) } } });
</script>

<section class="set-group" aria-label="Alerts">
  <Row label="Alerts outside the window"><Word value={onOff(notifier.system)} kind={ON_OFF} onchange={async (next) => { await notifier.toggleSystem(); return notifier.system === (next === "on"); }} /></Row>
  {#if notifier.error}<p class="set-note bad" role="alert">{notifier.error}</p>{/if}
</section>
<section class="set-group" aria-label="Quiet hours">
  <Row label="Quiet hours">
    <Word value={onOff(quiet.enabled)} kind={ON_OFF} onchange={(next) => save({ enabled: next === "on" })} />{#if quiet.enabled}{" "}from <Word name="Quiet from" value={quiet.from} kind={TIME} onchange={(from) => save({ from })} /> to <Word name="Quiet until" value={quiet.to} kind={TIME} onchange={(to) => save({ to })} />{#if quietNow}, <span class="is">quiet now</span>{/if}{/if}
  </Row>
  {#if quiet.enabled}
    <Row label="Let calendar events through"><Word value={onOff(quiet.letCalendar)} kind={ON_OFF} onchange={(next) => save({ letCalendar: next === "on" })} /></Row>
    <Row label="Morning digest" title="What waited arrives when they end"><Word value={onOff(quiet.digest)} kind={ON_OFF} title="What waited arrives when they end" onchange={(next) => save({ digest: next === "on" })} /></Row>
    {#if notifier.heldNotices.length}<Row label="Waiting now"><span class="is" role="status">{digestLine(notifier.heldNotices)}</span></Row>{/if}
  {/if}
</section>
