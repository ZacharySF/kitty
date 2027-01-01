<script lang="ts">
  import { buildStore } from "../../build.svelte";
  import { changing } from "../change.svelte";
  import { stage } from "../stage.svelte";
  import catalogue from "./catalogue.json";
  import { homeOf, placeOf } from "../place";
  import { sidereal } from "../sun";
  import { lens, place, readStar, type Row } from "./stars";

  /**
   * The sky outside: the stars as they stand over the chosen place at this minute, looking north, turning round Polaris.
   * When it comes it runs through this evening once, 20 minutes a second, slowing into the clock's own pace; at that pace
   * a star near the edge moves a pixel in about 20 seconds, so a new picture every 2 seconds is enough. Nothing is asked
   * of the network. With less motion it shows the minute it was opened.
   */
  const FAST = 20 * 60, RUN = 5, SLOW = 2, PACE = 2000;
  const BACK = FAST * RUN + (FAST * SLOW) / 2;
  const stars = (catalogue as unknown as Row[]).map(readStar);
  const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const from = $derived(placeOf(buildStore.build.ui.themes.place, ZONE) ?? homeOf(ZONE));

  let canvas = $state<HTMLCanvasElement>();
  let width = $state(0), height = $state(0);
  /** When the run through the evening began; it is run once. */
  let began = 0, ran = false;

  function draw(pen: CanvasRenderingContext2D, ms: number, latitude: number, longitude: number) {
    const turned = sidereal(ms) + (longitude * Math.PI) / 180, view = lens(width, height), at = { x: 0, y: 0, high: 0 };
    pen.globalAlpha = 1;
    pen.fillStyle = "#000";
    pen.fillRect(0, 0, width, height);
    for (const star of stars) {
      if (!place(star, turned, latitude, view, at) || at.x < -5 || at.x > width + 5 || at.y < -5 || at.y > height + 5) continue;
      const low = Math.min(1, at.high / 6 + 0.2); // Dimmer near the horizon.
      const dot = (alpha: number, radius: number) => {
        pen.globalAlpha = alpha * low;
        pen.beginPath();
        pen.arc(at.x, at.y, radius, 0, 6.2832);
        pen.fill();
      };
      pen.fillStyle = star.colour;
      // A bright star's own light, spread as a lens spreads it.
      if (star.shine) {
        dot(0.1 * star.shine, star.size * 3.4);
        dot(0.22 * star.shine, star.size * 1.9);
      }
      dot(star.bright, star.size);
    }
  }

  $effect(() => {
    if (!canvas || !width || !height) return;
    const ratio = Math.min(2, devicePixelRatio || 1), { latitude, longitude } = from;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const pen = canvas.getContext("2d", { alpha: false })!;
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    const now = () => draw(pen, Date.now(), latitude, longitude);
    if (stage.still) return now();
    // It begins to turn when the look before it is gone: two pictures of the window at once are enough to draw.
    const first = () => draw(pen, Date.now() - BACK * 1000, latitude, longitude);
    if (!ran && changing()) return first();
    let frame = 0, timer = 0;
    const goOn = () => { now(); timer = window.setInterval(now, PACE); };
    const run = (time: number) => {
      began ||= time;
      const s = (time - began) / 1000;
      ran = s >= RUN + SLOW;
      if (ran) return goOn();
      const left = s < RUN ? FAST * (RUN - s) + (FAST * SLOW) / 2 : (FAST * (RUN + SLOW - s) ** 2) / (2 * SLOW);
      draw(pen, Date.now() - left * 1000, latitude, longitude);
      frame = requestAnimationFrame(run);
    };
    if (ran) goOn();
    else {
      first();
      frame = requestAnimationFrame(run);
    }
    return () => { cancelAnimationFrame(frame); clearInterval(timer); };
  });
</script>

<canvas bind:this={canvas} bind:clientWidth={width} bind:clientHeight={height}></canvas>

<style>
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
</style>
