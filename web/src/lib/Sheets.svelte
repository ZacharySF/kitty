<script lang="ts">
  import { onMount, untrack } from "svelte";
  import EmptyState from "./EmptyState.svelte";
  import Loader from "./Loader.svelte";
  import { loadClasses, type NoteClass } from "./noteClasses";
  import { wardrobe } from "./themes/wardrobe.svelte";
  import type { KindProps } from "./notes/place";
  import type { OverflowItem } from "./ui/OverflowMenu.svelte";
  import type { SelectOption } from "./ui/Select.svelte";
  import { usePageMenu } from "./workspaceContext.svelte";
  import SheetGrid from "./sheets/SheetGrid.svelte";
  import SheetImport from "./sheets/SheetImport.svelte";
  import { addRow, createSheet, getSheet, listSheets, listTemplates, setupQuant, type Sheet, type SheetTemplate } from "./sheets";

  /** A sheet among the notes: which one shows, new ones, and what is imported. The sheet itself is SheetGrid. */
  let { open: wanted, fresh = false, onopened, onchanged }: KindProps = $props();
  let sheet = $state.raw<Sheet | null>(null);
  let grid = $state<{ flush: () => Promise<boolean>; discard: () => void; hasUnsavedChanges: () => boolean }>();
  /** Whether the sheet on screen was just made, so its name is ready to be typed. */
  let made = $state(false);
  let subjects = $state<NoteClass[]>([]);
  let templates = $state<SheetTemplate[]>([]);
  let importing = $state(false);
  let loading = $state(true);
  let error = $state("");

  const classes = $derived<SelectOption[]>([
    { value: "none", label: "No class" },
    ...wardrobe.dress(subjects).map(subject => ({ value: String(subject.id), label: subject.name, color: subject.color })),
  ]);
  /** What starts another sheet: under the open one's own menu, or alone when none is open. */
  const starts = $derived<OverflowItem[]>([
    { label: "Import CSV or XLSX…", onselect: () => (importing = true) },
    ...templates.map(template => ({ label: `New ${template.name.charAt(0).toLowerCase()}${template.name.slice(1)}`, onselect: () => void start(() => createSheet({ title: template.name, template: template.id })) })),
    { label: "Set up a quant log", onselect: () => void start(async () => (await setupQuant()).sheet) },
  ]);
  usePageMenu(() => starts);

  export const flush = async () => (await grid?.flush()) ?? true;
  export const discard = () => grid?.discard();
  export const hasUnsavedChanges = () => grid?.hasUnsavedChanges() ?? false;

  /** What the list beside it was last told, or asked for. */
  let shown: number | null | undefined;
  /** Counts wishes, so an answer that comes after a newer one is dropped. */
  let turn = 0;
  $effect(() => {
    const id = wanted;
    if (id === shown) return;
    untrack(() => {
      shown = id;
      void (id === null && fresh ? create() : show(id));
    });
  });

  async function show(id: number | null) {
    const mine = ++turn;
    loading = true;
    error = "";
    try {
      const next = id ?? (await listSheets())[0]?.id;
      const found = next === undefined ? null : await getSheet(next);
      if (mine !== turn) return;
      made = false;
      sheet = found;
      if (found && found.id !== shown) tell(found);
    } catch (cause) {
      if (mine !== turn) return;
      sheet = null;
      error = (cause as Error).message;
    } finally {
      if (mine === turn) loading = false;
    }
  }
  function tell(next: Sheet) {
    shown = next.id;
    onopened(next.id, next.title);
  }
  /** Makes a sheet with `run` and shows it. */
  async function start(run: () => Promise<Sheet>, named = false) {
    if (!(await flush())) return;
    const mine = ++turn;
    error = "";
    try {
      const next = await run();
      if (mine !== turn) return;
      made = named;
      sheet = next;
      tell(next);
      // The quant log may have made its class.
      if (next.subject_id !== null && !subjects.some(subject => subject.id === next.subject_id)) void readClasses(true);
    } catch (cause) {
      if (mine === turn) error = (cause as Error).message;
    } finally {
      if (mine === turn) loading = false;
    }
  }
  /** A new sheet: two columns, a few empty rows, and its name selected. */
  export function create(): Promise<void> {
    return start(async () => {
      let next = await createSheet({ title: "Untitled sheet", columns: [{ name: "Name", type: "text" }, { name: "Notes", type: "text" }] });
      for (let row = 0; row < 4; row += 1) next = await addRow(next);
      return next;
    }, true);
  }
  async function readClasses(fresh = false) {
    try {
      subjects = await loadClasses(fresh);
    } catch {
      // The class picker offers "No class" alone; sheets still open and save.
    }
  }

  onMount(() => {
    void readClasses(true);
    listTemplates().then(found => (templates = found), () => {});
  });
</script>

{#if sheet}
  {#key sheet.id}<SheetGrid bind:this={grid} {sheet} {classes} {made} {starts} {onchanged} {error} />{/key}
{:else if loading}
  <Loader kind="view" label="Opening the sheet…" />
{:else if error}
  <EmptyState title="This sheet did not open">
    <p role="alert">{error}</p>
    {#snippet actions()}<button type="button" class="button" onclick={() => void show(wanted)}>Try again</button>{/snippet}
  </EmptyState>
{:else}
  <EmptyState title="No sheets yet" />
{/if}

{#if importing}
  <SheetImport {classes} onimported={(next) => { importing = false; void start(async () => next); }} onclose={() => (importing = false)} />
{/if}
