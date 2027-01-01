<script lang="ts">
  import { onMount } from "svelte";
  import { still } from "../motion";
  import type { ThemeTokens } from "./contract";
  import { motifOf } from "./index";
  import { pictureOf } from "./sleeves";

  /**
   * Ctrl + Y: the looks stand one behind the other like records in a crate (owner, lab "Changing the look", hand D). The front
   * one faces him, its name is under it, and the page behind wears it once he rests on it. Ctrl + Y, the arrows, the wheel or a
   * drag leaf on, a press on one behind brings it to the front; Enter or a press beside keeps the front one, Escape brings back
   * the look he came from.
   */
  let { themes, current, onwear, onkeep, oncancel, ongone }: {
    themes: readonly ThemeTokens[];
    current: string;
    /** He rests on this one. */
    onwear: (id: string) => void;
    onkeep: (id: string) => void;
    oncancel: () => void;
    /** It is closed and out of sight. */
    ongone: () => void;
  } = $props();
  /** The stage is drawn for 1536 x 830 and stands on the window's foot, smaller in a small window. */
  const WIDE = 1536, HIGH = 830, LEAST = 700, NARROW = 380;
  /** How long he rests on a look before it is put on, in ms: the sleeves stand by then. How fast they settle, per second. */
  const RESTS = 420, SPRING = 11, TURN = 160;
  const ORDER = ["kitty", "cram-sky", "sky", "desktop", "c", "bloodluxe", "speed", "halfblood", "red", "pretti"];
  const place = (id: string) => (ORDER.indexOf(id) + ORDER.length + 1) % (ORDER.length + 1);
  const looks = $derived([...themes].sort((a, b) => place(a.id) - place(b.id)));
  const count = $derived(looks.length);
  const round = (at: number) => ((at % count) + count) % count;

  let crate: HTMLElement, shade: HTMLElement;
  let scale = $state(1);
  const sleeves: HTMLElement[] = [];
  let front = $state(0);
  const look = $derived(looks[front]);
  let open = true, p = 0, goal = 0, speed = 0, up = 0, last = 0, turned = 0, frame = 0, rest: ReturnType<typeof setTimeout> | undefined;
  let drag: { y: number; from: number; far: number } | null = null;

  /** Each sleeve has a place: 0 in front, 1, 2, … behind it, and from 0 to -1 it tips towards him and is put to the back. */
  function draw() {
    for (const [i, sleeve] of sleeves.entries()) {
      let d = round(i - p);
      if (d > count - 1) d -= count;
      const falls = d < 0, back = Math.max(0, d), tilt = falls ? 78 * -d : 0;
      sleeve.style.transform = `translate3d(0, ${(1 - up) * (460 + back * 60)}px, ${-back * 45}px) translateY(${falls ? 40 * d * d : -back * 30}px) rotateX(${-tilt}deg) rotateX(${-Math.min(1, back) * 7}deg)`;
      sleeve.style.opacity = String(falls ? Math.min(1, Math.max(0, 1.25 + d * 1.25)) : count > 4 && d > count - 2 ? count - 1 - d : 1);
      sleeve.style.zIndex = String(falls ? 50 : 40 - Math.round(back * 2));
      sleeve.style.setProperty("--dark", String(Math.min(0.5, back * 0.055)));
    }
    shade.style.opacity = String(up);
  }
  function step(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000), rise = open ? 1 : 0;
    last = now;
    if (!drag && now - turned > TURN) goal = Math.round(goal);
    const d = p - goal, b = speed + SPRING * d, e = Math.exp(-SPRING * dt);
    p = goal + (d + b * dt) * e;
    speed = (b - SPRING * (d + b * dt)) * e;
    up += (rise - up) * (1 - Math.exp(-dt * SPRING));
    if (still()) { p = goal; speed = 0; up = rise; }
    if (Math.abs(up - rise) < 0.002) up = rise;
    const rests = Math.abs(p - goal) < 0.001 && Math.abs(speed) < 0.001 && Number.isInteger(goal) && up === rise;
    if (rests) p = goal;
    draw();
    if (!open && !up) ongone();
    else frame = rests ? 0 : requestAnimationFrame(step);
  }
  function go() {
    front = round(Math.round(goal));
    if (!frame) { last = performance.now(); frame = requestAnimationFrame(step); }
    clearTimeout(rest);
    rest = setTimeout(() => { if (open) onwear(looks[front].id); }, RESTS);
  }
  function leaf(by: number) {
    goal = Math.round(goal) + by;
    turned = performance.now();
    go();
  }
  let before: Element | null;
  function close(keep: boolean) {
    if (!open) return;
    open = false;
    clearTimeout(rest);
    if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    if (keep) onkeep(look.id);
    else oncancel();
    go();
    clearTimeout(rest);
  }
  function key(event: KeyboardEvent) {
    // The window's own keys wait.
    event.stopPropagation();
    if (!open) return;
    const chord = (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "y";
    const by = chord ? (event.shiftKey ? -1 : 1) : event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (by) leaf(by);
    else if (event.key === "Enter") close(true);
    else if (event.key === "Escape") close(false);
    else if (event.key !== "Tab") return;
    event.preventDefault();
  }
  function wheel(event: WheelEvent) {
    event.preventDefault();
    const d = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (event.deltaMode === 1 || Math.abs(d) >= 100) return leaf(Math.sign(d));
    goal += d / 260;
    turned = performance.now();
    go();
  }
  function down(event: PointerEvent) {
    event.preventDefault();
    drag = { y: event.clientY, from: goal, far: 0 };
    crate.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent) {
    if (!drag) return;
    const d = (event.clientY - drag.y) / scale;
    drag.far = Math.max(drag.far, Math.abs(d));
    if (drag.far > 6) { goal = drag.from + d / 90; go(); }
  }
  function release(event: PointerEvent) {
    if (!drag) return;
    const { far } = drag, { clientX: x, clientY: y } = event;
    drag = null;
    turned = 0;
    if (far > 6) return go();
    // A press on the top of one behind brings that one to the front; anywhere else keeps the front one.
    const hit = sleeves.map((sleeve, i) => ({ back: Math.round(round(i - p)), box: sleeve.getBoundingClientRect() }))
      .filter(({ box }) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom).sort((a, b) => a.back - b.back)[0];
    if (hit?.back) leaf(hit.back);
    else close(true);
  }
  function fit() { scale = Math.min(1, innerHeight / LEAST, innerWidth / NARROW); }

  onMount(() => {
    before = document.activeElement;
    p = goal = front = Math.max(0, looks.findIndex(({ id }) => id === current));
    fit();
    draw();
    crate.showPopover();
    crate.focus({ preventScroll: true });
    go();
    clearTimeout(rest);
    crate.addEventListener("wheel", wheel, { passive: false });
    return () => { cancelAnimationFrame(frame); clearTimeout(rest); };
  });
  const holds = (picture: HTMLElement) => (box: Element) => { box.append(picture); };
  /** A look's own colours on its sleeve, over those of the look that is on. */
  const colours = ({ roles, graph }: ThemeTokens) => [
    ...Object.entries(roles).map(([role, colour]) => `--br-${role}: ${colour}; --solid-${role}: ${colour}`), ...graph.map((colour, i) => `--c${i + 1}: ${colour}; --tile-${i + 1}: ${colour}`),
    `--ink: ${roles.ink}; --muted: ${roles.mute}; --subtle: ${roles.dim}; --accent: ${roles.signal}`,
  ].join("; ");
</script>

<svelte:window onresize={fit} />
<!-- svelte-ignore a11y_no_noninteractive_element_interactions (the keys are the dialog's own) -->
<div bind:this={crate} class="crate" popover="manual" role="dialog" aria-modal="true" aria-label="Themes" tabindex="-1"
  onkeydown={key} onpointerdown={down} onpointermove={move} onpointerup={release} onpointercancel={() => { drag = null; turned = 0; go(); }}>
  <div class="stage" style:width={`${WIDE}px`} style:height={`${HIGH}px`} style:scale={scale}>
    <div class="shade" bind:this={shade} style:--ground={look.roles.void}></div>
    {#each looks as one, i (one.id)}
      <div class="sleeve" data-look={one.id} bind:this={sleeves[i]} style={colours(one)}>
        {#await pictureOf(one) then picture}
          {#if picture}<div class="whole" {@attach holds(picture)}></div>
          {:else if one.through}<p>{one.label}</p>
          {:else if one.id !== "kitty"}
            {#await motifOf(one.id) then motif}
              {#if motif?.EmptyArt}{@const Figure = motif.EmptyArt}<div class="figure"><Figure /></div>
              {:else}<div class="band"></div>{/if}
            {/await}
          {/if}
        {/await}
        <i></i>
      </div>
    {/each}
    <p class="name" aria-live="polite" style:--ground={look.roles.void} style:color={look.roles.ink}>{look.label}</p>
  </div>
</div>

<style>
  /* Said three times: it is no pane, as every other thing that opens over the page is (styles.css, Overlays). */
  .crate.crate.crate {
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100dvh;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    overflow: clip;
    border: 0;
    border-radius: 0;
    outline: none;
    background: none;
    box-shadow: none;
    backdrop-filter: none;
    animation: none;
    cursor: pointer;
    touch-action: none;
    user-select: none;
    /* While the page behind goes over to another look the sleeves go on moving over it. */
    view-transition-name: crate;
  }
  .stage {
    position: absolute;
    bottom: 0;
    left: calc(50% - 768px);
    perspective: 1500px;
    perspective-origin: 768px -120px;
    transform-origin: 50% 100%;
  }
  .shade {
    position: absolute;
    inset: -200px 0 0;
    background: radial-gradient(380px 560px at 768px 670px, color-mix(in srgb, var(--ground) 88%, transparent) 36%, transparent);
  }
  .sleeve {
    position: absolute;
    top: 424px;
    left: 618px;
    width: 300px;
    height: 300px;
    background: var(--solid-void);
    box-shadow: 0 -1px 0 rgb(255 255 255 / 0.16);
    backface-visibility: hidden;
    transform-origin: 50% 100%;
    will-change: transform, opacity;
  }
  .sleeve > * {
    position: absolute;
    inset: 0;
  }
  .whole > :global(*) {
    display: block;
    width: 100%;
    height: 100%;
  }
  i {
    background: rgb(0 0 0 / var(--dark, 0));
  }
  .sleeve[data-look="kitty"] i {
    box-shadow: inset 0 0 0 1px #48484a;
  }
  .sleeve:not(:global([data-look="kitty"])) i {
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.13);
  }
  .figure {
    display: grid;
    place-items: center;
  }
  /* A look of colours alone: its six. */
  .band {
    top: auto;
    height: 72px;
    background: linear-gradient(90deg, var(--c1), var(--c2), var(--c3), var(--c4), var(--c5), var(--c6));
    mask: var(--dither-band);
  }
  .sleeve p {
    display: grid;
    place-items: center;
    margin: 0;
    color: var(--ink);
    font: 400 24px / 30px var(--font-ui);
  }
  .name {
    position: absolute;
    top: 742px;
    right: 0;
    left: 0;
    max-width: none;
    margin: 0;
    font: 400 24px / 30px var(--font-ui);
    text-align: center;
    text-shadow: 0 0 3px var(--ground), 0 0 6px var(--ground), 0 0 12px var(--ground), 0 0 20px var(--ground), 0 0 28px var(--ground);
    pointer-events: none;
  }
</style>
