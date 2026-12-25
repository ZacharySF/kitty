<script lang="ts">
  import EditDrawer from "../ui/EditDrawer.svelte";
  import Select from "../ui/Select.svelte";
  import { tickBox } from "../ui/tickBox";
  import { inDesktopApp } from "../systemNotify";
  import type { Settings } from "./types";

  /** What the timer does around a focus: the break's length and how it tells you. Each change saves at once and applies from the next phase. */
  let { settings, disabled, onsave, onclose }: {
    settings: Settings;
    disabled: boolean;
    onsave: (next: Settings) => Promise<boolean>;
    onclose: () => void;
  } = $props();

  const breakMinutes = $derived(Math.round(settings.short_break_seconds / 60));
  const breaks = $derived([...new Set([5, 10, 15, 20, 30, breakMinutes])].sort((a, b) => a - b).map((value) => ({ value: String(value), label: `${value} min` })));
  const save = (patch: Partial<Settings>) => onsave({ ...settings, ...patch });
  /** A browser tab asks its permission first; the desktop app sends through Linux and needs none. */
  async function notify(event: Event & { currentTarget: HTMLInputElement }) {
    const box = event.currentTarget;
    if (box.checked && !(await inDesktopApp()) && "Notification" in window && Notification.permission !== "granted" && (await Notification.requestPermission()) !== "granted") {
      box.checked = false;
      return;
    }
    if (!(await save({ notifications: box.checked }))) box.checked = settings.notifications;
  }
</script>

<EditDrawer title="Timer settings" closeLabel="Close timer settings" autofocus={false} {onclose}>
  <div class="row"><span>Break</span><Select kind="list" label="Break length" options={breaks} value={String(breakMinutes)} {disabled} onchange={(next) => void save({ short_break_seconds: Number(next) * 60 })} /></div>
  <label class="row"><span>Sound at phase end</span><input type="checkbox" checked={settings.sound} {disabled} onchange={(event) => tickBox(event, save({ sound: event.currentTarget.checked }), () => settings.sound)} /></label>
  <label class="row"><span>Notifications</span><input type="checkbox" checked={settings.notifications} {disabled} onchange={notify} /></label>
</EditDrawer>

<style>
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: 44px;
    border-bottom: 1px solid var(--hairline);
  }
  .row:last-child {
    border-bottom: 0;
  }
  label {
    cursor: pointer;
  }
</style>
