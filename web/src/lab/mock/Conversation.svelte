<script lang="ts">
  import RikaMark from "../../lib/rika/RikaMark.svelte";

  /** RikaConversation's look: the first message and Rika's answer, synthetic. `short` keeps one line of the plan. */
  let { short = false }: { short?: boolean } = $props();
</script>

<ol class="conversation">
  <li class="you"><p>Plan my day</p></li>
  <li class="said">
    <span class="mark"><RikaMark size={12} /></span>
    <div>
      {#if short}
        <p>Three things today: email the lab report at 9:30, the Quant Research Intern (demo) interview at 14:00, the gym at 18:00.</p>
      {:else}
        <p>Three things are fixed today. Here is a plan around them:</p>
        <ul>
          <li><b>9:30</b> Email the lab report (15 min)</li>
          <li><b>10:00</b> Ch. 7 problem set, two focus blocks</li>
          <li><b>14:00</b> Quant Research Intern (demo) interview</li>
          <li><b>16:00</b> Follow up with Northwind Labs (demo)</li>
          <li><b>18:00</b> Gym with Jordan</li>
        </ul>
        <p>Shall I put the focus blocks on your calendar?</p>
      {/if}
    </div>
  </li>
  {#if !short}
    <li class="card">
      <header><span class="kind">Add events</span><span class="state">Waiting</span></header>
      <p>Two focus blocks, 10:00 and 11:00</p>
      <div class="decide"><span class="pill">Reject</span><span class="pill primary">Approve</span></div>
    </li>
  {/if}
</ol>

<style>
  .conversation {
    display: grid;
    gap: 14px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 13.5px;
    line-height: 1.5;
  }
  p {
    margin: 0;
  }
  .you {
    display: grid;
    justify-items: end;
    margin-left: 56px;
  }
  .you p {
    padding: 8px 13px;
    border-radius: 16px 16px 5px 16px;
    background: color-mix(in srgb, var(--ink) 8%, transparent);
  }
  .said {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 10px;
    margin-right: 16px;
  }
  .said > div {
    display: grid;
    gap: 6px;
  }
  .mark {
    display: grid;
    margin-top: 4px;
  }
  ul {
    display: grid;
    gap: 3px;
    margin: 0;
    padding-left: 18px;
  }
  b {
    font-variant-numeric: tabular-nums;
  }
  .card {
    --tone: var(--warning);
    display: grid;
    gap: 3px;
    margin-left: 22px;
    padding: 7px 11px;
    border-left: 2px solid color-mix(in srgb, var(--tone) 70%, transparent);
    border-radius: 0 8px 8px 0;
    background: color-mix(in srgb, var(--warning) 7%, transparent);
  }
  .card header {
    display: flex;
    justify-content: space-between;
  }
  .kind {
    color: var(--muted);
    font-size: 12px;
  }
  .state {
    color: var(--tone);
    font-size: 12px;
    font-weight: 500;
  }
  .card p {
    font-size: 12.5px;
  }
  .decide {
    display: flex;
    justify-content: end;
    gap: 6px;
    margin-top: 4px;
  }
  .decide .pill {
    font-size: 12px;
  }
</style>
