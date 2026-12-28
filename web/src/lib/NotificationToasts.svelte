<script lang="ts">
  import Icon from "./Icon.svelte";
  import { notifier, TOAST_MS, type Toast } from "./notifications.svelte";
  import { SOURCE_LABEL, digestLine, type Notice } from "./notify";
  import ToastStack from "./ui/ToastStack.svelte";

  /** `onlist` shows everything that is new, for a digest of many. */
  let { onopen, onlist }: { onopen: (notice: Notice) => void; onlist: () => void } = $props();
  const TONE = { calendar: "var(--c1, var(--violet))", job: "var(--c4, var(--violet))", rika: "var(--c2, var(--violet))" } as const;

  function open(toast: Toast) {
    notifier.dismiss(toast.id);
    if (toast.notice) {
      notifier.read(toast.notice.key);
      onopen(toast.notice);
    } else onlist();
  }
  const when = (notice: Notice) => {
    const due = new Date(notice.due);
    return Number.isNaN(due.getTime()) ? "" : due.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  };
</script>

<!-- Rika's reply stack sits closest to the corner, then the calendar's Undo and the timer; reminders stack above them. -->
<ToastStack items={notifier.toasts} total={TOAST_MS} label="New notifications" offset="calc(var(--rika-toasts, 0px) + var(--calendar-toasts, 0px) + var(--timer-toasts, 0px))"
  tone={(toast) => (toast.notice ? TONE[toast.notice.source] : "var(--violet)")} ondismiss={(toast) => notifier.dismiss(toast.id)}>
  {#snippet toast(toast)}
    {@const source = toast.notice?.source}
    <div class="top">
      <i class="dot" aria-hidden="true"></i>
      <span>{source ? SOURCE_LABEL[source] : "Quiet hours"}</span>
      {#if toast.notice}<span class="when">{when(toast.notice)}</span>{/if}
      <button type="button" class="icon-button x" aria-label="Dismiss notification" onclick={() => notifier.dismiss(toast.id)}><Icon name="close" size={14} /></button>
    </div>
    {#if toast.notice}
      <strong>{toast.notice.title}</strong>
      <span class="body">{toast.notice.body}</span>
    {:else}
      <strong>Morning digest</strong>
      <span class="body">Held during quiet hours: {digestLine(toast.digest ?? [])}</span>
    {/if}
    <div class="acts">
      {#if toast.notice}
        <button type="button" class="button" onclick={() => toast.notice && notifier.snooze(toast.notice)}>{toast.notice.source === "job" ? "Tomorrow" : "In 10 min"}</button>
      {/if}
      <button type="button" class="button primary" onclick={() => open(toast)}>Open</button>
    </div>
  {/snippet}
</ToastStack>
