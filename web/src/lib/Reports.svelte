<script lang="ts">
  import { onMount } from "svelte";
  import { api, downloadApi } from "./api";
  import EmptyState from "./EmptyState.svelte";
  import Loader from "./Loader.svelte";
  import { reached, tables, weekOf, type Rate, type Reach, type Summary } from "./reports";
  import { usePageMenu } from "./workspaceContext.svelte";

  let summary = $state<Summary | null>(null);
  let sections = $state<Record<string, Rate[]>>({});
  let tracks = $state<Reach[]>([]);
  let open = $state(false);
  let error = $state("");
  const numbers = $derived([["Sent", "applied"], ["Interviews", "interview"], ["Offers", "offer"]].map(([label, stage]) => [label, reached(tracks, stage)] as const));
  const most = $derived(Math.max(1, ...(summary?.weeks ?? []).map((week) => week.applied)));
  const left = $derived(summary ? summary.weekly_target - summary.week.applied : 0);

  onMount(async () => {
    try {
      const [report, reach] = await Promise.all([api<{ sections: Record<string, Rate[]>; summary: Summary }>("/reports"), api<{ tracks: Reach[] }>("/pipeline/funnel")]);
      summary = report.summary;
      sections = report.sections;
      tracks = reach.tracks;
    } catch (cause) {
      error = (cause as Error).message;
    }
  });
  const save = (label: string, format: "csv" | "json", dataset: string) => ({
    label, icon: "download", onselect: () => void downloadApi(`/reports/export?format=${format}&dataset=${dataset}`).catch((cause: Error) => (error = cause.message)),
  });
  usePageMenu(() => [
    { label: open ? "Hide tables" : "Show tables", disabled: !summary, onselect: () => (open = !open) }, { separator: true },
    save("Applications, CSV", "csv", "applications"), save("Jobs, CSV", "csv", "jobs"), save("Stage changes, CSV", "csv", "status_events"), save("Everything, JSON", "json", "all"),
  ]);
</script>

<div class="report">
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  {#if !summary}{#if !error}<Loader label="Loading reports…" />{/if}
  {:else if !numbers[0][1]}<EmptyState title="Nothing sent yet" level={2} />
  {:else}
    <dl>{#each numbers as [label, value] (label)}<div class="slab"><dt>{label}</dt><dd>{value}</dd></div>{/each}</dl>
    <section class="slab" aria-label="Sent each week">
      <h2>Sent each week{#if summary.weekly_target}<small>{left > 0 ? `${left} to go this week` : "This week is done"}</small>{/if}</h2>
      <ol>{#each summary.weeks as week, index (week.start)}<li class:now={index === summary.weeks.length - 1}>
            <b>{week.applied || ""}</b><i style:height={`${(week.applied / most) * 100}%`}></i><span>{index === summary.weeks.length - 1 ? "Now" : weekOf(week.start)}</span></li>{/each}</ol>
    </section>
    {#if open}{#each tables(sections) as table (table.name)}
        <section class="slab" aria-label={table.name}>
          <h2>{table.name}</h2>
          <div class="scroll"><table>
              <thead><tr>{#each table.head as cell (cell)}<th scope="col">{cell}</th>{/each}</tr></thead>
              <tbody>{#each table.rows as [key, ...cells], index (index)}<tr><th scope="row">{key}</th>{#each cells as cell, at (at)}<td>{cell}</td>{/each}</tr>{/each}</tbody>
            </table></div>
        </section>
      {/each}{/if}
  {/if}
</div>

<style>
  .report {
    display: grid;
    gap: 14px;
    max-width: 860px;
    margin: 14px auto 0;
  }
  dl {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
    margin: 0;
  }
  dl div {
    display: flex;
    flex-direction: column-reverse;
    gap: 6px;
    padding: 22px 24px 20px;
  }
  dt {
    color: var(--muted);
    font-size: 14.5px;
  }
  dd {
    margin: 0;
    font-size: 44px;
    font-weight: 650;
    font-variant-numeric: tabular-nums;
    line-height: 1;
    letter-spacing: -0.02em;
  }
  section {
    min-width: 0;
    padding: 20px 24px;
  }
  h2 {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin: 0;
    font-size: 17px;
    font-weight: 620;
  }
  h2 small {
    color: var(--muted);
    font-size: 13.5px;
    font-weight: 400;
  }
  ol {
    display: grid;
    grid-auto-columns: minmax(0, 1fr);
    grid-auto-flow: column;
    gap: 14px;
    margin: 22px 0 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
    height: 210px;
    min-width: 0;
  }
  li b {
    font-size: 14px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  li i {
    width: 100%;
    max-width: 64px;
    min-height: 3px;
    border-radius: min(7px, var(--r-card));
    background: color-mix(in srgb, var(--accent) 45%, transparent);
  }
  .now i {
    background: var(--accent);
  }
  li span {
    color: var(--subtle);
    font-size: 13px;
    white-space: nowrap;
  }
  .scroll {
    margin-top: 10px;
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13.5px;
    font-variant-numeric: tabular-nums;
  }
  :is(th, td) {
    padding: 9px 12px;
    font-weight: 400;
    text-align: right;
    white-space: nowrap;
  }
  :is(th, td):first-child {
    padding-left: 0;
    text-align: left;
  }
  :is(th, td):last-child {
    padding-right: 0;
  }
  thead th {
    color: var(--muted);
  }
  tbody tr {
    border-top: 1px solid var(--hairline);
  }
  @media (max-width: 760px) {
    .report {
      margin-top: 0;
    }
    dl {
      gap: 8px;
    }
    dl div {
      padding: 16px 14px;
    }
    dd {
      font-size: 32px;
    }
    section {
      padding: 16px;
    }
    ol {
      gap: 6px;
    }
    /* Eight dates do not fit: every other one says enough. */
    li:nth-child(odd) span {
      visibility: hidden;
    }
  }
</style>
