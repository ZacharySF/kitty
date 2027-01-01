<script lang="ts">
  import { onMount } from "svelte";
  import { roll, stamp } from "./random";
  import platform from "./scenes/platform.jpg";
  import corridor from "./scenes/corridor.jpg";
  import beams from "./scenes/beams.jpg";

  /**
   * Kitty's ground: one of three film stills (a train leaving a platform, a green corridor,
   * a car park against a blue dusk), cross-processed and grainy, framed differently on every
   * load (random.ts). On home, where the window shows it bare, the name down the right edge
   * in signal orange or tube yellow and the camera's date stamp under it, set like a record
   * sleeve. The stills are drawn, not photographed (scripts/kitty-theme-scenes.py).
   */
  const STILLS = { platform, corridor, beams };
  const view = roll(crypto.getRandomValues(new Uint32Array(1))[0]);
  onMount(() => {
    // The panes take the still's cast (aero.css).
    document.documentElement.dataset.aeroStill = view.still;
    return () => delete document.documentElement.dataset.aeroStill;
  });
</script>

<div class="aero" style:--aero-ink={view.ink}>
  <img class="still" class:flipped={view.flipped} src={STILLS[view.still]} alt="" style:object-position={`${view.x}% ${view.y}%`} />
  <i class="shade"></i>
  <p class="word" data-ornament><i></i><i></i>RIKA!</p>
  <p class="stamp" data-ornament>{stamp(new Date())}</p>
</div>

<style>
  .aero {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: #050a0b;
  }
  .still {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .still.flipped {
    scale: -1 1;
  }
  /* The page is read in the dark: the still stays a still, not a lamp. */
  .shade {
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, rgb(0 0 0 / 0.6), rgb(0 0 0 / 0.64) 38%, rgb(0 0 0 / 0.68));
  }
  /* The name runs down the right edge, under what is due, like the spine of a sleeve. */
  .word {
    position: absolute;
    top: 124px;
    right: 3px;
    margin: 0;
    color: var(--aero-ink);
    font: 700 43px / 0.9 var(--font-ui);
    letter-spacing: -0.04em;
    white-space: nowrap;
    writing-mode: vertical-rl;
  }
  /* The sleeve's two squares, before the word. */
  .word i {
    display: inline-block;
    width: 0.56em;
    height: 0.56em;
    margin-bottom: 0.16em;
    background: currentColor;
  }
  .word i + i {
    margin-bottom: 0.4em;
  }
  .stamp {
    position: absolute;
    right: 12px;
    bottom: 12px;
    margin: 0;
    color: #ff7a2f;
    font: 700 15px/1 var(--font-ui);
    font-variant-numeric: tabular-nums;
    opacity: 0.9;
  }
  /* Both need a bare gutter: none on a page, beside Rika's dock or in a narrow window. */
  :global(:root:has(main.pane, .dock)) :is(.word, .stamp) {
    display: none;
  }
  @media (max-width: 1510px) {
    .word,
    .stamp {
      display: none;
    }
  }
</style>
