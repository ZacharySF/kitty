<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../../api";
  import SettingSwitch from "../../SettingSwitch.svelte";

  /** Settings → Rika → What she can read: this computer's files and the coding agents' chats, off until turned on (kitty.web_rika_reach). */
  type Reach = { files_and_omp: boolean };
  let reach = $state<Reach | null>(null);
  let error = $state("");
  let busy = $state(false);
  async function run(change?: Reach) {
    busy = true;
    try { reach = await api<Reach>("/rika/reach", change); error = ""; }
    catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
  onMount(() => void run());
</script>

<section class="set-group" aria-label="What she can read">
  <div class="set-head"><h2>What she can read</h2></div>
  <SettingSwitch label="Files and omp" note="What she reads goes to the model she talks on." checked={reach?.files_and_omp ?? false} disabled={!reach || busy}
    onchange={() => void run({ files_and_omp: !reach!.files_and_omp })} />
  {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
</section>
