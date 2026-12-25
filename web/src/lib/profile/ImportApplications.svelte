<script lang="ts">
  import { api } from "../api";
  /** Applications from a spreadsheet: choose the file, see what each row would do, then add them. */
  type Row = { line: number; company: string; title: string; status: string; applied_at: string | null; action: string; problem: string | null };
  type Preview = { version: string; rows: Row[]; unmapped_columns: string[]; counts: Record<"create" | "update" | "skip" | "problems", number> };
  const ACTIONS: Record<string, string> = { create: "New", update: "Updates", skip: "Already here" };
  let csv = $state("");
  let name = $state("");
  let preview = $state<Preview | null>(null);
  let busy = $state(false);
  let error = $state("");
  let done = $state("");
  const count = $derived(preview ? preview.counts.create + preview.counts.update : 0);
  async function run(work: () => Promise<void>) {
    busy = true;
    error = done = "";
    try {
      await work();
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
  function choose(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    preview = null;
    void run(async () => {
      if (file.size > 45_000) throw new Error("The file is too large: at most 45 KB, about 1000 rows. Split it first.");
      [csv, name] = [await file.text(), file.name];
      preview = await api<Preview>("/profile/import/preview", { csv, mapping: {} });
    });
  }
  const add = () => run(async () => {
    const { stats } = await api<{ stats: Record<string, number> }>("/profile/import/confirm", { csv, mapping: {}, version: preview!.version, confirm: true });
    preview = null;
    done = `${stats.applications_created} ${stats.applications_created === 1 ? "application" : "applications"} added`;
  });
</script>

<section class="slab">
  <p class="muted">A CSV file with the columns company, title and url. It may also have location, status, applied_at, track, resume and notes.</p>
  <div class="line"><label class="button">Choose file<input type="file" accept=".csv,text/csv" disabled={busy} onchange={(event) => choose(event.currentTarget)} /></label><span>{name}</span></div>
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  {#if done}<p role="status">{done}</p>{/if}
</section>
{#if preview}
  <section class="slab" aria-label="What it adds">
    {#if preview.unmapped_columns.length}<p class="muted">Left out: {preview.unmapped_columns.join(", ")}</p>{/if}
    <div class="scroll"><table>
        <tbody>{#each preview.rows as row (row.line)}<tr><th scope="row">{row.title || "No title"}<small>{row.company}</small></th><td>{row.status}</td><td>{row.applied_at?.slice(0, 10) ?? ""}</td>
              <td class:problem={row.problem}>{row.problem ?? ACTIONS[row.action] ?? row.action}</td></tr>{/each}</tbody>
      </table></div>
    <button class="button primary" disabled={busy || !count} onclick={add}>Add {count}</button>
  </section>
{/if}

<style>
  section {
    display: grid;
    gap: 14px;
    margin-bottom: 14px;
    padding: 20px;
  }
  p {
    margin: 0;
  }
  section > .button {
    justify-self: end;
  }
  .line {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  /* The button is the file field: the field itself lies over it, unseen. */
  label {
    position: relative;
  }
  label input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }
  label:focus-within {
    outline: 2px solid var(--focus-ring-color, var(--accent));
    outline-offset: 2px;
  }
  .scroll {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13.5px;
  }
  :is(th, td) {
    padding: 9px 12px 9px 0;
    text-align: left;
    overflow-wrap: anywhere;
  }
  th {
    font-weight: 600;
  }
  th small {
    display: block;
    color: var(--muted);
    font-size: 13px;
    font-weight: 400;
  }
  tr + tr {
    border-top: 1px solid var(--hairline);
  }
  .problem {
    color: var(--warning);
  }
</style>
