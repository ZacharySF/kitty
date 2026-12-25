<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../api";
  import { usePageMenu } from "../workspaceContext.svelte";
  import UsageBars from "./UsageBars.svelte";
  import { dayCost, money, type UsageKind, type UsageOverview } from "./usage";

  /**
   * The Usage tab of Rika's page: what Rika, AI requests and the coding agents spent today and over 30 days, a bar a
   * day, and the daily limit, which is Rika's and AI requests' alone. The ⋯ menu chooses whose session logs on this
   * computer are counted; nothing but numbers is kept.
   */
  const POLL_MS = 5000;
  let usage = $state<UsageOverview | null>(null);
  let limit = $state<{ spent: number; cap: number } | null>(null);
  let error = $state("");
  let busy = $state(false);
  const today = $derived(usage?.days.at(-1));
  usePageMenu(() => (usage?.kinds ?? []).map((kind) => ({ label: `Count ${kind.label}`, checked: kind.enabled, disabled: busy, onselect: () => void flip(kind) })));

  async function load() {
    try {
      usage = await api<UsageOverview>("/usage");
      error = "";
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  async function flip(kind: UsageKind) {
    busy = true;
    try {
      usage = await api<UsageOverview>("/usage/settings", { kind: kind.kind, enabled: !kind.enabled });
      error = "";
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
  onMount(() => {
    void load();
    void api<{ spent_today: number; daily_budget_usd: number }>("/ai/status")
      .then((status) => (limit = { spent: status.spent_today, cap: status.daily_budget_usd })).catch(() => { /* Usage still shows without it. */ });
    // While the first read of a long history runs, ask again sooner.
    let timer = 0;
    const again = () => {
      timer = window.setTimeout(async () => {
        if (!document.hidden) await load();
        again();
      }, usage?.scanning ? 1000 : POLL_MS);
    };
    again();
    return () => window.clearTimeout(timer);
  });
</script>

<section class="page-scroll" aria-label="Usage">
  <div class="usage">
    {#if error}<p role="alert">{error}</p>{/if}
    {#if usage}
      <dl>
        <div><dt>Today</dt><dd class="figure">{money(today ? dayCost(today) : 0) || "$0"}</dd></div>
        <div><dt>30 days</dt><dd class="figure">{money(usage.total.cost_usd) || "$0"}</dd></div>
      </dl>
      <UsageBars days={usage.days} />
      {#if limit}
        <div class="limit">
          <span>Rika's daily limit</span>
          <span class="meter" role="meter" aria-label="Rika's daily limit" aria-valuemin={0} aria-valuemax={limit.cap} aria-valuenow={Math.min(limit.spent, limit.cap)}
            style:--tone={limit.spent >= limit.cap ? "var(--warning)" : undefined}><i style:--share={limit.cap ? Math.min(1, limit.spent / limit.cap) : 0}></i></span>
          <span class="of">${limit.spent.toFixed(2)} of ${limit.cap.toFixed(2)}</span>
          <a href="#settings/rika">Change</a>
        </div>
      {/if}
    {/if}
  </div>
</section>

<style>
  .usage {
    display: grid;
    gap: 34px;
    max-width: 64rem;
    padding: 26px var(--page-x);
  }
  dl {
    display: flex;
    gap: 56px;
    margin: 0;
  }
  dt {
    margin-bottom: 8px;
  }
  dt,
  .limit {
    color: var(--muted);
    font-size: var(--fs-control);
  }
  dd {
    margin: 0;
    font-size: 44px;
  }
  .limit {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 16px;
    padding-top: 18px;
    border-top: 1px solid var(--hairline);
  }
  .meter {
    flex: 1;
    min-width: 140px;
  }
  .of {
    color: var(--ink);
    font-variant-numeric: tabular-nums;
  }
  a {
    text-decoration: none;
  }
  a:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  p {
    margin: 0;
    color: var(--muted);
  }
  @media (max-width: 760px) {
    .usage {
      gap: 26px;
      padding: 20px 14px;
    }
    dl {
      gap: 32px;
    }
    dd {
      font-size: 34px;
    }
  }
</style>
