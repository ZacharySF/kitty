<script lang="ts">
  import { perFrame } from "../pace";
  import { BROAD, degrees, settled, type Ruler } from "./ruler";

  /** The ruler: drag it by its middle, turn it by an end or with the wheel. The arrow keys do both. */
  let { ruler = $bindable() }: { ruler: Ruler } = $props();
  const LONG = 720;
  let held: { pointer: number; x: number; y: number; from: Ruler; turns: boolean } | null = null;
  function press(event: PointerEvent) {
    event.preventDefault();
    event.stopPropagation();
    const node = event.currentTarget as HTMLElement, box = node.parentElement!.getBoundingClientRect(), x = event.clientX - box.left, y = event.clientY - box.top;
    try { node.setPointerCapture(event.pointerId); } catch { /* Moves outside of it are missed. */ }
    const way = (x - ruler.x) * Math.cos(ruler.turn) + (y - ruler.y) * Math.sin(ruler.turn);
    held = { pointer: event.pointerId, x, y, from: ruler, turns: Math.abs(way) > LONG * 0.32 };
  }
  const follow = perFrame((x: number, y: number) => {
    if (!held) return;
    const { from } = held, angle = (px: number, py: number) => Math.atan2(py - from.y, px - from.x);
    ruler = held.turns ? { ...from, turn: settled(from.turn + angle(x, y) - angle(held.x, held.y)) } : { ...from, x: from.x + x - held.x, y: from.y + y - held.y };
  });
  function move(event: PointerEvent) {
    if (held?.pointer !== event.pointerId) return;
    const box = (event.currentTarget as HTMLElement).parentElement!.getBoundingClientRect();
    follow(event.clientX - box.left, event.clientY - box.top);
  }
  function key(event: KeyboardEvent) {
    const step = event.shiftKey ? 10 : 1, by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (!by) return;
    event.preventDefault();
    event.stopPropagation();
    ruler = event.altKey ? { ...ruler, turn: ruler.turn + ((by[0] + by[1]) * Math.PI) / 180 } : { ...ruler, x: ruler.x + by[0], y: ruler.y + by[1] };
  }
</script>

<div class="ruler" role="slider" tabindex="0" aria-label="Ruler" aria-valuemin="0" aria-valuemax="180" aria-valuenow={degrees(ruler.turn)} aria-valuetext={`${degrees(ruler.turn)} degrees`}
  style:width={`${LONG}px`} style:height={`${BROAD}px`} style:transform={`translate(${ruler.x - LONG / 2}px, ${ruler.y - BROAD / 2}px) rotate(${ruler.turn}rad)`}
  onpointerdown={press} onpointermove={move} onpointerup={() => { follow.flush(); held = null; }} onpointercancel={() => (held = null)} onkeydown={key}
  onwheel={(event) => { event.preventDefault(); event.stopPropagation(); ruler = { ...ruler, turn: ruler.turn + (Math.sign(event.deltaY || event.deltaX) * Math.PI) / 180 }; }}>
  <span style:transform={`rotate(${-ruler.turn}rad)`}>{degrees(ruler.turn)}°</span>
</div>

<style>
  .ruler {
    position: absolute; top: 0; left: 0; z-index: 2;
    display: grid; place-items: center;
    border: 1px solid var(--hairline);
    border-width: 1px 0;
    background:
      repeating-linear-gradient(90deg, var(--subtle) 0 1px, transparent 1px 10px) top / 100% 6px no-repeat,
      repeating-linear-gradient(90deg, var(--subtle) 0 1px, transparent 1px 10px) bottom / 100% 6px no-repeat,
      color-mix(in srgb, var(--solid-panel) 78%, transparent);
    touch-action: none; user-select: none; cursor: move;
  }
  span { color: var(--muted); font: 500 var(--fs-label) / 1 var(--font-ui); font-variant-numeric: tabular-nums; }
</style>
