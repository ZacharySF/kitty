<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../../api";
  import Row from "../../settings/Row.svelte";
  import { Turns } from "../../settings/turns.svelte";
  import Word from "../../settings/Word.svelte";
  import { ON_OFF, onOff } from "../../settings/words";

  /** Settings → Rika → What she can read: this computer's files and the coding agents' chats (kitty.web_rika_reach), and what is written by hand (kitty.web_rika_hand). Both are off until turned on. */
  type Reach = { files_and_omp: boolean };
  type Hand = { handwriting: boolean };
  let reach = $state.raw<Reach | null>(null), hand = $state.raw<Hand | null>(null);
  const turns = new Turns();
  const read = (change?: Reach) => turns.run("files", async () => { reach = await api<Reach>("/rika/reach", change); });
  const write = (change?: Hand) => turns.run("hand", async () => {
    hand = await api<Hand>("/rika/hand", change);
    // The drawing pages that are open.
    if (change) window.dispatchEvent(new Event("kitty:handwriting"));
  });
  onMount(() => { void read(); void write(); });
</script>

<section class="set-group" aria-label="What she can read">
  {#if reach}<Row label="Reads files and omp"><Word value={onOff(reach.files_and_omp)} kind={ON_OFF} note={(next) => (next === "on" ? "What she reads goes to the model she thinks with." : "")} onchange={(next) => read({ files_and_omp: next === "on" })} /></Row>{/if}
  {#if hand}<Row label="Reads handwriting"><Word value={onOff(hand.handwriting)} kind={ON_OFF} note={(next) => (next === "on" ? "What you write by hand goes to the model that reads it." : "")} onchange={(next) => write({ handwriting: next === "on" })} /></Row>{/if}
  {#if turns.error}<p class="set-note bad" role="alert">{turns.error}</p>{/if}
</section>
