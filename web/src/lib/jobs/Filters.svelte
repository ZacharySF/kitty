<script lang="ts">
  import { api } from "../api";
  import Icon from "../Icon.svelte";
  import Popover from "../ui/Popover.svelte";
  import Select from "../ui/Select.svelte";
  import { jobAlerts } from "./alerts.svelte";
  import { ANY, called, chips, DUE, EXTRAS, FRESH, POSTED, query, RULES, YEARS, type Filters, type JobAlert, type ListFilter } from "./filters";

  /** Everything the list can be narrowed by, each choice with how many jobs it would show. */
  let { filters, order = $bindable(), fresh, base, search, tracks, onfilter, onorder, onalert }: {
    filters: Filters;
    order: string;
    /** The list of new jobs, which goes back two weeks by itself. */
    fresh: boolean;
    /** What else the list is asked for: the view and the search. */
    base: Record<string, string>;
    search: string;
    tracks: { name: string; label: string }[];
    onfilter: (filters: Filters) => void;
    onorder: () => void;
    /** An alert was pressed: show what it is about. */
    onalert: (alert: JobAlert) => void;
  } = $props();

  const PARTS: [label: string, keys: (keyof Filters)[]][] = [
    ["Type", ["track"]], ["Posted", ["age"]], ["Season", ["season"]], ["Pay", ["pay", "paid"]], ["Place", ["place", "in"]], ["Your year", ["year", "named"]], ["Deadline", ["due"]], ["Leave out", ["rule", "gpa"]],
    ["Skills", ["skill"]], ["Major", ["major"]], ["Field", ["field"]], ["Extras", ["extra"]], ["Company", ["at"]],
  ];
  const ORDERS = [["best", "Best fit"], ["newest", "Newest"], ["deadline", "Closing soonest"], ["pay", "Highest pay"], ["company", "Company"]].map(([value, label]) => ({ value, label }));
  /** How many choices show before somebody asks for the rest, and from how many on they can be searched. */
  const FEW = 8;
  const MANY = 14;

  let open = $state(false);
  let part = $state("");
  let find = $state("");
  let rest = $state(false);
  let counts = $state<Record<string, [string, number][]> & { total?: number }>({});
  const on = $derived(chips(filters, tracks).length > 0);
  const alert = $derived(jobAlerts.of(search, filters));

  $effect(() => {
    if (!open) return;
    let going = true;
    const asked = new URLSearchParams({ ...base, ...query(filters, fresh) });
    void api<typeof counts>(`/jobs/facets?${asked}`).then((found) => { if (going) counts = found; }, () => {}); // the choices work without their numbers
    return () => (going = false);
  });
  function turn(label: string) {
    part = part === label ? "" : label;
    find = "";
    rest = false;
  }
  const chosen = (keys: (keyof Filters)[]) => chips({ ...ANY, ...Object.fromEntries(keys.map((key) => [key, filters[key]])) }, tracks).map((one) => one.text).join(", ");
  const set = (change: Partial<Filters>) => onfilter({ ...filters, ...change });
  function tick(list: ListFilter, value: string, ticked: boolean) {
    set({ [list]: ticked ? [...filters[list], value] : filters[list].filter((one) => one !== value) });
  }

  type Choice = { value: string; label: string; count?: number };
  const amount = (list: ListFilter, value: string) => counts[list]?.find(([name]) => name === value)?.[1] ?? 0;
  /** The choices of a list: in their own order when that means something, else the most common first. */
  function choices(list: ListFilter): Choice[] {
    const own: [string, string][] | undefined = { year: YEARS.map((year): [string, string] => [year, year]), extra: EXTRAS, place: ["remote", "hybrid", "onsite"].map((place): [string, string] => [place, called("place", place)]) }[list as string];
    if (own) return own.map(([value, label]) => ({ value, label, count: amount(list, value) }));
    if (list === "rule") return RULES.map(([value, label]) => ({ value, label }));
    const found = (counts[list] ?? []).map(([value, count]) => ({ value, label: called(list, value), count }));
    return [...filters[list].filter((value) => !found.some((one) => one.value === value)).map((value) => ({ value, label: called(list, value), count: 0 })), ...found];
  }
  function some(all: Choice[], list: ListFilter): Choice[] {
    const wanted = find.trim().toLowerCase();
    if (wanted) return all.filter((one) => one.label.toLowerCase().includes(wanted)).slice(0, 200);
    return rest || all.length <= FEW + 2 ? all : all.filter((one, at) => at < FEW || filters[list].includes(one.value));
  }
</script>

{#snippet list(name: ListFilter)}
  {@const all = choices(name)}
  {@const shown = some(all, name)}
  {#if all.length > MANY}<input type="search" aria-label="Find" placeholder="Find" bind:value={find} />{/if}
  {#each shown as { value, label, count } (value)}
    {@const ticked = filters[name].includes(value)}
    <label class:none={count === 0 && !ticked}><input type="checkbox" checked={ticked} onchange={(event) => tick(name, value, event.currentTarget.checked)} /><span>{label}</span>{#if count !== undefined}<small>{count.toLocaleString("en-US")}</small>{/if}</label>
  {:else}<p>{all.length ? "No matches" : "No posting here says it"}</p>{/each}
  {#if shown.length < all.length && !find.trim()}<button type="button" class="text-button" onclick={() => (rest = true)}>Show all {all.length.toLocaleString("en-US")}</button>{/if}
{/snippet}
{#snippet one(name: string, options: [string | number, string][], now: string | number, pick: (value: string | number) => void)}
  {#each options as [value, label] (value)}<label><input type="radio" {name} checked={value === now} onchange={() => pick(value)} /><span>{label}</span></label>{/each}
{/snippet}
{#snippet flip(label: string, now: boolean, pick: (on: boolean) => void)}
  <label><input type="checkbox" checked={now} onchange={(event) => pick(event.currentTarget.checked)} /><span>{label}</span></label>
{/snippet}

<Popover bind:open label="Filters" placement="bottom-end" focus="panel">
  {#snippet trigger(props)}<button type="button" class="icon-button" class:on aria-label="Filters" title="Filters" {...props}><Icon name="customise" size={16} /></button>{/snippet}
  <div class="filters">
    <header>
      <strong aria-live="polite">{counts.total === undefined ? "Filters" : `${counts.total.toLocaleString("en-US")} ${counts.total === 1 ? "job" : "jobs"}`}</strong>
      {#if on}<button type="button" class="text-button" onclick={() => onfilter({ ...ANY })}>Clear</button>{/if}
    </header>
    {#if on || search.trim()}
      <label class="tell"><input type="checkbox" checked={!!alert} onchange={(event) => (event.currentTarget.checked ? jobAlerts.add(search, filters, tracks) : alert && jobAlerts.remove(alert))} /><span>Tell me about new ones</span></label>
    {/if}
    <div class="sort"><span>Sort by</span><Select label="Sort by" kind="list" bind:value={order} onchange={onorder} options={ORDERS} /></div>
    {#each PARTS as [label, keys] (label)}
      {@const now = chosen(keys)}
      <button type="button" class="part choice" aria-expanded={part === label} onclick={() => turn(label)}><span>{label}</span><i class:set={now}>{now || (label === "Posted" && fresh ? "2 weeks" : "Any")}</i><Icon name="chevron-down" size={15} /></button>
      {#if part === label}
        <div role="group" aria-label={label}>
          {#if label === "Type"}{@render one("type", [["", "Any"], ...tracks.map((track): [string, string] => [track.name, track.label])], filters.track, (value) => set({ track: String(value) }))}
          {:else if label === "Posted"}{@render one("posted", POSTED, filters.age ?? (fresh ? FRESH : 0), (value) => set({ age: value === (fresh ? FRESH : 0) ? null : Number(value) }))}
          {:else if label === "Deadline"}{@render one("deadline", DUE, filters.due, (value) => set({ due: String(value) }))}
          {:else if label === "Pay"}
            <label class="amount">At least $<input type="number" min="0" max="500" inputmode="decimal" placeholder="0" value={filters.pay || null} onchange={(event) => set({ pay: Math.max(0, Math.min(500, Number(event.currentTarget.value) || 0)) })} />an hour</label>
            {@render flip("Hide jobs that don't say", filters.paid, (paid) => set({ paid }))}
          {:else}
            {#each keys as key (key)}
              {#if key === "named"}{@render flip("Hide jobs that name no year", filters.named, (named) => set({ named }))}
              {:else if key === "gpa"}<label class="amount">My GPA<input type="number" min="0" max="4" step="0.1" inputmode="decimal" placeholder="Any" value={filters.gpa || null} onchange={(event) => set({ gpa: Math.max(0, Math.min(4, Number(event.currentTarget.value) || 0)) })} /></label>
              {:else}
                {#if key === "in"}<h4>State</h4>{/if}
                {@render list(key as ListFilter)}
              {/if}
            {/each}
          {/if}
        </div>
      {/if}
    {/each}
    {#if jobAlerts.list.length}
      <button type="button" class="part choice" aria-expanded={part === "Alerts"} onclick={() => turn("Alerts")}><span>Alerts</span><i>{jobAlerts.list.length}</i><Icon name="chevron-down" size={15} /></button>
      {#if part === "Alerts"}
        <div role="group" aria-label="Alerts">
          {#each jobAlerts.list as one (one.name)}
            <div class="alert"><button type="button" class="choice" onclick={() => { open = false; onalert(one); }}>{one.name}</button><button type="button" class="icon-button" aria-label="Remove {one.name}" title="Remove" onclick={() => jobAlerts.remove(one)}><Icon name="close" size={14} /></button></div>
          {/each}
        </div>
      {/if}
    {/if}
  </div>
</Popover>

<style>
  .on {
    color: var(--accent);
  }
  .filters {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    width: min(360px, calc(100vw - 24px));
    max-height: min(660px, 78dvh);
    padding: 8px;
    overflow: hidden auto;
    overscroll-behavior: contain;
  }
  header,
  .sort {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 38px;
    padding: 0 10px;
  }
  strong {
    font-weight: 600;
  }
  .sort {
    gap: 16px;
    margin-bottom: 6px;
  }
  .sort > span {
    color: var(--muted);
  }
  .part {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 14px;
    width: 100%;
    min-height: 38px;
    padding: 0 10px;
    border-radius: var(--r-item);
    background: none;
    text-align: start;
  }
  .part i {
    overflow: hidden;
    color: var(--subtle);
    font-style: normal;
    text-align: end;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .part i.set {
    color: var(--accent);
  }
  .part > :global(svg) {
    color: var(--muted);
  }
  .part[aria-expanded="true"] > :global(svg) {
    rotate: 180deg;
  }
  [role="group"] {
    display: grid;
    gap: 1px;
    padding: 2px 10px 12px;
  }
  label {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 30px;
    cursor: pointer;
  }
  label > span {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  label.none {
    color: var(--muted);
  }
  small {
    color: var(--muted);
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  .tell {
    padding: 0 10px;
  }
  .alert {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .alert > .choice {
    flex: 1;
    min-width: 0;
    min-height: 32px;
    margin-inline: -8px 0;
    padding: 4px 8px;
    border-radius: var(--r-item);
    background: none;
    text-align: start;
    overflow-wrap: anywhere;
  }
  .amount {
    gap: 8px;
  }
  input[type="number"] {
    width: 84px;
  }
  input[type="search"] {
    width: 100%;
    margin-bottom: 4px;
  }
  h4,
  p {
    margin: 10px 0 2px;
    color: var(--muted);
    font-size: var(--fs-control);
    font-weight: 500;
  }
  .text-button {
    justify-self: start;
  }
</style>
