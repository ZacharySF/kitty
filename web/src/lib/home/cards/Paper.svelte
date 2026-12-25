<script lang="ts">
  import { api } from "../../api";
  import { readable } from "../../blockText";
  import { shownTitle, type NoteKind } from "../../notes/place";
  import type { BlocksResult } from "../../NoteOutline.svelte";
  import { getSheet } from "../../sheets";
  import HomeCard from "../HomeCard.svelte";

  /** One page, sheet, map or document: its name and how it starts. Its name opens it. */
  let { view, item, tone, rows, revision }: { view: NoteKind; item: number; tone: readonly [number, number]; rows: number; revision: number } = $props();
  type Shown = { title: string; lines?: { text: string; head?: boolean }[]; table?: string[][] };
  let shown = $state.raw<Shown | null>(null);
  let error = $state("");
  $effect(() => {
    void revision;
    read(view, item).then((next) => { shown = next; error = ""; }, (cause: Error & { status?: number }) => { error = cause.status === 404 ? "It was deleted." : cause.message; });
  });

  async function read(view: NoteKind, id: number): Promise<Shown> {
    if (view === "notes") {
      const [page, { blocks, references }] = await Promise.all([api<{ title: string }>(`/notes/pages/${id}`), api<BlocksResult>(`/notes/pages/${id}/blocks`)]);
      const cited = (text: string) => text.replace(/\(\(([0-9a-f-]{36})(?:@\d+)?\)\)/gi, (link, block: string) => references[block.toLowerCase()] ?? link);
      return { title: shownTitle(page.title), lines: blocks.filter((block) => block.text.trim()).map((block) => ({ text: readable(cited(block.text)), head: block.type.startsWith("heading") })) };
    }
    if (view === "sheets") {
      const sheet = await getSheet(id);
      return { title: sheet.title, table: [sheet.columns.map((column) => column.name), ...sheet.rows.map((row) => sheet.columns.map((column) => String(row.cells[column.id] ?? "")))] };
    }
    if (view === "schema") {
      const map = await api<{ title: string; graph: { nodes: { label: string }[] } }>(`/schema/map?id=${id}`);
      return { title: map.title, lines: map.graph.nodes.map((node) => ({ text: node.label })) };
    }
    const document = await api<{ title: string; content: string }>(`/documents/${id}`);
    return { title: document.title, lines: document.content.split("\n").filter((line) => line.trim()).map((line) => ({
      text: readable(line.replace(/^\s*(?:#{1,6}|[-+*>]|\d+[.)])\s+/, "").replace(/[*_`]/g, "")), head: /^#{1,6}\s/.test(line) })) };
  }
</script>

<HomeCard card={{ label: shown?.title ?? "", tone }} {error} onopen={() => (window.location.hash = `${view}/${item}`)}>
  {#if shown?.table}
    <table><tbody>
      {#each shown.table.slice(0, rows) as cells, at (at)}<tr class:head={at === 0}>{#each cells.slice(0, 4) as cell, column (column)}<td>{cell}</td>{/each}</tr>{/each}
    </tbody></table>
  {:else if shown?.lines?.length}
    <div class="text">{#each shown.lines.slice(0, rows * 2) as line, at (at)}<p class:head={line.head}>{line.text}</p>{/each}</div>
  {:else if shown && !error}<p class="muted">Nothing written yet.</p>{/if}
</HomeCard>

<style>
  .text {
    min-height: 0;
    overflow: hidden;
    line-height: 1.55;
    overflow-wrap: anywhere;
  }
  .text p {
    margin: 0;
  }
  .head {
    font-weight: 600;
  }
  .text p.head:not(:first-child) {
    margin-top: 6px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
  }
  td {
    height: 33px;
    padding: 0 10px 0 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  tr + tr td {
    border-top: 1px solid var(--hairline);
  }
</style>
