<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { api, apiFetch, followApiLink, type TaskRecord } from './api';
  import DocumentImport from './DocumentImport.svelte';
  import Icon from './Icon.svelte';
  import EmptyState from './EmptyState.svelte';
  import CanvasPill from './CanvasPill.svelte';
  import type { KindProps } from './notes/place';
  import RichDocumentEditor, { FORMATS } from './RichDocumentEditor.svelte';
  import SidePanel from './SidePanel.svelte';
  import { documentHTML } from './notesDocument';
  import { togglePanelFullscreen } from './panelFullscreen';
  import { keepUp, perFrame } from './pace';
  import { isConflict } from './quickNotes';
  import Select from './ui/Select.svelte';
  import { usePageMenu, useWorkspaceContext } from './workspaceContext.svelte';
  import { onBlockChange } from './live';
  import { useFocus } from './rika/focus.svelte';

  /**
   * A document among the notes: one column to write in, saved as it is written and exported as a PDF. It is stored as
   * Markdown (or plain text), which the ⋯ menu can show, alone or beside its preview.
   */
  let {open: wanted, fresh: startFresh = false, onopened, onchanged}: KindProps = $props();
  const pane = useWorkspaceContext();
  type Doc = {id: number; title: string; content: string; format: 'markdown' | 'text'; notebook_id: number | null; revision: number; updated_at: string};
  type Book = {id: number; title: string; folder_id: number | null};
  type Folder = {id: number; title: string; parent_id: number | null};
  /** Source share of the split, in percent; remembered per browser. */
  const SPLIT_KEY = 'kitty.documents.split', SPLIT_MIN = 28, SPLIT_MAX = 72, SPLIT_STEP = 4;
  const NEW_TITLE = 'Untitled document';
  let books = $state<Book[]>([]), folders = $state<Folder[]>([]);
  let id = $state(0), revision = $state(1), title = $state(''), content = $state(''), format = $state<'markdown' | 'text'>('markdown');
  let destination = $state(''), folder = $state('');
  let updated = $state('');
  let baseline = $state('');
  /** Whether there is a document on screen (one not stored yet counts), and whether that is known. */
  let shows = $state(false), ready = $state(false);
  /** Something that replaces the document or needs it still: opening, importing, exporting. */
  let busy = $state(false);
  let saving = $state<Promise<boolean> | null>(null), failed = $state(false), conflict = $state(false);
  let error = $state('');
  let editor = $state<HTMLTextAreaElement>(), gutter = $state<HTMLDivElement>(), preview = $state<HTMLElement>(), panes = $state<HTMLDivElement>(), root = $state<HTMLElement>(), heading = $state<HTMLTextAreaElement>();
  let mode = $state<'write' | 'source' | 'split'>('write');
  let panel = $state<'' | 'settings' | 'import'>('');
  let writer = $state<RichDocumentEditor>();
  let split = $state(storedSplit()), dragging = false;
  let paper = $state<HTMLElement>();
  /** The width a long preview's text is held at while the divider is dragged, in px; the title keeps its height meanwhile. */
  let held = $state(0);
  let originals = $state<{id: string; name: string}[]>([]);
  const signature = $derived(JSON.stringify({title, content, format, destination}));
  const dirty = $derived(baseline !== signature);
  /** A new document exists once it has words. */
  const savable = $derived(Boolean(shows && (id || title.trim() || content.trim())));
  export function hasUnsavedChanges() { return dirty && savable; }
  const available = $derived(books.filter(book => String(book.folder_id ?? '') === folder));
  const rendered = $derived(documentHTML(content, format));
  const rich = $derived(mode === 'write' && format === 'markdown');
  const dated = $derived(new Date(updated || Date.now()).toLocaleString(undefined, {dateStyle: 'long', timeStyle: 'short'}));
  const lineCount = $derived(content.split('\n').length);
  const shownTitle = $derived(title.trim() || NEW_TITLE);
  export async function flush(): Promise<boolean> {
    if (saving) await saving;
    return !hasUnsavedChanges() || (!conflict && await save());
  }
  export function discard() {
    baseline = signature;
    failed = false; conflict = false; error = '';
  }
  useFocus(() => id ? { kind: 'document', id, title: shownTitle,
    detail: `${format === 'markdown' ? 'Markdown' : 'Plain text'}${dirty ? ' · unsaved edits' : ''}` } : null);
  usePageMenu(() => shows ? [
    {label: 'Source', checked: mode === 'source', onselect: () => (mode = mode === 'source' ? 'write' : 'source')},
    {label: 'Source and preview', checked: mode === 'split', onselect: () => (mode = mode === 'split' ? 'write' : 'split')},
    {separator: true},
    {label: 'Settings…', onselect: () => (panel = 'settings')},
    {label: 'Make a note page', disabled: busy || !content.trim(), onselect: () => void makeNote()},
    {label: 'Import…', onselect: () => (panel = 'import')},
    {label: 'Full screen', kbd: 'Ctrl F', onselect: () => root && togglePanelFullscreen(root)},
  ] : [{label: 'Import…', onselect: () => (panel = 'import')}]);
  $effect(() => {
    const status = failed || conflict ? {state: 'failed' as const, detail: error || 'This document changed in another window'}
      : dirty && savable ? {state: 'unsaved' as const, detail: 'Saving…'} : id ? {state: 'saved' as const} : null;
    untrack(() => pane.setStatus(status));
  });
  // Saves shortly after the last edit; a refused save waits for the next edit or Ctrl S.
  $effect(() => {
    void signature;
    if (!dirty || !savable || busy || saving || conflict || untrack(() => failed && failedAt === signature)) return;
    const timer = setTimeout(() => void save(), 800);
    return () => clearTimeout(timer);
  });
  let failedAt = '';
  onMount(() => {
    void loadPlaces();
    const leave = (event: BeforeUnloadEvent) => {if (dirty && savable) {event.preventDefault(); event.returnValue = '';}};
    window.addEventListener('beforeunload', leave);
    // Saves from other windows arrive live; the open document reloads only when it has no local edits.
    const stopLive = onBlockChange(change => {
      if (change && change.root?.type !== 'document') return;
      if (!change || change.root?.number === id) void refreshOpen();
    });
    return () => {
      window.removeEventListener('beforeunload', leave); stopLive();
      if (dirty && savable && !conflict) void save();
      pane.setStatus(null);
    };
  });
  async function refreshOpen() {
    if (!id || dirty || busy || saving) return;
    const shown = id;
    try {
      const doc = await api<Doc>(`/documents/${shown}`);
      if (shown === id && doc.revision !== revision && !dirty && !busy && !saving) take(doc);
    } catch {/* A removed document stays on screen until the user moves on. */}
  }
  async function loadPlaces() {
    try {const notes = await api<{notebooks: Book[]; folders: Folder[]}>('/notes'); books = notes.notebooks; folders = notes.folders;}
    catch (cause) {error = (cause as Error).message;}
  }
  /** What the list beside it was last told, or asked for. */
  let shown: number | null | undefined;
  /** Counts wishes, so an answer that comes after a newer one is dropped. */
  let turn = 0;
  $effect(() => {
    const next = wanted;
    if (next === shown) return;
    untrack(() => {
      shown = next;
      void (next === null && startFresh ? create() : show(next));
    });
  });
  function tell() {
    if (id === shown) return;
    shown = id;
    onopened(id, shownTitle);
  }
  /** Shows the document asked for, or the newest; one that cannot be left stays, and the list is told. */
  async function show(next: number | null) {
    const mine = ++turn;
    if (!(await settle())) return tell();
    busy = true; error = '';
    try {
      const target = next ?? (await api<{documents: {id: number}[]}>('/documents')).documents[0]?.id;
      const doc = target === undefined ? null : await api<Doc>(`/documents/${target}`);
      if (mine !== turn) return;
      shows = Boolean(doc);
      if (doc) {
        take(doc);
        tell();
        originals = (await api<{originals: typeof originals}>(`/documents/originals?document_id=${doc.id}`)).originals;
      } else id = 0;
    } catch (cause) {if (mine === turn) {shows = false; error = (cause as Error).message;}}
    finally {if (mine === turn) {busy = false; ready = true;}}
  }
  /** An empty document; it is stored, and listed, with its first words. */
  export async function create(): Promise<void> {
    if (!(await settle())) return;
    turn += 1;
    id = 0; revision = 1; title = ''; content = ''; format = 'markdown'; destination = ''; folder = ''; originals = []; updated = '';
    baseline = JSON.stringify({title, content, format, destination});
    failed = false; conflict = false; error = ''; busy = false; mode = 'write'; shows = true; ready = true;
    if (shown !== null) {shown = null; onopened(null, '');}
    await tick();
    if (pane.active) heading?.focus();
  }
  function folderLabel(folderId: number) {
    const parts: string[] = [], seen = new Set<number>(); let item = folders.find(folder => folder.id === folderId);
    while (item && !seen.has(item.id)) {seen.add(item.id); parts.unshift(item.title); item = folders.find(folder => folder.id === item?.parent_id);}
    return parts.join(' / ');
  }
  function take(doc: Doc) {
    id = doc.id; revision = doc.revision; title = doc.title === NEW_TITLE ? '' : doc.title; content = doc.content; updated = doc.updated_at; format = doc.format;
    destination = String(doc.notebook_id ?? ''); folder = String(books.find(book => book.id === doc.notebook_id)?.folder_id ?? '');
    baseline = JSON.stringify({title, content, format, destination});
    failed = false; conflict = false; error = '';
  }
  /** Saves what is pending before the document is replaced; false keeps it on screen. */
  async function settle() {
    if (saving) await saving;
    return !dirty || !savable || (!conflict && await save());
  }
  /** Stores the document as it is now; typing goes on, and an edit made meanwhile is saved next. */
  async function save(): Promise<boolean> {
    if (saving) await saving;
    if (!savable) return false;
    if (!dirty && id) return true;
    const run = write();
    saving = run;
    try {return await run;} finally {saving = null;}
  }
  async function write() {
    error = '';
    try {
      if (new TextEncoder().encode(content).length > 512 * 1024) throw new Error('Document exceeds 512 KiB. Split it before saving.');
      if (!destination) {
        let book = books.find(book => book.title === 'Imported documents' && String(book.folder_id ?? '') === folder);
        if (!book) { book = await api<Book>('/notes/notebooks', {title: 'Imported documents', folder_id: folder ? Number(folder) : null}); books = [...books, book]; }
        destination = String(book.id);
      }
      const sent = signature;
      const doc = await api<Doc>(id ? `/documents/${id}` : '/documents', {title: shownTitle, content, format, notebook_id: Number(destination), ...(id ? {revision} : {})});
      id = doc.id; revision = doc.revision; baseline = sent; failed = false;
      updated = doc.updated_at;
      if (id === shown) onchanged(); else tell();
      return true;
    } catch (cause) {
      if (isConflict(cause)) conflict = true;
      else {failed = true; failedAt = signature; error = (cause as Error).message;}
      return false;
    }
  }
  /** Another window saved first: `mine` writes this text over it, otherwise the saved one replaces it. */
  async function resolve(mine: boolean) {
    try {
      const doc = await api<Doc>(`/documents/${id}`);
      if (!mine) return take(doc);
      revision = doc.revision; conflict = false;
      await save();
    } catch (cause) {error = (cause as Error).message;}
  }
  async function download() {
    if ((!id || dirty) && !(await save())) return;
    busy = true; error = '';
    try {
      const response = await apiFetch(`/documents/${id}/pdf`, {cache: 'no-store'});
      if (!response.ok) {const problem = await response.json(); throw new Error(problem.error || 'PDF export failed');}
      const blob = await response.blob(), url = URL.createObjectURL(blob), link = document.createElement('a');
      link.href = url; link.download = (title.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^\.+/, '').slice(0, 100) || 'document') + '.pdf'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (cause) {error = (cause as Error).message;}
    finally {busy = false;}
  }
  async function makeNote() {
    if ((!id || dirty) && !(await save())) return;
    busy = true; error = '';
    try {
      let {task} = await api<{task: TaskRecord}>(`/documents/${id}/note`, {revision});
      while (task.status === 'running') {await new Promise(resolve => setTimeout(resolve, 300)); task = await api<TaskRecord>(`/tasks/${task.id}`);}
      if (task.status === 'failed') throw new Error(task.error || 'Note creation failed');
      const pageId = (task.result as {pages: {page_id: number}[]}).pages[0].page_id;
      if (pane.active) location.hash = `#notes/${pageId}`;
    } catch (cause) {error = (cause as Error).message;}
    finally {busy = false;}
  }
  async function imported(documentId: number) { panel = ''; await show(documentId); }
  function keydown(event: KeyboardEvent) {
    if (!pane.active || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 's') return;
    event.preventDefault();
    if (!conflict) void save();
  }
  /** A text field as tall as its text, so the page scrolls as one. */
  function grows(node: HTMLTextAreaElement) {
    const fit = () => { if (held) return; node.style.height = 'auto'; node.style.height = `${node.scrollHeight}px`; };
    $effect(() => { void [title, content, held]; fit(); });
    const observer = new ResizeObserver(fit);
    observer.observe(node.parentElement!);
    return () => observer.disconnect();
  }
  function titleKey(event: KeyboardEvent) {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    root?.querySelector<HTMLElement>('[data-writing]')?.focus();
  }
  function storedSplit() {
    try { const value = Number(localStorage.getItem(SPLIT_KEY)); return value >= SPLIT_MIN && value <= SPLIT_MAX ? value : 50; }
    catch { return 50; }
  }
  function resize(next: number) { split = Math.round(Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, next))); }
  function remember() { try {localStorage.setItem(SPLIT_KEY, String(split));} catch {/* The split still works for this session. */} }
  function grab(event: PointerEvent) {
    if (event.button !== 0) return;
    const handle = event.currentTarget as HTMLElement;
    event.preventDefault(); handle.focus(); handle.setPointerCapture(event.pointerId); dragging = true;
  }
  const wrap = keepUp(() => (held = 0), () => (held ||= paper!.offsetWidth));
  const follow = perFrame((x: number) => {
    const box = panes!.getBoundingClientRect(); resize(((x - box.left) / box.width) * 100); wrap();
  });
  function drop() { if (dragging) {follow.flush(); wrap.settle(); dragging = false; remember();} }
  onMount(() => () => {follow.stop(); wrap.stop();});
  function nudge(event: KeyboardEvent) {
    const next = {ArrowLeft: split - SPLIT_STEP, ArrowRight: split + SPLIT_STEP, Home: SPLIT_MIN, End: SPLIT_MAX}[event.key];
    if (next === undefined) return;
    event.preventDefault(); event.stopPropagation(); resize(next); remember();
  }
  /** The preview follows the source proportionally; the line numbers follow it exactly. */
  function scrolled(source: HTMLElement) {
    if (preview) preview.scrollTop = (source.scrollTop / Math.max(1, source.scrollHeight - source.clientHeight)) * (preview.scrollHeight - preview.clientHeight);
    if (gutter && source === editor) gutter.scrollTop = source.scrollTop;
  }
</script>

<svelte:window onkeydown={keydown} />

{#snippet titleField()}<textarea bind:this={heading} class="title" rows="1" aria-label="Document title" placeholder={NEW_TITLE} bind:value={title} maxlength="200" disabled={busy} onkeydown={titleKey} {@attach grows}></textarea>{/snippet}

<section class="documents" aria-label="Document" bind:this={root}>
  <div class="main">
    {#if conflict}
      <p class="notice" role="alert"><span>This document changed in another window.</span><button type="button" class="button" onclick={() => void resolve(false)}>Load it</button><button type="button" class="button" onclick={() => void resolve(true)}>Keep mine</button></p>
    {:else if error}
      <p class="notice" role="alert"><span>{error}</span>{#if failed}<button type="button" class="button" onclick={() => void save()}>Try again</button>{/if}<button type="button" class="icon-button" aria-label="Dismiss" onclick={() => (error = '')}><Icon name="close" size={14} /></button></p>
    {/if}
    {#if !shows}
      {#if ready}<div class="empty"><EmptyState title="No documents yet" /></div>{/if}
    {:else if mode === 'split'}
      <div class="panes" bind:this={panes} style:--source-share={`${split}%`}>
        <div class="src" id="documents-source">
          {@render titleField()}
          <div class="source">
            <div class="gutter" data-testid="line-numbers" aria-hidden="true" bind:this={gutter}>{#each { length: lineCount }, line}<span>{line + 1}</span>{/each}<span class="pad"></span></div>
            <textarea class="lines" data-writing bind:this={editor} bind:value={content} onscroll={event => scrolled(event.currentTarget)} disabled={busy} wrap="off" spellcheck="true"
              aria-label={format === 'markdown' ? 'Markdown source' : 'Plain text source'} placeholder="Start writing"></textarea>
          </div>
        </div>
        <!-- A focusable separator with a value is the WAI-ARIA window splitter, an interactive widget. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
        <div class="divider" role="separator" aria-label="Resize source and preview" aria-orientation="vertical" aria-controls="documents-source"
          aria-valuemin={SPLIT_MIN} aria-valuemax={SPLIT_MAX} aria-valuenow={split} aria-valuetext={`Source ${split}%`} tabindex="0"
          onpointerdown={grab} onpointermove={event => dragging && follow(event.clientX)} onpointerup={drop} onpointercancel={drop} onmousedown={event => event.preventDefault()} onkeydown={nudge}></div>
        <section class="preview" aria-label="Document preview" bind:this={preview} style:overflow-x={held ? 'hidden' : undefined}>
          <div class="paper reading" bind:this={paper} style:width={held ? `${held}px` : undefined}><h1>{shownTitle}</h1>{@html rendered}</div>
        </section>
      </div>
    {:else}
      <div class="page">
        <article>
          <div class="top"><time datetime={updated || undefined}>{dated}</time><button type="button" class="ghost" disabled={busy || !savable} onclick={download}><Icon name="download" size={15} />Export PDF</button></div>
          {@render titleField()}
          {#if rich}
            <RichDocumentEditor bind:this={writer} value={content} onchange={value => content = value} disabled={busy} />
          {:else}
            <textarea class="plain" class:code={mode === 'source'} data-writing bind:value={content} disabled={busy} rows="8" spellcheck="true" {@attach grows}
              aria-label={format === 'markdown' ? 'Markdown source' : 'Plain text'} placeholder="Start writing"></textarea>
          {/if}
        </article>
      </div>
      {#if rich}
        <div class="formats">
          <CanvasPill label="Formatting" id={`${pane.id}-document-tools`} storageKey="kitty.documents.tools">
            {#each FORMATS as [label, text, name, argument] (label)}
              <button type="button" class="pill-btn pill-word" title={label} aria-label={label} disabled={busy} onmousedown={event => event.preventDefault()} onclick={() => writer?.command(name, argument)}>{#if label === 'Bold'}<strong>B</strong>{:else if label === 'Italic'}<em>I</em>{:else}{text}{/if}</button>
            {/each}
          </CanvasPill>
        </div>
      {/if}
    {/if}
  </div>

  {#if panel === 'settings'}
    <SidePanel title="Settings" onclose={() => (panel = '')}>
      <div class="field"><span>Format</span><Select label="Format" value={format} disabled={busy} onchange={value => (format = value as typeof format)} options={[{value: 'markdown', label: 'Markdown'}, {value: 'text', label: 'Plain text'}]} /></div>
      <div class="field"><span>Folder</span><Select label="Folder" kind="list" bind:value={folder} disabled={busy} onchange={() => (destination = '')} options={[{value: '', label: 'No folder'}, ...folders.map(item => ({value: String(item.id), label: folderLabel(item.id)}))]} /></div>
      <div class="field"><span>Notebook</span><Select label="Notebook" kind="search" bind:value={destination} disabled={busy} placeholder="Imported documents" options={available.map(book => ({value: String(book.id), label: book.title}))} /></div>
      {#if originals.length}
        <div class="field"><span>Originals</span>{#each originals as original (original.id)}<a href={`/api/documents/originals/${original.id}`} download onclick={followApiLink}>{original.name}</a>{/each}</div>
      {/if}
    </SidePanel>
  {:else if panel === 'import'}
    <SidePanel title="Import" onclose={() => (panel = '')}>
      <DocumentImport notebookId={destination ? Number(destination) : undefined} documentId={id} documentRevision={revision} onbeforeimport={settle} ondocumentimport={imported} onimportstate={value => busy = value} />
    </SidePanel>
  {/if}
</section>

<style>
  .documents {
    position: relative;
    display: flex;
    height: 100%;
    min-height: 0;
  }
  .main {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  .notice {
    display: flex;
    align-items: center;
    flex: none;
    gap: 8px;
    max-width: none;
    margin: 0;
    padding: 8px var(--page-x);
    border-bottom: 1px solid var(--hairline);
  }
  .notice span {
    flex: 1;
  }
  .empty {
    display: grid;
    flex: 1;
    place-items: center;
  }

  /* ── The page ── */
  .page {
    flex: 1;
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
  }
  article {
    display: flex;
    flex-direction: column;
    max-width: 700px;
    min-height: 100%;
    margin: 0 auto;
    padding: 26px 24px 96px;
  }
  .top {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    min-height: var(--control-h);
    margin-bottom: 14px;
    color: var(--subtle);
    font-size: var(--fs-control);
  }
  .top time {
    grid-column: 2;
  }
  .ghost {
    display: inline-flex;
    align-items: center;
    justify-self: end;
    gap: 7px;
    height: var(--control-h);
    margin-right: -10px;
    padding: 0 10px;
    border-radius: var(--r-control);
    background: none;
    color: var(--muted);
    font: 500 var(--fs-control) / 1 var(--font-ui);
    white-space: nowrap;
  }
  .ghost:hover:not(:disabled) {
    background: var(--wash);
    color: var(--ink);
  }
  /* Outranks the shared field: the title and the text sit on the page itself. */
  :global(:root:root body) .main :is(.title, .plain, .lines) {
    display: block;
    width: 100%;
    border: 0;
    border-radius: 0;
    outline: none;
    background: none;
    box-shadow: none;
    resize: none;
  }
  .main .title {
    flex: none;
    margin-bottom: 8px;
    padding: 0;
    overflow: hidden;
    font: 680 32px / 1.2 var(--font-ui);
    letter-spacing: -0.02em;
  }
  .main .plain {
    flex: 1 0 auto;
    padding: 0;
    overflow: hidden;
    font: 400 16.5px / 1.65 var(--font-ui);
  }
  .main .plain.code {
    font: 400 14px / 1.75 var(--font-code);
  }

  /* The formatting bar is there while there is something to format: the text, or the bar, has the focus. */
  .formats {
    transition: opacity var(--motion-ms, 140ms) ease;
  }
  .main:not(:has(:global(.rich-surface:focus))) .formats:not(:focus-within) {
    opacity: 0;
    pointer-events: none;
  }

  /* ── Source beside its preview ── */
  /* For `.panes` alone: inherited, as variables are, each step of a drag would restyle all of the text in them. */
  @property --source-share {
    syntax: "<percentage>";
    inherits: false;
    initial-value: 50%;
  }
  .panes {
    display: grid;
    flex: 1;
    grid-template-columns: var(--source-share) 1px minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    min-height: 0;
  }
  .src {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  .src .title {
    padding: 20px var(--page-x) 6px;
    font-size: 22px;
  }
  .source {
    display: flex;
    flex: 1;
    min-height: 0;
  }
  .gutter {
    display: flex;
    flex: none;
    flex-direction: column;
    min-width: calc(var(--page-x) + 22px);
    padding: 6px 12px 0 var(--page-x);
    overflow: hidden;
    color: var(--subtle);
    font: 400 var(--fs-control) / 1.75 var(--font-code);
    text-align: right;
    user-select: none;
  }
  .gutter .pad {
    flex: 0 0 60px;
  }
  .main .lines {
    flex: 1;
    min-width: 0;
    padding: 6px 16px 48px 4px;
    font: 400 var(--fs-control) / 1.75 var(--font-code);
  }
  /* One hairline to see, 11px to grab. */
  .divider {
    position: relative;
    z-index: 1;
    outline: none;
    background: var(--hairline);
    cursor: col-resize;
    touch-action: none;
  }
  .divider::after {
    content: "";
    position: absolute;
    inset: 0 -5px;
  }
  .divider:is(:hover, :focus-visible) {
    background: var(--accent);
  }
  .preview {
    min-width: 0;
    padding: 20px 32px 48px;
    overflow: auto;
    overflow-wrap: anywhere;
  }
  .paper {
    max-width: 680px;
    margin: 0 auto;
  }
  .paper > :global(h1:first-child) {
    margin: 0 0 14px;
    font-size: 22px;
  }
  a {
    overflow-wrap: anywhere;
  }
  @media (max-width: 760px) {
    .notice {
      padding-inline: 14px;
    }
    article {
      padding: 14px 18px 96px;
    }
    .top {
      grid-template-columns: 1fr auto;
    }
    .top time {
      grid-column: 1;
    }
    .main .title {
      font-size: 27px;
    }
    .panes {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(0, 3fr) minmax(0, 2fr);
    }
    .divider {
      display: none;
    }
    .preview {
      padding: 16px 14px 32px;
      border-top: 1px solid var(--hairline);
    }
    .src .title {
      padding: 14px 14px 4px;
      font-size: 20px;
    }
    .gutter {
      min-width: 38px;
      padding-left: 14px;
    }
  }
</style>
