<script lang="ts">
  import { onMount, untrack } from "svelte";
  import Icon from "./Icon.svelte";
  import { studyTimer } from "./studyTimer.svelte";
  import { timerAlerts } from "./timerAlerts.svelte";
  import ToastStack from "./ui/ToastStack.svelte";

  /** What the study timer has to say, in the corner where everything else speaks: a phase that ended, or a press of it that came to nothing. */
  type Said = { id: number; left: number; words: string; trouble: boolean };
  const STAYS_MS = 8000;
  let said = $state<Said[]>([]);
  let next = 1;
  function say(words: string, trouble: boolean) {
    said = said.filter((item) => item.trouble !== trouble);
    if (words) said.push({ id: next++, left: STAYS_MS, words, trouble });
  }
  function dismiss(item: Said) {
    if (item.trouble) say("", true);
    else timerAlerts.message = "";
  }

  onMount(() => {
    const release = [studyTimer.use(), timerAlerts.start()];
    return () => { for (const stop of release) stop(); };
  });
  $effect(() => {
    if (studyTimer.loads) untrack(() => { if (studyTimer.result) void timerAlerts.announce(studyTimer.result); });
  });
  $effect(() => {
    const words = timerAlerts.message;
    untrack(() => say(words, false));
  });
  $effect(() => {
    const words = studyTimer.error;
    untrack(() => say(words, true));
  });
</script>

<ToastStack items={said} total={STAYS_MS} label="Study timer" offset="calc(var(--rika-toasts, 0px) + var(--calendar-toasts, 0px))" publish="--timer-toasts" ondismiss={dismiss}>
  {#snippet toast(item)}
    <div class="top">
      <i class="dot" aria-hidden="true"></i>
      <span>Timer</span>
      <button type="button" class="icon-button x" aria-label="Dismiss" onclick={() => dismiss(item)}><Icon name="close" size={14} /></button>
    </div>
    <span class="words">{item.words}</span>
    {#if !item.trouble && timerAlerts.silent}<div class="acts"><button type="button" class="button" onclick={() => timerAlerts.ready()}>Turn on sound</button></div>{/if}
  {/snippet}
</ToastStack>

<style>
  .words {
    padding-right: 8px;
    font-size: var(--fs-control);
    overflow-wrap: anywhere;
  }
</style>
