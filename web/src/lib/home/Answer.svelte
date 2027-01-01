<script lang="ts">
  import ReplyText from "../rika/ReplyText.svelte";
  import { saysOnlyWhatItDid, type Block } from "../rika/rika";
  import RikaActions from "../rika/RikaActions.svelte";
  import RikaApproval from "../rika/RikaApproval.svelte";
  import RikaConfirm from "../rika/RikaConfirm.svelte";
  import RikaMail from "../rika/RikaMail.svelte";
  import RikaPlan from "../rika/RikaPlan.svelte";

  /** What Rika answered to the last thing asked on home, while she writes it, and what she needs a yes for. Pressed, her page opens. */
  let { blocks, onopen, middle = false }: { blocks: readonly Block[]; onopen: () => void; middle?: boolean } = $props();
</script>

<div class="answer" class:middle data-on-art aria-live="polite">
  {#each blocks as block (block.key)}
    {#if block.kind === "message" && block.message.role === "rika"}
      {@const { message, actions } = block}
      {#if message.text && !saysOnlyWhatItDid(message, actions)}
        <div class="said"><button type="button" aria-label="Open the conversation" onclick={onopen}></button><p><ReplyText text={message.text} /></p></div>
      {/if}
      {#if message.status === "failed"}<p class="failed">This reply did not finish.</p>{/if}
      {#if actions.length}<div class="card"><RikaActions {actions} /></div>{/if}
    {:else if block.kind !== "day" && block.kind !== "message"}
      <div class="card">
        {#if block.kind === "actions"}<RikaActions actions={block.actions} />
        {:else if block.kind === "mail"}<RikaMail drafts={block.drafts} />
        {:else if block.kind === "approval"}<RikaApproval approval={block.approval} />
        {:else if block.plan.plan_kind === "confirm" || block.plan.plan_kind === "checkin"}<RikaConfirm plan={block.plan} />
        {:else}<RikaPlan plan={block.plan} />{/if}
      </div>
    {/if}
  {/each}
</div>

<style>
  .answer {
    display: grid;
    gap: 16px;
    width: min(720px, 100%);
    text-align: left;
  }
  .said {
    position: relative;
    animation: come 900ms ease;
  }
  /* Pressed anywhere it opens; a link in it is its own. */
  .said > button {
    position: absolute;
    inset: 0;
    background: none;
  }
  p {
    position: relative;
    margin: 0;
    color: var(--ink);
    font-size: 24px;
    line-height: 34px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    pointer-events: none;
  }
  p :global(button) {
    pointer-events: auto;
  }
  .middle p {
    font-size: 28px;
    line-height: 40px;
    text-align: center;
  }
  .card {
    animation: come 900ms ease;
  }
  p.failed {
    color: var(--error);
    font-size: 17px;
    line-height: 24px;
  }
  @keyframes come {
    from { opacity: 0; }
  }
</style>
