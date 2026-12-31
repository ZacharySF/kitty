<script lang="ts">
  import { costLabel, difference, type RikaApproval } from "./rika";
  import { rika } from "./session.svelte";

  /** Something Rika may only do with your yes: what it is, and Approve or Reject; one quiet line once that is said. */
  let { approval }: { approval: RikaApproval } = $props();
  const SETTLED = { pending: "", approved: "Approved", rejected: "Rejected", expired: "Expired" } as const;
  const lines = $derived(difference(approval));
  const cost = $derived(costLabel(approval.cost_usd));
</script>

{#if (approval.status ?? "pending") === "pending"}
  <article class="rika-ask" aria-label={approval.summary}>
    <header><h3>{approval.summary}</h3></header>
    {#if approval.detail || cost}<div class="detail">
        {#if lines}<pre>{#each lines as line, index (index)}<span class={line.kind}>{line.text}{"\n"}</span>{/each}</pre>
        {:else if approval.detail}<p>{approval.detail}</p>{/if}
        {#if cost}<p>Estimated cost {cost}</p>{/if}
      </div>{/if}
    <footer>
      <button type="button" class="button" onclick={() => void rika.decide(approval.id, "reject")}>Reject</button>
      <button type="button" class="button primary" onclick={() => void rika.decide(approval.id, "approve")}>Approve</button>
    </footer>
  </article>
{:else}
  <article class="rika-settled" aria-label={approval.summary}><span>{approval.summary}</span><span>{SETTLED[approval.status ?? "pending"]}</span></article>
{/if}

<style>
  .detail {
    display: grid;
    gap: 2px;
    margin-top: -6px;
    padding: 0 14px 12px;
  }
  p {
    margin: 0;
    color: var(--muted);
    font-size: var(--fs-control);
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  /* What a file loses and gains, whole: it is what Approve says yes to. */
  pre {
    max-height: 46vh;
    margin: 0;
    overflow: auto;
    color: var(--muted);
    font: var(--fs-label) / 1.6 var(--font-code);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .added {
    color: var(--success);
  }
  .removed {
    color: var(--error);
  }
</style>
