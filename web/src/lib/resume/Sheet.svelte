<script lang="ts">
  import type { Desk } from "./desk.svelte";
  import { loadFace } from "./face";
  import HeatLayer from "./HeatLayer.svelte";
  import { addressed, printed } from "./parts";
  import type { Doc, Page } from "./types";
  import Writer from "./Writer.svelte";

  /** One page of paper. The next drawing is decoded before it replaces the last, so typing never flashes. */
  let { desk, drawn, svg, at }: { desk: Desk; drawn: { doc: Doc; page: Page }; svg: string; at: number } = $props();
  const share = (n: number) => `${(n * 100).toFixed(3)}%`;
  const page = $derived(drawn.page);
  const here = $derived(drawn.doc.id === desk.id);

  let shown = $state("");
  $effect(() => {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    const image = new Image();
    let used = false;
    let old = false;
    const show = () => {
      if (old) return;
      used = true;
      shown = url;
    };
    image.src = url;
    image.decode().then(show, show);
    return () => {
      old = true;
      // The picture on screen goes when the next one has replaced it.
      if (!used) URL.revokeObjectURL(url);
      else setTimeout(() => URL.revokeObjectURL(url), 5000);
    };
  });

  type Spot = { kind: "head" | "line" | "group" | "top"; id: string; key: string; top: number; bottom: number };
  /** What can be clicked here: every printed part, and the name with its contacts. */
  const spots = $derived.by<Spot[]>(() => {
    if (!here || desk.look) return [];
    const parts = [{ kind: "top" as const, id: "top", key: "name" }, { kind: "top" as const, id: "top", key: "contact" }, ...printed(drawn.doc)];
    return parts.flatMap(({ kind, id, key }) => {
      const place = page.places[key];
      return place?.page === at ? [{ kind, id, key, top: place.top, bottom: place.bottom }] : [];
    });
  });
  /** What something under the pointer beside the page is about. */
  const pointed = $derived(here && desk.pointed ? page.places[desk.pointed] : undefined);
  /** The parts with how many recruiters look at them, while that is drawn. */
  const seen = $derived.by(() => {
    if (!here || !desk.look?.seen) return [];
    const { lines } = desk.look.seen;
    return Object.entries(page.places).flatMap(([key, place]) => (place.page === at && key in lines && place.rows <= 6 ? [{ key, place, share: lines[key] }] : []));
  });
  /** The line being written on the page itself, where it will print. */
  const writing = $derived.by(() => {
    if (!here || desk.look || desk.sel?.kind !== "line" || desk.sel.place !== "page") return null;
    const line = printed(drawn.doc).find((part) => part.id === desk.sel?.id)?.line;
    const place = line?.key ? page.places[line.key] : undefined;
    return line && place?.page === at ? { line, place } : null;
  });
  const pitch = $derived(page.pitch / page.size[1]);

  $effect(() => loadFace(page.font));
</script>

<div class="sheet" style:aspect-ratio={page.ratio} style:--face={`"${page.font}"`} style:--type={page.type / page.size[0]} style:--pitch={page.pitch / page.size[0]}>
  {#if shown}<img src={shown} alt={`Page ${at + 1} of ${drawn.doc.title}`} draggable="false" />{/if}
  {#if desk.look?.seen}<HeatLayer look={desk.look} {page} {at} />{/if}
  {#each seen as { key, place, share: many } (key)}<i class="seen" title={`${Math.round(many * 100)}% of recruiters look here`} style:top={share(place.top)} style:height={share(place.bottom - place.top)}></i>{/each}
  {#if pointed?.page === at}<i class="pointed" style:top={share(pointed.top - 0.003)} style:height={share(pointed.bottom - pointed.top + 0.006)}></i>{/if}
  {#each spots as spot (spot.key)}
    <button type="button" class="spot" class:open={desk.sel?.kind === spot.kind && desk.sel.id === spot.id && !writing} tabindex="-1" aria-hidden="true"
      style:top={share(spot.top - 0.002)} style:height={share(spot.bottom - spot.top + 0.004)} onclick={() => desk.select({ kind: spot.kind, id: spot.id, place: "page" })}></button>
  {/each}
  {#if writing}
    {@const { line, place } = writing}
    <!-- The box centres its letters in a row; the page does not. -->
    <div class="write" style:top={share(place.top - (pitch - (place.bottom - place.top - (place.rows - 1) * pitch)) / 2)} style:left={share(place.left)} style:width={share(page.right - place.left + 0.006)}>
      {#key addressed(line.at)}<Writer bare value={desk.newest(line.at, line.text)} waiting={desk.waiting(line.at)} label="The line, on the page" ontext={(text) => desk.write(line.at, text)} ondone={() => desk.select(null)} />{/key}
    </div>
  {/if}
  {#if at === 0 && here && page.fits && page.room > 1 && !desk.look}
    <div class="free" style:top={share(page.end + 0.008)} style:height={share(Math.max(0.012, page.limit - page.end - 0.008))}><span>room for {page.room} lines</span></div>
  {/if}
</div>

<style>
  /* Paper is white in every theme: it is what will be printed. Its marks are the accent, dark enough for paper. */
  .sheet {
    --paper: #f7f7f8;
    --pen: oklch(from var(--accent) 0.52 c h);
    position: relative;
    outline: 1px solid var(--hairline);
    background: var(--paper);
    container-type: inline-size;
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
    user-select: none;
  }
  .spot {
    position: absolute;
    inset-inline: 4.4%;
    padding: 0;
    border-radius: min(4px, var(--r-panel));
    background: none;
    cursor: text;
  }
  .spot:hover {
    background: color-mix(in srgb, var(--pen) 9%, transparent);
  }
  .spot.open {
    background: color-mix(in srgb, var(--pen) 17%, transparent);
  }
  .seen,
  .pointed {
    position: absolute;
    inset-inline: 4.4%;
  }
  .pointed {
    border-radius: min(4px, var(--r-panel));
    box-shadow: 0 0 0 1.5px var(--pen);
    pointer-events: none;
  }
  .write {
    position: absolute;
    z-index: 2;
    background: var(--paper);
    color: #000;
    caret-color: var(--pen);
    font: calc(var(--type) * 100cqw) / calc(var(--pitch) * 100cqw) var(--face), serif;
    box-shadow: 0 0 0 0.12cqw var(--paper), 0 0 0 calc(0.12cqw + 1px) var(--pen);
  }
  /* What is left of the page, up to where the last line may stand. */
  .free {
    position: absolute;
    inset-inline: 6.2%;
    border-radius: min(4px, var(--r-panel));
    background: color-mix(in srgb, var(--pen) 7%, transparent);
    pointer-events: none;
  }
  .free span {
    position: absolute;
    top: 6px;
    right: 9px;
    color: #4c515b;
    font: 400 12px / 1.4 var(--font-ui);
  }
</style>
