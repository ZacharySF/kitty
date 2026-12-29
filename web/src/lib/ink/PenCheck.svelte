<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../api";
  import Icon from "../Icon.svelte";
  import { Trace } from "./nibs";
  import { chosen } from "./chosen.svelte";
  import { fillShape, fillsOf } from "./paint";
  import { report, type Heard, type Report } from "./penCheck";
  import { heldOf, pressureOf, samplesOf } from "./press";
  import { Wet } from "./wet";

  /** Twenty seconds of scribbling, from which the workspace keeps what the pen on this computer delivers. */
  let { onclose }: { onclose: () => void } = $props();
  const LASTS = 20_000;
  let dialog = $state<HTMLDialogElement>(), still = $state<HTMLCanvasElement>(), wetCanvas = $state<HTMLCanvasElement>();
  let left = $state(LASTS / 1000), found = $state.raw<Report | null>(null), failed = $state("");
  const heard: Heard[] = [], down: boolean[] = [], batches: number[] = [];
  let writing: { wet: Wet; x: number; y: number; began: number } | null = null;
  let started = 0, frame = 0, clock: ReturnType<typeof setInterval> | undefined, kinds = new Set<string>();
  const ink = () => getComputedStyle(still!).color;

  onMount(() => {
    dialog!.showModal();
    for (const canvas of [still!, wetCanvas!]) { canvas.width = canvas.clientWidth * devicePixelRatio; canvas.height = canvas.clientHeight * devicePixelRatio; }
    return () => { clearInterval(clock); cancelAnimationFrame(frame); };
  });
  function note(event: PointerEvent) {
    if (found || event.pointerType === "touch") return;
    kinds.add(event.pointerType);
    const all = samplesOf(event), now = performance.now();
    batches.push(all.length);
    for (const s of all) {
      heard.push([Math.round(s.timeStamp * 10) / 10, Math.round(now * 10) / 10, Math.round(s.clientX * 100) / 100, Math.round(s.clientY * 100) / 100, Math.round(s.pressure * 10000) / 10000, s.tiltX, s.tiltY, heldOf(s)]);
      down.push(!!writing);
      writing?.wet.recording.push(s.clientX - writing.x, s.clientY - writing.y, pressureOf(s), s.tiltX, s.tiltY, s.timeStamp - writing.began);
    }
    if (writing) frame ||= requestAnimationFrame(show);
  }
  function show() {
    frame = 0;
    writing?.wet.paint({ x: writing.x, y: writing.y, zoom: 1 }, devicePixelRatio, [writing.x, writing.y], []);
  }
  function press(event: PointerEvent) {
    if (event.pointerType === "touch") return;
    event.preventDefault();
    writing = { wet: new Wet(wetCanvas!, { nib: chosen.nib, width: 3, color: ink() }, 1), x: event.clientX, y: event.clientY, began: event.timeStamp };
    note(event);
    if (started) return;
    started = performance.now();
    clock = setInterval(() => {
      left = Math.max(0, Math.ceil((LASTS - performance.now() + started) / 1000));
      if (!left) void finish();
    }, 200);
  }
  function lift() {
    if (!writing) return;
    const { wet, x, y } = writing, ctx = still!.getContext("2d")!;
    writing = null;
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, x * devicePixelRatio, y * devicePixelRatio);
    fillShape(ctx, { fills: fillsOf(new Trace(wet.stroke.nib, 3, 1).update(wet.recording.samples, true).dabs), middle: null }, ink(), wet.stroke.nib, 1, { x, y });
    wet.clear();
  }
  async function finish() {
    clearInterval(clock);
    lift();
    found = report(heard, down);
    try {
      await api("/notes/pen", { check: { at: new Date().toISOString(), engine: navigator.userAgent, screen: [screen.width, screen.height, devicePixelRatio], kinds: [...kinds], report: found, batches, samples: heard } });
    } catch (cause) { failed = (cause as Error).message; }
  }
  const seen = $derived<[string, string][]>(!found ? [] : [
    ["Samples a second", `${found.rate}`], ["Longest gap", `${found.gap} ms`],
    ["Pressure", found.pressure.steps > 2 ? `${found.pressure.least} to ${found.pressure.most}, ${found.pressure.steps} steps` : "none"],
    ["Tilt", found.tilt.x[0] || found.tilt.x[1] || found.tilt.y[0] || found.tilt.y[1] ? `${found.tilt.x.join(" to ")}°, ${found.tilt.y.join(" to ")}°` : "none"],
    ["Eraser end", found.eraser ? "yes" : "not used"], ["Buttons", [found.barrel && "lower", found.upper && "upper"].filter(Boolean).join(" and ") || "not used"],
    ["Hover", found.hover ? "yes" : "none"],
  ]);
</script>

<dialog class="check" bind:this={dialog} aria-label="Pen check" {onclose} oncancel={onclose}>
  <canvas bind:this={still} aria-hidden="true"></canvas>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <canvas class="wet" bind:this={wetCanvas} data-ink onpointerdown={press} onpointermove={note} onpointerup={lift} onpointercancel={lift}
    oncontextmenu={(event) => event.preventDefault()}></canvas>
  <div class="words" role="status">
    {#if found}
      <h2>{failed ? "Not saved" : "Saved"}</h2>
      {#if failed}<p>{failed}</p>{/if}
      <dl>{#each seen as [name, value] (name)}<dt>{name}</dt><dd>{value}</dd>{/each}</dl>
    {:else}
      <h2>{left}</h2>
      <p>Write, press hard and lightly, tilt, turn it round, hold each button.</p>
    {/if}
  </div>
  <button type="button" class="icon-button" aria-label="Close" title="Close · Esc" onclick={() => dialog?.close()}><Icon name="close" size={15} /></button>
</dialog>

<style>
  /* Outranks the shared dialog: this one is a page to write on. */
  :global(:root body) dialog.check { position: fixed; inset: 0; width: 100vw; max-width: none; height: 100dvh; max-height: none; margin: 0; padding: 0; border: 0; border-radius: 0; background: var(--solid-void); color: var(--ink); }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; color: var(--ink); touch-action: none; cursor: crosshair; }
  .words { position: absolute; top: 24px; left: 28px; max-width: 420px; pointer-events: none; }
  h2 { margin: 0 0 6px; font-size: var(--fs-title); font-variant-numeric: tabular-nums; }
  p { margin: 0; color: var(--muted); }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px 20px; margin: 14px 0 0; }
  dt { color: var(--muted); }
  dd { margin: 0; font-variant-numeric: tabular-nums; }
  button { position: absolute; top: 20px; right: 20px; }
</style>
