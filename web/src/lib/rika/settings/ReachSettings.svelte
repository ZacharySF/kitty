<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../../api";
  import SettingSwitch from "../../SettingSwitch.svelte";

  /** Settings → Rika → What she can read: this computer's files and the coding agents' chats (kitty.web_rika_reach), and what is written by hand (kitty.web_rika_hand). Both are off until turned on. */
  type Reach = { files_and_omp: boolean };
  type Hand = { handwriting: boolean };
  let reach = $state<Reach | null>(null), hand = $state<Hand | null>(null);
  let error = $state("");
  let busy = $state(false);
  async function run(change?: Reach) {
    busy = true;
    try { reach = await api<Reach>("/rika/reach", change); error = ""; }
    catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
  async function read(change?: Hand) {
    busy = true;
    try {
      hand = await api<Hand>("/rika/hand", change);
      error = "";
      // The drawing pages that are open.
      if (change) window.dispatchEvent(new Event("kitty:handwriting"));
    } catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
  onMount(() => { void run(); void read(); });
</script>

<section class="set-group" aria-label="What she can read">
  <div class="set-head"><h2>What she can read</h2></div>
  <SettingSwitch label="Files and omp" note="What she reads goes to the model she talks on." checked={reach?.files_and_omp ?? false} disabled={!reach || busy}
    onchange={() => void run({ files_and_omp: !reach!.files_and_omp })} />
  <SettingSwitch label="Handwriting" note="What you write by hand goes to the model that reads it." checked={hand?.handwriting ?? false} disabled={!hand || busy}
    onchange={() => void read({ handwriting: !hand!.handwriting })} />
  {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
</section>
