<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "./api";
  import SettingSwitch from "./SettingSwitch.svelte";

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
    if (pending || !desktop?.available) return;
    if (value === "quit" && !window.confirm("Quit rika! and stop its workers? Your saved data is kept.")) return;
    pending = true;
    error = "";
    notice = "";
    try {
      const result = await api<DesktopState | { ok: boolean }>("/desktop/command", { command: value });
      if ("available" in result) desktop = result;
      if (value === "check-updates") notice = "Follow the desktop dialog.";
      if (value === "quit") notice = "Saving and stopping workers…";
    } catch (cause) { error = (cause as Error).message; }
    finally { pending = false; }
  }
</script>

{#if desktop?.available}
  <section class="set-group" aria-label="Desktop app">
    <div class="set-head"><h2>Desktop app</h2></div>
    <SettingSwitch label="Keep running when closed" note={desktop.keep_running_available ? "Reminders go on from the tray" : "Needs a system tray"} checked={desktop.keep_running === true}
      disabled={pending || !desktop.keep_running_available || desktop.keep_running === null} onchange={() => void command(desktop?.keep_running ? "keep-running-off" : "keep-running-on")} />
    <SettingSwitch label="Start at login" note={desktop.autostart_available ? "" : "Needs a system tray and systemd"} checked={desktop.autostart === true}
      disabled={pending || !desktop.autostart_available || desktop.autostart == null} onchange={() => void command(desktop?.autostart ? "autostart-off" : "autostart-on")} />
    <div class="set-row">
      <span class="set-label">Updates</span>
      <span class="set-end"><button type="button" class="button" disabled={pending} onclick={() => command("check-updates")}>Check for updates</button></span>
    </div>
    <div class="set-row">
      <span class="set-label">Quit rika!</span>
      <span class="set-desc">Saves your work and stops everything it runs</span>
      <span class="set-end"><button type="button" class="button" disabled={pending} aria-label="Quit rika!" onclick={() => command("quit")}>Quit</button></span>
    </div>
    {#if notice}<p class="set-note" role="status">{notice}</p>{/if}
    {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
  </section>
{:else if error}<p class="set-note bad" role="alert">{error}</p>{/if}

<style>
  .set-group :global(.set-label) {
    min-width: 200px;
  }
  @container (max-width: 440px) {
    .set-group :global(.set-label) {
      min-width: 0;
    }
  }
</style>
