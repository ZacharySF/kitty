<script lang="ts">
  import Icon from "../Icon.svelte";
  import ToastStack from "../ui/ToastStack.svelte";
  import ReplyText from "./ReplyText.svelte";
  import { rika, RIKA_TOAST_MS } from "./session.svelte";

  /**
   * Where the conversation is not on screen each Rika reply lands as a toast: its text, what it did, and Undo for
   * anything reversible. A reply that did many things (a brain dump's plan) lists the first few and offers one Undo
   * all. A reply still being written holds its toast, and one that came while he was elsewhere waits until he looks; the conversation keeps everything after it leaves.
   */
  const SHOWN = 3;
  const time = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  };
</script>

<ToastStack items={rika.toasts} total={RIKA_TOAST_MS} label="Rika replies" publish="--rika-toasts"
  tone={(toast) => (rika.message(toast.message)?.status === "failed" ? "var(--danger)" : "var(--c1, var(--violet))")}
  hold={(toast) => !rika.looking || rika.message(toast.message)?.status === "pending"} ondismiss={(toast) => rika.dismiss(toast.id)}>
  {#snippet toast(toast)}
    {@const reply = rika.message(toast.message)}
    {@const actions = rika.actionsOf(toast.message)}
    {@const undoable = actions.filter((action) => action.reversible && action.status === "done")}
    {@const asks = [...rika.pending, ...rika.pendingPlans].filter((ask) => String(ask.message_id) === toast.message)}
    <div class="top">
      <i class="dot" aria-hidden="true"></i>
      <span>Rika</span>
      <span class="when">{reply ? time(reply.created_at) : ""}</span>
      <button type="button" class="icon-button x" aria-label="Dismiss Rika reply" onclick={() => rika.dismiss(toast.id)}><Icon name="close" size={14} /></button>
    </div>
    <p class="reply" class:thinking={!reply?.text}>{#if reply?.text}<ReplyText text={reply.text} />{:else}Thinking…{/if}</p>
    {#each actions.slice(0, SHOWN) as action (action.id)}
      <span class="body did" data-status={action.status}>
        {action.summary}{#if action.status === "undone"}<em>Undone</em>{:else if action.status === "failed"}<em>Failed</em>{/if}
      </span>
    {/each}
    {#if actions.length > SHOWN}<span class="body did">{actions.length - SHOWN} more in Rika</span>{/if}
    {#if asks.length || undoable.length}
      <div class="acts">
        {#if asks.length}<button type="button" class="button primary" onclick={() => rika.show()}>Review</button>{/if}
        {#if undoable.length === 1}
          <button type="button" class="button" title={undoable[0].summary} onclick={() => rika.undo(undoable[0].id)}>Undo</button>
        {:else if undoable.length}
          <button type="button" class="button" title={`Undo all ${undoable.length} changes`} onclick={() => rika.undoAll(undoable.map((action) => action.id))}>Undo all</button>
        {/if}
      </div>
    {/if}
  {/snippet}
</ToastStack>

<style>
  .reply {
    display: -webkit-box;
    margin: 2px 0 0;
    overflow: hidden;
    color: var(--ink);
    font: 500 var(--fs-control) / 1.4 var(--font-ui);
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 4;
    line-clamp: 4;
  }
  .reply.thinking {
    color: var(--muted);
  }
  .did em {
    margin-left: 6px;
    color: var(--subtle);
    font: 500 var(--fs-chrome) var(--font-ui);
  }
</style>
