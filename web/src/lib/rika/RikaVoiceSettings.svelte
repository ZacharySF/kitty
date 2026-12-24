<script lang="ts">
  import { untrack } from "svelte";
  import { api } from "../api";
  import { activeModules } from "../modules.svelte";
  import Select from "../ui/Select.svelte";
  import { downloadLabel, voiceEnabled } from "./rika";
  import { rika } from "./session.svelte";

  /**
   * Settings → Rika → Voice: the on-device model that hears you (it downloads on first use, or now from here) and
   * whether this computer can speak her replies to spoken requests.
   */
  type Voice = {
    engine: "whisper" | "demo";
    model: string;
    models: { id: string; label: string; size: number; installed: boolean }[];
    installed: boolean;
    downloading: { received: number; total: number } | null;
    speech: string | null;
  };
  let voice = $state<Voice | null>(null);
  let error = $state("");
  let busy = $state(false);
  const progress = $derived(rika.model ?? voice?.downloading ?? null);
  const size = (bytes: number) => `${Math.round(bytes / 1_000_000)} MB`;

  async function load() {
    try {
      voice = await api<Voice>("/rika/voice");
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  // Without the voice module Rika is text only and there is nothing to set.
  const voiceOn = $derived(voiceEnabled(activeModules));
  $effect(() => { if (voiceOn) untrack(load); });
  // A finished download (the session clears its progress) shows the model as installed.
  $effect(() => {
    if (!rika.model && voice?.downloading) void load();
  });

  async function choose(model: string) {
    busy = true;
    error = "";
    try {
      voice = await api<Voice>("/rika/voice", { model });
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
  async function download() {
    busy = true;
    error = "";
    try {
      await api("/rika/voice/model", {});
      await load();
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

{#if voiceOn}<section class="set-group" aria-label="Voice">
  <div class="set-head"><h2>Voice</h2></div>
  {#if voice}
    <div class="set-row">
      <span class="set-label">Hears you with</span>
      <span class="set-end">
        {#if voice.engine === "demo"}A sample in this demo
        {:else}
          {#if progress}<span role="status">Downloading, {downloadLabel(progress.received, progress.total)}</span>
          {:else if !voice.installed}<button type="button" class="text-button" disabled={busy} onclick={download}>Download now</button>{/if}
          <Select label="Speech model" kind="list" value={voice.model} disabled={busy} options={voice.models.map((item) => ({ value: item.id, label: item.label, hint: item.installed ? "Downloaded" : size(item.size) }))} onchange={(model) => void choose(model)} />
        {/if}
      </span>
    </div>
    <div class="set-row">
      <span class="set-label">Speaks with</span>
      <span class="set-end words">{voice.speech ?? "Nothing yet: install Piper or espeak-ng"}</span>
    </div>
  {:else if !error}<p class="set-note" role="status">Loading…</p>{/if}
  {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
</section>{/if}
