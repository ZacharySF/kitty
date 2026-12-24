<script lang="ts">
  import { onMount, tick } from 'svelte';
  import Select from './ui/Select.svelte';
  import { api, followApiLink, type TaskRecord } from './api';
  let { notebookId, onimport, documentId = 0, documentRevision = 0, onbeforeimport, ondocumentimport, onimportstate }: {
    notebookId?: number; onimport?: (pageId: number) => void;
    documentId?: number; documentRevision?: number; onbeforeimport?: () => Promise<boolean>;
    ondocumentimport?: (documentId: number) => void | Promise<void>;
    onimportstate?: (busy: boolean) => void;
  } = $props();
  let importMode = $state<'notes' | 'document'>('notes');
  type Folder = { id: number; title: string; parent_id: number | null };
  type Book = { id: number; title: string; folder_id: number | null };
  type Match = { page_id: number; title: string; snippet: string; terms: string[] };
  type Imported = { page_id: number; title: string; original_id: string | null; matches: Match[] };
  type Upload = { name: string; path: string; data: string };
  let folders = $state<Folder[]>([]), books = $state<Book[]>([]);
  let folder = $state('all'), destination = $state('');
  let uploads = $state<Upload[]>([]), pasted = $state(''), title = $state('Pasted text');
  let preview = $state(''), matches = $state<Match[]>([]), results = $state<Imported[]>([]);
  let busy = $state(false), error = $state('');
  let selectedProp = $state<number | undefined>();
  $effect(() => {
    if (notebookId !== selectedProp && notebookId && books.some(book => book.id === notebookId)) {
      selectedProp = notebookId; destination = String(notebookId); folder = 'all'; matches = [];
    }
  });
  const available = $derived(folder === 'all' ? books : books.filter(book => String(book.folder_id ?? '') === folder));
  /** The notebook imports go to unless another is chosen; made by the first one. */
  const implicit = $derived(available.find(book => book.title === 'Imported documents'));
  const bytesLimit = 12 * 1024 * 1024;
  onMount(() => { void load(); });
  async function load() {
    try {
      const data = await api<{ folders: Folder[]; notebooks: Book[] }>('/notes');
      folders = data.folders; books = data.notebooks;
    } catch (cause) { error = (cause as Error).message; }
  }
  function folderLabel(id: number): string {
    const parts: string[] = []; const seen = new Set<number>();
    let current = folders.find(item => item.id === id);
    while (current && !seen.has(current.id)) { seen.add(current.id); parts.unshift(current.title); current = folders.find(item => item.id === current?.parent_id); }
    return parts.join(' / ');
  }
  function target() {
    return { notebook_id: destination ? Number(destination) : null, folder_id: folder === 'all' || folder === '' ? null : Number(folder) };
  }
  async function task<T>(path: string, body: unknown): Promise<T> {
    const response = await api<{ task: TaskRecord }>(path, body);
    let record = response.task;
    while (record.status === 'running') { await new Promise(resolve => setTimeout(resolve, 300)); record = await api<TaskRecord>(`/tasks/${record.id}`); }
    if (record.status === 'failed') throw new Error(record.error || 'Local import failed');
    return record.result as T;
  }
  async function encode(file: File): Promise<Upload> {
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader(); reader.onerror = () => reject(new Error('Unable to read selected file'));
      reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.readAsDataURL(file);
    });
    return { name: file.name, path: file.webkitRelativePath || file.name, data };
  }
  async function choose(files: File[]) {
    if (busy || !files.length) return;
    busy = true; error = ''; results = []; preview = ''; matches = [];
    try {
      if (files.length > 100 || files.reduce((sum, file) => sum + file.size, 0) > bytesLimit) throw new Error('Choose at most 100 files totaling 12 MiB.');
      if (files.some(file => !/\.(md|markdown|txt|pdf)$/i.test(file.name))) throw new Error('Supported files: UTF-8 .md, .markdown, .txt and text-bearing .pdf. Remove other file types first.');
      uploads = await Promise.all(files.map(encode)); pasted = '';
      await inspect();
    } catch (cause) { uploads = []; error = (cause as Error).message; }
    finally { busy = false; }
  }
  async function inspect() {
    if (!uploads.length) return;
    const data = await task<{content: string; matches: Match[]}>('/documents/prepare', { file: uploads[0], ...target() });
    preview = data.content; matches = data.matches;
  }
  async function findMatches() {
    busy = true; error = '';
    try {
      if (uploads.length) await inspect();
      else { const data = await api<{matches: Match[]}>('/documents/topics', { text: pasted, ...target() }); preview = pasted; matches = data.matches; }
    } catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
  function paste(event: ClipboardEvent) {
    const files = Array.from(event.clipboardData?.files || []);
    if (files.length) { event.preventDefault(); void choose(files); }
  }
  async function clipboard() {
    busy = true; error = '';
    try {
      if (!navigator.clipboard?.read) throw new Error('Clipboard file access is unavailable. Paste into the text field or choose files.');
      const items = await navigator.clipboard.read(); const files: File[] = []; const texts: string[] = [];
      for (const item of items) {
        if (item.types.includes('application/pdf')) { const blob = await item.getType('application/pdf'); files.push(new File([blob], 'Pasted document.pdf', {type: 'application/pdf'})); }
        else if (item.types.includes('text/plain')) texts.push(await (await item.getType('text/plain')).text());
      }
      busy = false;
      if (files.length) await choose(files);
      else if (texts.length) { uploads = []; pasted = texts.join('\n\n'); preview = ''; results = []; }
      else throw new Error('Clipboard has no PDF file or plain text. Use the file picker for other formats.');
    } catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
  async function save() {
    let importingDocument = false;
    busy = true; error = '';
    try {
      if (importMode === 'document' && documentId) {
        if (onbeforeimport && !(await onbeforeimport())) return;
        await tick();
        onimportstate?.(true);
        importingDocument = true;
        const data = await task<{document: {id: number}}>('/documents/import', {
          document_id: documentId, revision: documentRevision,
          ...(uploads.length ? {files: uploads} : {text: pasted, title}),
        });
        uploads = []; pasted = ''; preview = ''; matches = []; results = [];
        await ondocumentimport?.(data.document.id);
        return;
      }
      const data = await task<{pages: Imported[]}>('/documents/import', { ...target(), ...(uploads.length ? {files: uploads} : {text: pasted, title}) });
      results = data.pages; uploads = []; pasted = ''; preview = ''; matches = [];
    } catch (cause) { error = (cause as Error).message; }
    finally { busy = false; if (importingDocument) onimportstate?.(false); }
  }
  function open(id: number) {
    if (onimport) onimport(id);
    else location.hash = `#notes/${id}`;
  }
</script>

<section class="document-import" onpaste={paste} aria-label="Import documents">
  {#if documentId}<div class="field"><span>Import into</span><Select label="Import into" bind:value={importMode} disabled={busy} options={[{ value: 'notes', label: 'New notes' }, { value: 'document', label: 'This document' }]} /></div>{/if}
  {#if importMode === 'notes' || !documentId}
    <div class="field"><span>Folder</span><Select label="Destination folder" kind="list" bind:value={folder} disabled={busy} onchange={() => {destination = ''; matches = [];}}
      options={[{ value: 'all', label: 'All folders' }, { value: '', label: 'No folder' }, ...folders.map(item => ({ value: String(item.id), label: folderLabel(item.id) }))]} /></div>
    <div class="field"><span>Notebook</span><Select label="Destination notebook" kind="search" bind:value={destination} disabled={busy} onchange={() => matches = []}
      options={[...(implicit && destination ? [] : [{ value: '', label: 'Imported documents' }]), ...available.filter(book => book !== implicit || destination).map(book => ({ value: String(book.id), label: book.title, hint: book.folder_id ? folderLabel(book.folder_id) : undefined }))]} /></div>
  {/if}
  <div class="actions">
    <label class="button picker">Choose files<input type="file" multiple accept=".md,.markdown,.txt,.pdf" disabled={busy} onchange={event => {void choose(Array.from(event.currentTarget.files || [])); event.currentTarget.value = '';}} /></label>
    <label class="button picker">Choose a folder<input type="file" multiple webkitdirectory disabled={busy} onchange={event => {void choose(Array.from(event.currentTarget.files || [])); event.currentTarget.value = '';}} /></label>
    <button type="button" class="button" disabled={busy} onclick={clipboard}>Read clipboard</button>
  </div>
  {#if uploads.length}
    <p class="chosen"><span>{uploads.length === 1 ? uploads[0].name : `${uploads.length} files`}</span><button type="button" class="text-button" disabled={busy} onclick={() => {uploads = []; preview = ''; matches = [];}}>Clear</button></p>
  {:else}
    <label class="field">Text<textarea bind:value={pasted} disabled={busy} rows="5" placeholder="Paste text or a PDF"></textarea></label>
    {#if pasted.trim() && !(importMode === 'document' && documentId)}<label class="field">Note title<input bind:value={title} maxlength="200" disabled={busy} /></label>{/if}
  {/if}
  {#if error}<p role="alert" class="error">{error}</p>{/if}
  {#if uploads.length || pasted.trim()}
    <div class="actions">
      <button type="button" class="button primary" disabled={busy} onclick={save}>{busy ? 'Importing…' : 'Import'}</button>
      <button type="button" class="button" disabled={busy} onclick={findMatches}>Preview</button>
    </div>
  {/if}
  {#if preview}
    <section class="found" aria-label="Extracted text preview"><h3>Preview</h3><pre>{preview}</pre></section>
    {#if matches.length}<section class="found" aria-label="Matching notes"><h3>Matching notes</h3>{#each matches as match}<button type="button" class="match" onclick={() => open(match.page_id)}><b>{match.title}</b><span>{match.snippet}</span></button>{/each}</section>{/if}
  {/if}
  {#if results.length}
    <section class="found" aria-label="Imported notes"><h3>Imported</h3>
      {#each results as result}
        <div class="result"><button type="button" class="text-button" onclick={() => open(result.page_id)}>{result.title}</button>{#if result.original_id}<a href={`/api/documents/originals/${result.original_id}`} download onclick={followApiLink}>Original</a>{/if}</div>
        {#each result.matches as match}<button type="button" class="match" onclick={() => open(match.page_id)}><b>{match.title}</b><span>{match.snippet}</span></button>{/each}
      {/each}
    </section>
  {/if}
</section>

<style>
  .document-import {
    display: grid;
    gap: 14px;
    min-width: 0;
  }
  .field {
    display: grid;
    gap: 6px;
    min-width: 0;
    color: var(--muted);
    font: 500 var(--fs-label) / 1.3 var(--font-ui);
  }
  .field :global(:is(input, textarea, .select-trigger)) {
    width: 100%;
    font-weight: 400;
  }
  textarea {
    resize: vertical;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  /* The file input covers its button, so a click, a drop and the keyboard all reach it. */
  .picker {
    position: relative;
    overflow: hidden;
    cursor: pointer;
  }
  .picker:focus-within {
    outline: 2px solid var(--focus-ring-color, var(--accent));
    outline-offset: 2px;
  }
  .picker input {
    position: absolute;
    inset: 0;
    width: 100%;
    opacity: 0;
    cursor: pointer;
  }
  p {
    margin: 0;
  }
  .chosen,
  .result {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    overflow-wrap: anywhere;
  }
  .error {
    color: var(--error);
  }
  .found {
    display: grid;
    gap: 6px;
    min-width: 0;
    padding-top: 14px;
    border-top: 1px solid var(--hairline);
  }
  h3 {
    margin: 0;
  }
  pre {
    max-height: 220px;
    margin: 0;
    overflow: auto;
    font: 400 var(--fs-label) / 1.6 var(--font-ui);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .match {
    display: grid;
    gap: 2px;
    padding: 6px 8px;
    border-radius: var(--r-item);
    background: none;
    font-size: var(--fs-label);
    text-align: left;
    overflow-wrap: anywhere;
  }
  .match:hover {
    background: var(--wash);
  }
  .match b {
    font-weight: 500;
  }
  .match span {
    color: var(--muted);
  }
</style>
