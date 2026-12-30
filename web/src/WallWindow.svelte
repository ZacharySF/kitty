<script lang="ts">
  import { onMount } from "svelte";
  import { api, apiObjectUrl } from "./lib/api";
  import { SETTLES } from "./lib/ink/fresh";
  import { INKS } from "./lib/ink/inks";
  import { STRIDE } from "./lib/ink/samples";
  import { Scene, onPixels } from "./lib/ink/scene";
  import { SlideShow } from "./lib/ink/slides";
  import { CHANNEL, lookFor, partOf, spliced, type Look, type Told } from "./lib/ink/wall";
  import { Wet } from "./lib/ink/wet";
  import { emptyDocument, lightPaper, pagePainter, type CanvasDocument, type CanvasElement, type PageItem } from "./lib/notesCanvas";

  /** The page he writes on, large on the other screen (docs/GUIDE.md). It has nothing to press; Escape ends it. */
  let page: HTMLCanvasElement, over: HTMLCanvasElement;
  let look: Look | null = null, doc: CanvasDocument = { ...emptyDocument(), elements: [] };
  const images = new Map<string, HTMLImageElement>();
  let epoch = 0, turn = 0;
  /** The stroke under the pen, and where on the page it began; `dry`: the page has it with the next picture. */
  let line: { wet: Wet; start: [number, number] } | null = null, dry = false;
  /** How far down the page it looks, where it is going, and when it was last drawn. */
  let at = 0, to = 0, last = 0;
  let frame = 0, stale = true, scene: Scene<PageItem>, settling: ReturnType<typeof setTimeout> | undefined;
  const slides = new SlideShow(() => ask(), () => { /* His own window says that one is missing. */ });
  const NO_SLIDES: NonNullable<CanvasDocument["slides"]> = [];

  function ask(all = true) { stale ||= all; frame ||= requestAnimationFrame(paint); }
  const ageOf = (e: CanvasElement) => (e.at === undefined ? 1 : Math.max(0, Math.min(1, (Date.now() - e.at) / SETTLES)));
  const young = () => doc.elements.filter((e) => e.nib && INKS[e.nib].settles && ageOf(e) < 1);
  function settle(again?: CanvasElement[]) {
    clearTimeout(settling);
    if (again?.length) settling = setTimeout(() => { fresh = again; ask(); settle(young()); }, 1000);
  }
  let fresh: CanvasElement[] | undefined;

  function hear({ data }: MessageEvent<Told>) {
    if (data.look) { if (data.look.page !== look?.page) { turn++; at = to = 0; } look = data.look; }
    if (data.page || data.elements) {
      doc = { ...doc, ...data.page, elements: data.elements ? spliced(doc.elements, data.elements) : doc.elements };
      if (data.page) for (const key of Object.keys(doc) as (keyof CanvasDocument)[]) if (key !== "elements" && !(key in data.page)) delete doc[key];
      if (data.elements) { settle(young()); for (const e of data.elements.come) fetchPicture(e); }
    }
    if (data.line) {
      const { stroke, fine, start, blend, from, samples } = data.line;
      if (!line || !from || dry) {
        if (line) line.wet.clear();
        line = { wet: new Wet(over, stroke, fine), start };
        over.style.mixBlendMode = blend;
        dry = false;
      }
      for (let i = 0; i < samples.length; i += STRIDE) line.wet.recording.push(samples[i], samples[i + 1], samples[i + 2], samples[i + 3], samples[i + 4], samples[i + 5]);
      if (look) aim((start[1] + samples[samples.length - STRIDE + 1]) * look.view.zoom + look.view.y);
    } else if (data.line === null) dry = !!line;
    if (data.y !== undefined) aim(data.y);
    ask(!!(data.look || data.page || data.elements));
  }
  /** Has the pen in its middle, as far as the page goes. */
  function aim(y: number) { if (look) to = lookFor(y, (innerHeight * look.width) / innerWidth, look.height); }

  function fetchPicture(e: CanvasElement) {
    if (e.kind !== "image" || !e.attachment || images.has(e.attachment)) return;
    const image = new Image();
    images.set(e.attachment, image);
    apiObjectUrl(`/notes/attachments/${e.attachment}`).then((url) => {
      image.onload = () => { URL.revokeObjectURL(url); epoch++; ask(); };
      image.src = url;
    }, () => { /* His own window says that it is missing. */ });
  }

  function paint(now: number) {
    frame = 0;
    if (!look) return;
    const { view, width, height, ink, paper } = look, ratio = devicePixelRatio || 1;
    // As wide as his page; what of its height does not fit is above or below.
    const k = innerWidth / width, high = Math.max(innerHeight, height * k), shown = onPixels({ x: view.x * k, y: view.y * k, zoom: view.zoom * k }, ratio);
    if (stale) {
      stale = false;
      slides.take(doc.slides ?? NO_SLIDES, !lightPaper(paper));
      slides.look(shown, innerWidth, high, ratio);
      scene.paint(pagePainter(doc, images, ink, paper, epoch, { slides: slides.shown, turn, age: ageOf, again: fresh }), shown, innerWidth, high, ratio);
      fresh = undefined;
      if (over.width !== page.width || over.height !== page.height) { over.width = page.width; over.height = page.height; }
      for (const canvas of [page, over]) canvas.style.height = `${high}px`;
      document.documentElement.style.background = paper;
    }
    if (dry) { line?.wet.clear(); line = null; dry = false; }
    line?.wet.paint({ x: shown.x + line.start[0] * shown.zoom, y: shown.y + line.start[1] * shown.zoom, zoom: shown.zoom }, ratio, line.start, []);
    at += (to - at) * partOf(last ? now - last : 16);
    const rests = Math.abs(to - at) * k * ratio < 0.5;
    if (rests) at = to;
    last = rests ? 0 : now;
    page.style.transform = over.style.transform = `translateY(${-Math.round(at * k * ratio) / ratio}px)`;
    if (!rests) ask(false);
  }
  onMount(() => {
    scene = new Scene(page, () => ask());
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = hear;
    channel.postMessage("all");
    return () => { channel.close(); scene.stop(); slides.stop(); clearTimeout(settling); cancelAnimationFrame(frame); };
  });
</script>

<svelte:window onresize={() => ask()} onkeydown={(event) => { if (event.key === "Escape") void api("/desktop/command", { command: "wall-off" }); }} />
<svelte:head><title>rika! on the other screen</title></svelte:head>
<main aria-label="The page on the other screen">
  <canvas bind:this={page}></canvas>
  <canvas bind:this={over} aria-hidden="true"></canvas>
</main>

<style>
  main { position: fixed; inset: 0; overflow: hidden; cursor: none; }
  canvas { position: absolute; top: 0; left: 0; width: 100%; height: 100%; will-change: transform; }
</style>
