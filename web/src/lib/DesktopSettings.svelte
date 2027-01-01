<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "./api";
  import Act from "./settings/Act.svelte";
  import Row from "./settings/Row.svelte";
  import Word from "./settings/Word.svelte";
  import { ON_OFF, onOff } from "./settings/words";

  /** Settings → Advanced, the desktop app's own controls. In a browser there are none, so nothing shows. */
  type DesktopState = { available: boolean; keep_running?: boolean | null; keep_running_available?: boolean; autostart?: boolean | null; autostart_available?: boolean };
  type DesktopCommand = "check-updates" | "keep-running-on" | "keep-running-off" | "autostart-on" | "autostart-off" | "quit";
  let desktop = $state<DesktopState | null>(null);
  let pending = $state(false);
  let error = $state("");
  let notice = $state("");

  onMount(() => {
    let cancelled = false;
    async function refresh() {
      try {
        const next = await api<DesktopState>("/desktop");
        if (!cancelled) { desktop = next; error = ""; }
      } catch (cause) { if (!cancelled) error = (cause as Error).message; }
    }
    void refresh();
    window.addEventListener("focus", refresh);
    return () => { cancelled = true; window.removeEventListener("focus", refresh); };
  });

  async function command(value: DesktopCommand) {
    if (pending || !desktop?.available) return false;
    pending = true;
    error = "";
    notice = "";
    try {
      const result = await api<DesktopState | { ok: boolean }>("/desktop/command", { command: value });
      if ("available" in result) desktop = result;
      if (value === "check-updates") notice = "Follow the desktop dialog.";
      if (value === "quit") notice = "Saving and stopping workers…";
      return true;
    } catch (cause) { error = (cause as Error).message; return false; }
    finally { pending = false; }
  }
</script>

{#if desktop?.available}
  <section class="set-group" aria-label="Desktop app">
    <Row label="Keep running when closed"><Word value={onOff(desktop.keep_running)} kind={ON_OFF} disabled={!desktop.keep_running_available || desktop.keep_running === null} title={desktop.keep_running_available ? "Reminders go on from the tray" : undefined}
      onchange={(next) => command(`keep-running-${next}`)} />{#if !desktop.keep_running_available}, <span class="is">needs a system tray</span>{/if}</Row>
    <Row label="Start at login"><Word value={onOff(desktop.autostart)} kind={ON_OFF} disabled={!desktop.autostart_available || desktop.autostart == null}
      onchange={(next) => command(`autostart-${next}`)} />{#if !desktop.autostart_available}, <span class="is">needs a system tray and systemd</span>{/if}</Row>
    <Row label="Updates"><Act label="check now" name="Check for updates" disabled={pending} onact={() => command("check-updates")} /></Row>
    <Row><Act label="quit rika!" name="Quit rika!" note="Saves your work and stops everything it runs." disabled={pending} onact={() => command("quit")} /></Row>
    {#if notice}<p class="set-note" role="status">{notice}</p>{/if}
    {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
  </section>
{:else if error}<p class="set-note bad" role="alert">{error}</p>{/if}
