<script lang="ts">
  import { api } from "./api";
  import Popover from "./ui/Popover.svelte";
  import Select from "./ui/Select.svelte";

  /** The mind maps a task is in, and adding it to another one. */
  type MapRef = { id: number; title: string };
  type MapItem = MapRef & { revision: number; graph: { nodes: { id: string; label: string }[] } };
  let { task }: { task: { id: string; title: string } } = $props();
  let open = $state(false);
  let inMaps = $state<MapRef[]>([]);
  let maps = $state<MapRef[] | null>(null);
  let map = $state<MapItem | null>(null);
  let parentId = $state("");
  let busy = $state(false);
  let error = $state("");
  const free = $derived((maps ?? []).filter((item) => !inMaps.some((has) => has.id === item.id)));

  async function attempt(work: () => Promise<void>) {
    error = "";
    try {
      await work();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  const pickMap = (id: number) => attempt(async () => {
    parentId = "";
    map = await api<MapItem>(`/schema/map?id=${id}`);
  });
  $effect(() => {
    const id = `calendar_task:${task.id}`;
    void attempt(async () => {
      const network = await api<{ maps: MapRef[]; nodes: { id: string; maps: number[] }[] }>("/schema/network");
      const held = network.nodes.find((node) => node.id === id)?.maps ?? [];
      maps = network.maps;
      inMaps = network.maps.filter((item) => held.includes(item.id));
    });
  });
  $effect(() => {
    if (open && !map && free.length) void pickMap(free[0].id);
  });
  async function add() {
    const target = map;
    if (!target || busy) return;
    busy = true;
    await attempt(async () => {
      await api("/schema/add-node", {
        map_id: target.id,
        revision: target.revision,
        label: task.title,
        kind: "task",
        ...(parentId ? { parent_id: parentId } : {}),
        source: { kind: "calendar_task", id: task.id },
      });
      inMaps = [...inMaps, { id: target.id, title: target.title }];
      map = null;
      open = false;
    });
    busy = false;
    // Someone else changed the map: a retry needs its new revision.
    if (error) map = await api<MapItem>(`/schema/map?id=${target.id}`).catch(() => null);
  }
</script>

{#if maps?.length}
  <div class="task-map">
    <span class="name">Mind maps</span>
    {#each inMaps as item (item.id)}<span>{item.title}</span>{/each}
    {#if free.length}
      <Popover bind:open label="Add to a mind map" placement="top-start">
        {#snippet trigger(props)}<button type="button" class="text-button" {...props}>Add to a map</button>{/snippet}
        <div class="form">
          <label>Map<Select label="Map" kind="list" value={String(map?.id ?? "")} options={free.map((item) => ({ value: String(item.id), label: item.title }))}
            onchange={(id) => void pickMap(Number(id))} /></label>
          {#if map?.graph.nodes.length}<label>Under<Select label="Under" kind="list" bind:value={parentId}
            options={[{ value: "", label: "Anywhere" }, ...map.graph.nodes.map((node) => ({ value: node.id, label: node.label || node.id }))]} /></label>{/if}
          {#if error}<p class="error" role="alert">{error}</p>{/if}
          <button type="button" class="button" disabled={!map || busy} onclick={add}>Add</button>
        </div>
      </Popover>
    {/if}
  </div>
{/if}

<style>
  .task-map {
    display: grid;
    justify-items: start;
    gap: 4px;
  }
  .name,
  label {
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .form {
    display: grid;
    gap: 12px;
    width: 240px;
    padding: 8px;
  }
  label {
    display: grid;
    gap: 6px;
  }
  label :global(.select-trigger) {
    width: 100%;
  }
  .error {
    margin: 0;
    color: var(--error);
    font-size: var(--fs-label);
  }
</style>
