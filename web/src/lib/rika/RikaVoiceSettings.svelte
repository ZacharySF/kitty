<script lang="ts">
  import { untrack } from "svelte";
  import { api } from "../api";
  import { activeModules } from "../modules.svelte";
  import Act from "../settings/Act.svelte";
  import Row from "../settings/Row.svelte";
  import { Turns } from "../settings/turns.svelte";
  import Word from "../settings/Word.svelte";
  import { choices } from "../settings/words";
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
  let voice = $state.raw<Voice | null>(null);
  const turns = new Turns();
  const progress = $derived(rika.model ?? voice?.downloading ?? null);
  const MODEL = $derived(choices(voice?.models.map(({ id, label }) => ({ value: id, label })) ?? []));
  const load = () => turns.run("load", async () => { voice = await api<Voice>("/rika/voice"); });
  // Without the voice module Rika is text only and there is nothing to set.
  const voiceOn = $derived(voiceEnabled(activeModules));
  $effect(() => { if (voiceOn) untrack(load); });
  // A finished download (the session clears its progress) shows the model as installed.
  $effect(() => {
    if (!rika.model && voice?.downloading) untrack(load);
  });
  const choose = (model: string) => turns.run("model", async () => { voice = await api<Voice>("/rika/voice", { model }); });
  const download = () => turns.run("download", async () => {
    await api("/rika/voice/model", {});
    voice = await api<Voice>("/rika/voice");
  });
  function size(id: string) {
    const model = voice?.models.find((one) => one.id === id);
    return model && !model.installed ? `${Math.round(model.size / 1_000_000)} MB to download.` : "";
  }
</script>

{#if voiceOn}<section class="set-group" aria-label="Voice">
  {#if voice}
    <Row label="Hears you with">
      {#if voice.engine === "demo"}<span class="is">a sample in this demo</span>
      {:else}
        <Word name="Speech model" value={voice.model} kind={MODEL} note={size} onchange={choose} />{#if progress}, <span class="is" role="status">downloading, {downloadLabel(progress.received, progress.total)}</span>{:else if !voice.installed}, <Act label="download now" title={size(voice.model)} disabled={!!turns.busy} onact={download} />{/if}
      {/if}
    </Row>
    <Row label="Speaks with"><span class="is">{voice.speech ?? "nothing yet: install Piper or espeak-ng"}</span></Row>
  {/if}
  {#if turns.error}<p class="set-note bad" role="alert">{turns.error}</p>{/if}
</section>{/if}
