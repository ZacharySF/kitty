<!-- Browser fixture for tests/looksGoalsCards.browser.test.mjs: each Goals and Flashcards look in a
     tile like home's, at the widths `?w=` lists (default a full tile and a half). -->
<script>
  import { LOOKS as GOALS } from "/src/lib/home/looks/goals/index.ts";
  import { LOOKS as CARDS } from "/src/lib/home/looks/cards/index.ts";

  const params = new URLSearchParams(location.search);
  const which = params.get("widget") ?? "all";
  const only = params.get("look");
  const widths = (params.get("w") ?? "560,280").split(",").map(Number);
  const lists = [
    ...(which === "cards" ? [] : [{ widget: "goals", looks: GOALS }]),
    ...(which === "goals" ? [] : [{ widget: "cards", looks: CARDS }]),
  ];
  const rows = lists.flatMap(({ widget, looks }) => looks.filter((look) => !only || look.id === only).map((look) => ({ widget, look })));
  let views = $state([]);
  const onview = (view) => views.push(view);
  window.looksViews = views;
  // The board's tile tokens, until the build defines them; theirs win once they do.
  const defined = getComputedStyle(document.documentElement).getPropertyValue("--tile-ink").trim() !== "";
</script>

<main class="harness" class:stand-in={!defined}>
  {#each rows as { widget, look } (`${widget}:${look.id}`)}
    <div class="row" data-look={`${widget}:${look.id}`}>
      <span class="label">{widget}:{look.id}</span>
      {#each widths as width, index (index)}
        <div class="slot tile" style:width={`${width}px`} data-width={width}>
          <div class="content">
            {#await look.load() then module}
              <module.default id={`look-${widget}-${look.id}-${index}-${widget}`} revision={0} {onview} />
            {/await}
          </div>
        </div>
      {/each}
    </div>
  {/each}
</main>

<style>
  :global(body) {
    margin: 0;
    background: var(--canvas);
    color: var(--ink);
  }
  .harness {
    display: grid;
    gap: 20px;
    padding: 20px;
  }
  .stand-in {
    --tile-ink: var(--ink);
    --tile-muted: var(--muted);
    --tile-well: color-mix(in srgb, var(--ink) 12%, transparent);
    --tile-well-hi: color-mix(in srgb, var(--ink) 20%, transparent);
    --tile-inner-radius: 14px;
    --tile-accent: var(--accent);
    --tile-on-accent: var(--solid-void);
    --tile-accent-ink: var(--accent);
    --tile-number-font: var(--font-code);
    --tile-number-weight: 500;
    --tile-number-tracking: -0.04em;
    --tile-title-font: 600 var(--fs-subheading) / 1.2 var(--font-ui);
    --tile-title-ink: var(--muted);
    --tile-pad: 18px;
    --tile-radius: 22px;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 20px;
  }
  .label {
    width: 100%;
    color: var(--muted);
    font: 12px var(--font-code);
  }
  .slot.tile {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    min-height: 140px;
    padding: var(--tile-pad);
    border-radius: var(--tile-radius);
    background: var(--tile-surface, color-mix(in srgb, var(--ink) 7%, var(--solid-void, #000)));
  }
  .content {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .content > :global(.home-widget) {
    flex: 1;
  }
</style>
