<script lang="ts">
  import { onMount, tick } from "svelte";
  import { api, type BrainData, type BrainNode } from "../api";
  import { THEME_EVENT } from "../themes";
  import type { BrainBackdrop, BrainScene } from "./brainScene";
  import { brainGroups, brainLines, brainScaffold, brainShell, brainStyle, BRAIN_HUB, BRAIN_PALETTE, BRAIN_REACH, expandPalette, isolateModel, layoutBrain, mixColours, type BrainPalette, type Rgb } from "./brainLayout";
  import { BRAIN_GROUPINGS, DEFAULT_BRAIN_VIEW, brainColours, brainPreference, brainView, loadBrainPanel, saveBrainPanel, type BrainView } from "./brainSettings";
  import { buildStore, onBuildChange, reloadBuild, setPreferences } from "../build.svelte";
  import type { BuildResponse } from "../buildCore";
  import BrainControls from "./BrainControls.svelte";
  import EmptyState from "../EmptyState.svelte";
  import Icon from "../Icon.svelte";
  import Loader from "../Loader.svelte";
  import PageActions from "../PageActions.svelte";
  import { useWorkspaceContext } from "../workspaceContext.svelte";

  /**
   * Every record and every edit in the workspace as one point of light, in a brain. Its View panel is opened from the
   * page's header; a group opened on its own is the header's path.
   */
  let { active = true, revision = 0 }: { active?: boolean; revision?: number } = $props();
  const pane = useWorkspaceContext();
  const panelId = $props.id();

  const LEGEND_LIMIT = 12;
  const reducedMotion = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // The view and picked colours are build preferences (ui.brain); the panel's open state is this device's.
  let view = $state<BrainView>(brainView(buildStore.build.ui.brain, loadBrainPanel()));
  let picks = $state(brainColours(buildStore.build.ui.brain.colors));
  /** A colour well changes many times a second: the build is written once it settles. */
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = undefined;
      void save();
    }, 400);
  }
  async function save() {
    const kept = picks;
    const before = brainColours(buildStore.build.ui.brain.colors);
    const saved = await setPreferences({ ui: { brain: { ...brainPreference(view), colors: kept } } });
    if (!saved || !BRAIN_GROUPINGS.some(({ id }) => Object.keys(before[id]).some((key) => !kept[id][key]))) return;
    // Preferences only ever merge: a colour given back to the theme is taken out of the build file itself.
    try {
      const { text, revision: base } = await api<BuildResponse>("/build");
      const file = JSON.parse(text);
      file.ui.brain.colors = kept;
      await api("/build/save", { text: `${JSON.stringify(file, null, 2)}\n`, base });
      await reloadBuild();
    } catch (cause) {
      buildStore.error = `Could not reset the colours: ${(cause as Error).message}`;
    }
  }
  // Another window, the build editor or an install changed the build: follow it unless an edit here is pending.
  $effect(() => onBuildChange((next) => {
    if (saveTimer !== undefined) return;
    view = brainView(next.ui.brain, view.panel);
    picks = brainColours(next.ui.brain.colors);
  }));
  let data = $state.raw<BrainData | null>(null);
  let status = $state<"loading" | "ready" | "error">("loading");
  let problem = $state("");
  let renderProblem = $state("");
  /** The kind lit up inside the open group. */
  let focusKey = $state<string | null>(null);
  /** The group shown on its own (pressed in the brain or the legend), by key. */
  let isolatedKey = $state<string | null>(null);
  let hoverGroup = $state<number | null>(null);
  let themeTick = $state(0);
  let hover = $state.raw<{ node: BrainNode; x: number; y: number } | null>(null);
  let birth = $state<"pending" | "running" | "done">("pending");
  let showAll = $state(false);
  let root = $state<HTMLDivElement>();
  let host = $state<HTMLDivElement>();
  let scene = $state.raw<BrainScene | null>(null);
  const labelElements: HTMLElement[] = [];

  const layout = $derived(view.layout);
  const groupBy = $derived(view.groupBy);
  const themeColours = $derived.by(() => {
    void themeTick;
    return readTheme();
  });
  /** Groups and kinds without colour: what the layout depends on, so recolouring never moves a point. */
  const structure = $derived(data ? brainGroups(data, groupBy) : null);
  /** The same groups coloured by the theme and the user's picks. */
  const allGroups = $derived(data ? brainGroups(data, groupBy, { ...themeColours, overrides: picks[groupBy] }) : null);
  const isolated = $derived(allGroups && isolatedKey !== null ? allGroups.groups.findIndex((group) => group.key === isolatedKey) : -1);
  /** What is on stage: every group, or the isolated group's kinds as groups of their own. */
  const model = $derived(allGroups && isolated >= 0 ? isolateModel(allGroups, isolated, data!) : allGroups);
  const placement = $derived(data && structure ? layoutBrain(data, structure, layout, isolated >= 0 ? isolated : null) : null);
  const style = $derived(data && allGroups ? brainStyle(data, allGroups) : null);
  const colours = $derived(style?.colors ?? null);
  /** The brain's rim and its group-less filaments: its groups' colours blended (by records) and lifted toward white; dark ink on a light backdrop. */
  const rimColour = $derived.by((): Rgb => {
    if (backdropTone.cover > 0.5) return backdropTone.ink;
    const groups = model?.groups ?? [];
    const weight = groups.reduce((sum, group) => sum + group.records + group.edits * 0.2, 0) || 1;
    const mean = [0, 1, 2].map((c) => groups.reduce((sum, group) => sum + group.rgb[c] * (group.records + group.edits * 0.2), 0) / weight);
    return mean.map((value) => value + (1 - value) * 0.4) as Rgb;
  });
  /** Each network segment in its group's colour, blending toward the group at its far end. */
  const networkColours = $derived.by(() => {
    const network = placement?.network;
    if (!network || !model) return null;
    const tone = (group: number) => model.groups[group]?.rgb ?? rimColour;
    const out = new Float32Array(network.count * 3);
    for (let k = 0; k < network.count; k += 1) {
      const from = tone(network.groups[k]), to = tone(network.others[k]), t = network.mixes[k];
      out[k * 3] = from[0] + (to[0] - from[0]) * t;
      out[k * 3 + 1] = from[1] + (to[1] - from[1]) * t;
      out[k * 3 + 2] = from[2] + (to[2] - from[2]) * t;
    }
    return out;
  });
  /** Swatches offered by the colour editor: the theme's colours stretched to a dozen. */
  const swatches = $derived(themeColours.seeds ? expandPalette(themeColours.seeds, 12) : BRAIN_PALETTE);
  const indexOf = $derived(new Map((data?.nodes ?? []).map((node, index) => [node.id, index])));
  const focusIndex = $derived(model && focusKey !== null ? model.groups.findIndex((group) => group.key === focusKey) : -1);
  const legend = $derived(model ? (showAll ? model.groups : model.groups.slice(0, LEGEND_LIMIT)) : []);
  const grouping = $derived(BRAIN_GROUPINGS.find((item) => item.id === groupBy)?.label ?? "Section");
  const isolatedGroup = $derived(allGroups && isolated >= 0 ? allGroups.groups[isolated] : null);
  const hoverKey = $derived(model && hoverGroup !== null ? model.groups[hoverGroup]?.key ?? null : null);

  function change(next: BrainView) {
    const settings = JSON.stringify(brainPreference(next)) !== JSON.stringify(brainPreference(view));
    if (next.panel !== view.panel) saveBrainPanel(next.panel);
    view = next;
    if (settings) saveSoon();
  }
  function reset() {
    isolate(null);
    change({ ...DEFAULT_BRAIN_VIEW, panel: view.panel });
    picks = brainColours(undefined);
    saveSoon();
    scene?.resetView();
  }
  /** Pressing a group, in the brain or the legend, opens it on its own; inside it, pressing a kind lights that up.
   *  Pressing nothing goes back a step. */
  function press(key: string | null) {
    if (key === null) focusKey === null ? isolate(null) : (focusKey = null);
    else if (isolatedKey === null) isolate(key);
    else focusKey = focusKey === key ? null : key;
  }
  function recolour(key: string, hex: string | null) {
    const mode = { ...picks[groupBy] };
    if (hex) mode[key] = hex.toLowerCase();
    else delete mode[key];
    picks = { ...picks, [groupBy]: mode };
    saveSoon();
  }
  const THEME_SEEDS = ["--c1", "--c2", "--c3", "--c4", "--c5", "--c6", "--br-structure", "--br-signal", "--br-go", "--br-reference", "--br-caution", "--br-alternate", "--br-danger"];
  /** The active theme's colours, and warm-leaning tones from its roles for what edits did. */
  function readTheme(): BrainPalette {
    if (typeof document === "undefined") return {};
    const css = getComputedStyle(document.documentElement);
    const value = (name: string) => css.getPropertyValue(name).trim().toLowerCase();
    const seeds = THEME_SEEDS.map(value).filter((hex) => /^#[0-9a-f]{6}$/.test(hex));
    if (seeds.length < 3) return {};
    const [danger, caution, signal, go, alternate] = ["--br-danger", "--br-caution", "--br-signal", "--br-go", "--br-alternate"].map(value);
    const hex = (text: string) => /^#[0-9a-f]{6}$/.test(text);
    if (![danger, caution, signal, go, alternate].every(hex)) return { seeds };
    return {
      seeds,
      actions: {
        remove: danger,
        move: mixColours(danger, caution, 0.5),
        save: mixColours(signal, caution, 0.45),
        create: caution,
        progress: mixColours(go, caution, 0.45),
        review: mixColours(alternate, danger, 0.4),
      },
    };
  }
  function isolate(key: string | null) {
    isolatedKey = key;
    focusKey = null;
    hoverGroup = null;
    showAll = false;
  }
  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape" && active && isolatedKey !== null && !event.defaultPrevented) {
      event.preventDefault();
      isolate(null);
    }
  }

  let request = 0;
  async function load() {
    const current = ++request;
    try {
      const result = await api<BrainData>("/brain?limit=20000");
      if (current !== request) return;
      data = result;
      status = "ready";
    } catch (cause) {
      if (current !== request) return;
      status = "error";
      problem = (cause as Error).message;
    }
  }

  /** Viewport position of node `id` as drawn now (test seam for hover). */
  export function screenPoint(id: string) {
    const index = indexOf.get(id);
    return index === undefined ? null : scene?.screenPoint(index) ?? null;
  }
  /** Colour of node `id` as drawn (test seam). */
  export function pointColour(id: string) {
    const index = indexOf.get(id);
    return index === undefined || !colours ? null : Array.from(colours.subarray(index * 3, index * 3 + 3));
  }
  /** Layout position of node `id`, in layout units. */
  export function worldPoint(id: string) {
    const index = indexOf.get(id);
    return index === undefined || !placement ? null : Array.from(placement.positions.subarray(index * 3, index * 3 + 3));
  }
  /** Relative luminance of what shows through the canvas: the stage's ancestors' backgrounds composited. */
  function parseColour(text: string): [number, number, number, number] | null {
    const srgb = /color\(srgb\s+([^)]+)\)/.exec(text);
    const rgb = /rgba?\(([^)]+)\)/.exec(text);
    const parts = (srgb ?? rgb)?.[1].split(/[\s,/]+/).filter(Boolean).map(Number.parseFloat);
    if (!parts || parts.length < 3 || parts.some(Number.isNaN)) return null;
    const scale = srgb ? 1 : 255;
    return [parts[0] / scale, parts[1] / scale, parts[2] / scale, parts[3] ?? 1];
  }
  function backdrop(): BrainBackdrop {
    if (view.background === "black" || !root) return { cover: 0, ink: [0.62, 0.62, 0.62] };
    const seen = [0, 0, 0];
    let remaining = 1;
    for (let element = root.parentElement; element && remaining > 0.02; element = element.parentElement) {
      const colour = parseColour(getComputedStyle(element).backgroundColor);
      if (!colour || !colour[3]) continue;
      for (let c = 0; c < 3; c += 1) seen[c] += remaining * colour[3] * colour[c];
      remaining *= 1 - colour[3];
    }
    // Whatever is left is the desktop behind a transparent window: assume a mid grey.
    for (let c = 0; c < 3; c += 1) seen[c] += remaining * 0.5;
    const linear = seen.map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
    const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
    const cover = Math.min(1, Math.max(0, (luminance - 0.12) / 0.23));
    const ink = parseColour(getComputedStyle(root).color) ?? [0.9, 0.9, 0.9, 1];
    // On a light backdrop the scaffold needs dark ink, even under a dark theme's pale text colour.
    const tone = cover > 0.5 ? Math.min(1, 0.32 / Math.max(0.01, Math.max(ink[0], ink[1], ink[2]))) : 0.68;
    return { cover: cover * cover * (3 - 2 * cover), ink: [ink[0] * tone, ink[1] * tone, ink[2] * tone] };
  }
  const backdropTone = $derived.by(() => {
    void themeTick;
    void root;
    return backdrop();
  });

  /** Label sizes, measured once per label set (transforms never change them). */
  let labelSizes = new WeakMap<HTMLElement, [number, number]>();
  /**
   * Floats each label at its group's anchor without overlapping another: the hovered group first, then
   * the largest; a label that collides is nudged up or down a line, and hidden if that still collides.
   */
  function placeLabels() {
    if (!scene || !root || view.labels === "off" || !model) return;
    const box = root.getBoundingClientRect();
    // The View panel and the legend are taken from the start: labels never hide under them.
    const taken: [number, number, number, number][] = [...root.querySelectorAll(".brain-view, .legend > li")].map((element) => {
      const rect = element.getBoundingClientRect();
      return [rect.left - box.left, rect.top - box.top, rect.right - box.left, rect.bottom - box.top];
    });
    const clear = (l: number, t: number, r: number, b: number) =>
      l >= 0 && t >= 0 && r <= box.width && b <= box.height && taken.every(([L, T, R, B]) => r + 4 <= L || l >= R + 4 || b + 2 <= T || t >= B + 2);
    const order = model.groups.map((_, group) => group);
    if (hoverGroup !== null) order.sort((a, b) => Number(b === hoverGroup) - Number(a === hoverGroup));
    for (const group of order) {
      const element = labelElements[group];
      if (!element) continue;
      const point = view.labels === "hover" && hoverGroup !== group ? null : scene.anchorPoint(group);
      let spot: [number, number] | null = null;
      if (point) {
        let size = labelSizes.get(element);
        if (!size) labelSizes.set(element, (size = [element.offsetWidth, element.offsetHeight]));
        const [width, height] = size;
        const left = point.x - box.left - width / 2;
        for (const shift of [0, -1, 1, -2, 2]) {
          const top = point.y - box.top - height / 2 + shift * (height + 2);
          if (clear(left, top, left + width, top + height)) {
            spot = [left, top];
            taken.push([left, top, left + width, top + height]);
            break;
          }
        }
      }
      element.style.visibility = spot ? "visible" : "hidden";
      if (spot) element.style.transform = `translate(${spot[0]}px, ${spot[1]}px)`;
    }
  }

  /** The open View panel covers the stage's right edge (or, on a phone, its foot): the scene frames the brain left of it. */
  function measureInset() {
    if (!scene || !root) return;
    const width = view.panel ? root.querySelector<HTMLElement>(".brain-view")?.offsetWidth ?? 0 : 0;
    scene.setInset(width < root.offsetWidth ? width : 0);
  }

  onMount(() => {
    let disposed = false;
    let created: BrainScene | null = null;
    void load();
    const stageSize = new ResizeObserver(() => measureInset());
    if (root) stageSize.observe(root);
    void import("./brainScene").then(({ createBrainScene }) => {
      if (disposed || !host) return;
      try {
        created = createBrainScene(host, {
          reducedMotion,
          onHover(index, group, x, y) {
            const node = index === null ? null : data?.nodes[index];
            const box = root?.getBoundingClientRect();
            hover = node && box && view.labels !== "off" ? { node, x: x - box.left, y: y - box.top } : null;
            hoverGroup = group;
          },
          onPick: (_, group) => press(group === null ? null : model?.groups[group]?.key ?? null),
          onFrame: placeLabels,
          onBirth(done) { birth = done ? "done" : "running"; },
        });
        scene = created;
      } catch (cause) {
        renderProblem = (cause as Error).message;
      }
    });
    const onTheme = () => (themeTick += 1);
    window.addEventListener(THEME_EVENT, onTheme);
    return () => {
      disposed = true;
      stageSize.disconnect();
      window.removeEventListener(THEME_EVENT, onTheme);
      created?.destroy();
      scene = null;
    };
  });

  let seenRevision: number | undefined;
  $effect(() => {
    const current = revision;
    if (seenRevision !== undefined && seenRevision !== current) void load();
    seenRevision = current;
  });

  // Same data in a new layout or grouping eases into place; fresh data replaces it.
  let shownData: BrainData | null = null;
  $effect(() => {
    if (!scene || !data || !placement || !colours || !style) return;
    scene.setCloud(
      {
        positions: placement.positions,
        colors: colours!,
        sizes: style.sizes,
        seeds: style.seeds,
        births: placement.births,
        groups: placement.groups,
      },
      placement,
      shownData === data,
    );
    shownData = data;
  });
  $effect(() => {
    if (!scene || !placement || !colours) return;
    if (view.lines) {
      const lines = brainLines(placement, colours!);
      scene.setLines(lines.positions, lines.colors);
    } else scene.setLines(null, null);
  });
  $effect(() => {
    if (!scene || !model) return;
    scene.setScaffold(view.scaffold ? brainScaffold(layout, model) : null);
  });
  $effect(() => {
    if (!scene) return;
    scene.setNetwork(placement?.network && networkColours ? { network: placement.network, colors: networkColours, hub: BRAIN_HUB, reach: BRAIN_REACH } : null);
  });
  $effect(() => {
    if (!scene) return;
    scene.setShell(layout === "anatomy" && view.scaffold ? { ...brainShell(), color: rimColour } : null);
  });
  $effect(() => { scene?.setFocus(focusIndex >= 0 ? focusIndex : null); });
  $effect(() => { scene?.setHover(hoverGroup); });
  $effect(() => { scene?.setBackdrop(backdropTone); });
  $effect(() => {
    if (isolatedKey !== null && allGroups && isolated < 0) isolatedKey = null;
  });
  $effect(() => {
    if (!isolatedGroup) return;
    pane.setTrail("brain", [{ label: isolatedGroup.label }], () => isolate(null));
    return () => pane.clearTrail("brain");
  });
  $effect(() => { scene?.setMotion(view.turning && !reducedMotion, view.speed); });
  $effect(() => { scene?.setPointSize(view.pointSize); });
  $effect(() => {
    void view.panel;
    if (scene) void tick().then(measureInset);
  });
  $effect(() => { scene?.setActive(active); });
  $effect(() => {
    if (focusKey !== null && model && !model.groups.some((group) => group.key === focusKey)) focusKey = null;
  });
  $effect(() => {
    if (view.labels === "off") hover = null;
    void hoverGroup;
    if (view.labels !== "off" && model) {
      labelSizes = new WeakMap();
      placeLabels();
    }
  });

  const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  function dateText(at: string | null) {
    const date = at ? new Date(at) : null;
    return date && !Number.isNaN(date.getTime())
      ? date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
      : "undated";
  }
</script>

<svelte:window {onkeydown} />

{#snippet kindName(group: { label: string; shades: { edit: boolean }[] })}{sentence(group.label)}{#if isolatedGroup && group.shades[0]?.edit}<em>{" edits"}</em>{/if}{/snippet}

<PageActions>
  <button type="button" class="icon-button" aria-label="View" title="View" aria-expanded={view.panel} aria-controls={panelId} onclick={() => change({ ...view, panel: !view.panel })}><Icon name="customise" size={16} /></button>
</PageActions>

<div
  class="brain"
  bind:this={root}
  data-brain-stage
  data-birth={birth}
  data-layout={view.layout}
  data-background={view.background}
  data-isolated={isolatedKey ?? undefined}
  data-hover-group={hoverKey ?? undefined}
>
  <p class="sr-only">Every record and edit as a point of light, grouped by {grouping.toLowerCase()}. Drag to turn, scroll to zoom. The legend opens a group; Escape goes back.</p>
  <div class="canvas" bind:this={host}></div>

  {#if renderProblem || status !== "ready" || !data?.nodes.length}
    <div class="state">
      {#if renderProblem}<EmptyState title="The Brain cannot be drawn here"><p role="alert">{renderProblem}</p></EmptyState>
      {:else if status === "error"}
        <EmptyState title="The Brain could not load">
          <p role="alert">{problem}</p>
          {#snippet actions()}<button type="button" class="button primary" onclick={() => { status = "loading"; void load(); }}>Try again</button>{/snippet}
        </EmptyState>
      {:else if status === "loading"}<Loader kind="view" label="Drawing the Brain…" />
      {:else}<EmptyState title="Nothing here yet" />{/if}
    </div>
  {/if}

  {#if model && view.labels !== "off"}
    <div class="labels" aria-hidden="true">
      {#each model.groups as group, index (group.key)}
        <span
          bind:this={labelElements[index]}
          class:dim={focusIndex >= 0 && focusIndex !== index}
          class:hot={hoverGroup === index}
          class:quiet={view.labels === "hover" && hoverGroup !== index}
        >{@render kindName(group)}</span>
      {/each}
    </div>
  {/if}

  {#if hover}
    <div class="tip" role="tooltip" style:transform={`translate(${hover.x + 14}px, ${hover.y + 14}px)`}>
      <strong>{hover.node.label}</strong>
      <span>{sentence(hover.node.type)}, {dateText(hover.node.at)}</span>
    </div>
  {/if}

  {#if model?.groups.length}
    <ul class="legend" class:beside={view.panel} aria-label="Legend">
      {#each legend as group, index (group.key)}
        <li>
          <button
            type="button"
            data-key={group.key}
            aria-pressed={isolatedKey === null ? undefined : focusKey === group.key}
            class:dim={focusKey !== null && focusKey !== group.key}
            class:hot={hoverGroup === index}
            onpointerenter={() => (hoverGroup = index)}
            onpointerleave={() => (hoverGroup = null)}
            onclick={() => press(group.key)}
          ><i style:background={group.hex}></i><span class="name">{@render kindName(group)}</span><span class="count">{(group.records + group.edits).toLocaleString()}</span></button>
        </li>
      {/each}
      {#if model.groups.length > LEGEND_LIMIT}
        <li><button type="button" onclick={() => (showAll = !showAll)}>{showAll ? "Fewer" : `${model.groups.length - LEGEND_LIMIT} more`}</button></li>
      {/if}
    </ul>
  {/if}

  {#if view.panel}
    <BrainControls
      id={panelId}
      {view}
      {reducedMotion}
      colours={allGroups?.groups ?? []}
      {swatches}
      picked={picks[groupBy]}
      onrecolour={recolour}
      onchange={change}
      onreset={reset}
      onclose={() => change({ ...view, panel: false })}
    />
  {/if}
</div>

<style>
  .brain {
    position: absolute;
    inset: 0;
    overflow: hidden;
    color: var(--ink);
    font-size: var(--fs-label);
  }
  /* Black: a night sky under any theme, so what is drawn on it takes light inks. */
  .brain[data-background="black"] {
    --ink: #f2f2f2;
    --muted: #a8a8a8;
    --subtle: #8c8c8c;
    --hairline: #2c2c2c;
    --wash: rgba(255, 255, 255, 0.08);
    --solid-void: #000;
    --solid-panel: #0c0c0c;
    --solid-inset: #000;
    background: #000;
  }
  .canvas {
    position: absolute;
    inset: 0;
  }
  .state {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
  }
  .labels span {
    position: absolute;
    top: 0;
    left: 0;
    color: var(--ink);
    font-weight: 500;
    white-space: nowrap;
    /* Points pass behind a label: a little ground keeps it readable. */
    text-shadow: 0 0 4px var(--solid-panel), 0 0 2px var(--solid-panel);
    pointer-events: none;
    will-change: transform;
    transition: opacity var(--motion-ms, 140ms);
  }
  .labels span.dim {
    opacity: 0.3;
  }
  .labels span.quiet {
    visibility: hidden !important;
  }
  .labels span.hot {
    z-index: 1;
    opacity: 1;
  }
  em {
    opacity: 0.7;
    font-style: normal;
  }
  .tip {
    position: absolute;
    top: 0;
    left: 0;
    z-index: 4;
    display: grid;
    gap: 2px;
    max-width: 300px;
    padding: 7px 10px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-field);
    background: color-mix(in srgb, var(--solid-panel) 94%, transparent);
    pointer-events: none;
  }
  .tip strong {
    overflow: hidden;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tip span {
    color: var(--muted);
  }
  /* One quiet row at the foot; between its buttons the brain can still be turned. */
  .legend {
    position: absolute;
    right: calc(var(--page-x) - 8px);
    bottom: 12px;
    left: calc(var(--page-x) - 8px);
    z-index: 3;
    display: flex;
    flex-wrap: wrap;
    gap: 0 8px;
    margin: 0;
    padding: 0;
    list-style: none;
    pointer-events: none;
  }
  .legend.beside {
    right: 320px;
  }
  .legend button {
    display: flex;
    align-items: center;
    gap: 7px;
    min-height: 30px;
    padding: 0 8px;
    border-radius: var(--r-item);
    background: none;
    color: var(--muted);
    pointer-events: auto;
    white-space: nowrap;
  }
  .legend button:is(:hover, .hot, [aria-pressed="true"]) {
    color: var(--ink);
  }
  .legend button:is(:hover, [aria-pressed="true"]) {
    background: var(--wash);
  }
  .legend button.dim {
    opacity: 0.45;
  }
  .legend i {
    width: 6px;
    height: 6px;
    border-radius: min(2px, var(--r-panel));
  }
  .legend .count {
    color: var(--subtle);
    font-variant-numeric: tabular-nums;
  }
  @media (max-width: 760px) {
    .brain:has(:global(.brain-view)) .canvas {
      bottom: 58%;
    }
    /* One line that slides, not a block over the brain. */
    .legend {
      right: 0;
      left: 0;
      flex-wrap: nowrap;
      padding: 0 6px;
      overflow-x: auto;
      pointer-events: auto;
      scrollbar-width: none;
    }
    .legend.beside {
      display: none;
    }
    .legend li {
      flex: none;
    }
  }
</style>
