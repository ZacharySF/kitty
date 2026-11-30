<script lang="ts">
  import AppFrame from "../mock/AppFrame.svelte";
  import { TODAY_HOME } from "../mock/data";
  import EditBar from "../mock/EditBar.svelte";
  import HomeMock from "../mock/HomeMock.svelte";
  import RikaPanel from "../mock/RikaPanel.svelte";
  import Tile from "../mock/Tile.svelte";
  import QuestionCard from "../QuestionCard.svelte";
  import { question } from "../spec";

  /* Section 4: Rika's place on home, in edit mode. Today's home from the reference shot. */
  const { columns, tones } = TODAY_HOME;
</script>

{#snippet zones(drop = "right")}
  <div class="zones">
    {#each ["Left", "Middle", "Right"] as zone (zone)}
      <span class="zone" class:over={zone.toLowerCase() === drop}>Drop Rika {zone.toLowerCase()}</span>
    {/each}
  </div>
  <div class="ghost"><RikaPanel short body="chat" /></div>
{/snippet}

{#snippet q8(k: string)}
  {#if k === "today"}
    <AppFrame><HomeMock side="left" editing {columns} {tones}><EditBar /></HomeMock></AppFrame>
  {:else if k === "A"}
    <AppFrame><HomeMock side="left" editing {columns} {tones}>{@render zones()}<EditBar side="left" /></HomeMock></AppFrame>
  {:else if k === "B"}
    <AppFrame><HomeMock side="left" editing {columns} {tones}><EditBar side="left" /></HomeMock></AppFrame>
  {:else if k === "C"}
    <AppFrame><HomeMock side="left" editing {columns} {tones}>{@render zones()}<EditBar /></HomeMock></AppFrame>
  {:else if k === "D"}
    <AppFrame>
      <div class="as-widget">
        <div class="col"><Tile widget="goals" tone={tones.goals} editing /><div class="rika-tile"><RikaPanel short body="chat" editing /></div></div>
        <div class="col"><Tile widget="week" tone={tones.week} editing /><Tile widget="pipeline" tone={tones.pipeline} editing /></div>
        <div class="col"><Tile widget="clock" tone={tones.clock} editing /></div>
      </div>
      <EditBar />
    </AppFrame>
  {/if}
{/snippet}

{#snippet q9(k: string)}
  {#if k === "today" || k === "A"}
    <AppFrame><HomeMock side="middle" editing {columns} {tones}><EditBar side={k === "A" ? "middle" : ""} /></HomeMock></AppFrame>
  {:else if k === "B"}
    <AppFrame>
      <div class="top">
        <div class="wide"><RikaPanel short body="chat" /></div>
        <div class="row">{#each columns.flat() as widget (widget)}<Tile {widget} tone={tones[widget]} />{/each}</div>
      </div>
    </AppFrame>
  {:else if k === "C"}
    <AppFrame>
      <HomeMock side="none" {columns} {tones} />
      <div class="floating"><RikaPanel short body="chat" /></div>
    </AppFrame>
  {/if}
{/snippet}

<QuestionCard section="placement" q={question("q8")} mock={q8} />
<QuestionCard section="placement" q={question("q9")} mock={q9} />

<style>
  .zones {
    position: absolute;
    inset: 12px 26px 96px;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 20px;
    pointer-events: none;
  }
  .zone {
    display: grid;
    place-items: center;
    border: 2px dashed color-mix(in srgb, var(--accent) 55%, transparent);
    border-radius: var(--r-menu);
    background: color-mix(in srgb, var(--solid-void, var(--canvas)) 70%, transparent);
    align-items: start;
    padding-top: 28px;
    color: var(--ink);
    font-size: 20px;
    font-weight: 600;
  }
  .zone.over {
    border-style: solid;
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 22%, var(--solid-void, var(--canvas)));
  }
  .ghost,
  .floating {
    background: var(--solid-void, var(--canvas));
    outline: 1px solid var(--border);
  }
  .ghost {
    position: absolute;
    top: 110px;
    right: 120px;
    width: 400px;
    height: 560px;
    transform: rotate(1.5deg);
    opacity: 0.92;
    box-shadow: 0 30px 70px color-mix(in srgb, black 40%, transparent);
    border-radius: var(--r-menu);
  }
  .as-widget {
    flex: 1;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 28px;
    padding: 12px 26px 96px;
    min-height: 0;
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: 28px;
    min-height: 0;
    --tile-h: 210px;
  }
  .col > :global(*) {
    flex: none;
  }
  .rika-tile {
    height: 400px;
  }
  .top {
    flex: 1;
    display: grid;
    grid-template-rows: 300px 230px;
    gap: 28px;
    padding: 12px 26px 0;
    min-height: 0;
    --tile-h: 210px;
  }
  .wide {
    min-height: 0;
  }
  .row {
    align-items: start;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 20px;
  }
  .floating {
    position: absolute;
    top: 120px;
    right: 160px;
    width: 420px;
    height: 560px;
    border-radius: var(--r-menu);
    box-shadow: 0 30px 80px color-mix(in srgb, black 45%, transparent);
  }
</style>
