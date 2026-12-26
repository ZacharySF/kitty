<script lang="ts">
  import { studyTimer, type TimerSettings } from "./studyTimer.svelte";
  import { inDesktopApp } from "./systemNotify";
  import Select from "./ui/Select.svelte";
  import { tickBox } from "./ui/tickBox";

  /** How long the timer runs and rests, and how it tells you. Each change saves at once and applies from the next phase. */
  let { settings }: { settings: TimerSettings } = $props();

  const minutes = (choices: number[], seconds: number) =>
    [...new Set([...choices, Math.round(seconds / 60)])].sort((a, b) => a - b).map((value) => ({ value: String(value), label: `${value} min` }));
  const LENGTHS = [
    { label: "Focus", name: "Focus length", field: "focus_seconds", choices: [15, 20, 25, 30, 45, 50, 60, 90, 120] },
    { label: "Break", name: "Break length", field: "short_break_seconds", choices: [5, 10, 15, 20, 30] },
  ] as const;
  /** A browser tab asks its permission first; the desktop app sends through Linux and needs none. */
  async function notify(event: Event & { currentTarget: HTMLInputElement }) {
    const box = event.currentTarget;
    if (box.checked && !(await inDesktopApp()) && "Notification" in window && Notification.permission !== "granted" && (await Notification.requestPermission()) !== "granted") {
      box.checked = false;
      return;
    }
    if (!(await studyTimer.save({ notifications: box.checked }))) box.checked = settings.notifications;
  }
</script>

{#each LENGTHS as { label, name, field, choices } (field)}
  <div class="row"><span>{label}</span><Select kind="list" label={name} options={minutes([...choices], settings[field])} value={String(Math.round(settings[field] / 60))} disabled={studyTimer.busy}
    onchange={(next) => void studyTimer.save({ [field]: Number(next) * 60 })} /></div>
{/each}
<label class="row"><span>Sound at phase end</span><input type="checkbox" checked={settings.sound} disabled={studyTimer.busy} onchange={(event) => tickBox(event, studyTimer.save({ sound: event.currentTarget.checked }), () => settings.sound)} /></label>
<label class="row"><span>Notifications</span><input type="checkbox" checked={settings.notifications} disabled={studyTimer.busy} onchange={notify} /></label>

<style>
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: 40px;
    padding: 0 8px;
    border-top: 1px solid var(--hairline);
  }
  label {
    cursor: pointer;
  }
</style>
