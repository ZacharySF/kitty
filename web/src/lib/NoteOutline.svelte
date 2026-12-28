<script module lang="ts">
  /** GET /api/notes/pages/:id/blocks: the page's outline with live references and citation counts. */
  export type BlocksResult = {
    revision: number;
    blocks: { id: string; parent_id: string | null; text: string; type: string }[];
    references: Record<string, string>;
    citation_counts: Record<string, number>;
  };
  /** GET /api/blocks/citations: one pinned citation ((id@seq)) checked against now. */
  type Citation = {
    cite: string; id: string; cited_seq: number; seq: number; changed: boolean;
    status: "unchanged" | "changed" | "deleted" | "purged" | "compacted" | "unknown";
    then: { text: string; type: string } | null; now: { text: string; type: string } | null;
    diff: { op: "equal" | "delete" | "insert"; text: string }[];
  };
  const since = (status: Citation["status"]) => (status === "changed" ? "Source changed since cited" : status === "deleted" ? "Source in Trash since cited" : "Source removed since cited");
</script>
<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import { api } from "./api";
  import Icon from "./Icon.svelte";
  import BlockEditor, { type OutlineBlock, type PageRef } from "./BlockEditor.svelte";
  import { readable, refsOf, type Ref } from "./blockText";
  import { onBlockChange } from "./live";
  import TagPage from "./TagPage.svelte";
  import MirrorPane from "./MirrorPane.svelte";
  import { createTag, findTag } from "./tags";
  import type { BlockData } from "./blockDoc";
  import { quoteSpecs, type Mirror } from "./mirror";

  // A note page's writing view: rika!'s block editor plus Notes' reference tools
  // (live ((references)), citation contexts, [[page]] and #tag topics, tag pages, unlinked mentions).
  let {
    pageId, pages, references, counts, focusBlock = "", mirror = false, outline = false, head,
    onpage, onopen, onopenpage, oncreatepage, onrevision, onerror, onclosemirror = () => {}, onblocks,
  }: {
    pageId: number;
    pages: { id: number; title: string }[];
    references: Record<string, string>;
    counts: Record<string, number>;
    focusBlock?: string;
    /** Show the mirrored browser tab beside the page. */
    mirror?: boolean;
    /** Show the page's headings beside it. */
    outline?: boolean;
    /** The page's title and what stands under it, at the top of the writing column. */
    head?: Snippet;
    onpage: (title: string) => void;
    onopen: (id: number, blockId?: string) => void;
    onopenpage: (pageBlockId: string) => void;
    oncreatepage: () => Promise<{ page: string; title: string } | null>;
    onrevision: (from: number, to: number, own: boolean) => void;
    onerror: (message: string) => void;
    onclosemirror?: () => void;
    /** The page's text-flow blocks after every change (find in page, the word count). */
    onblocks?: (blocks: OutlineBlock[]) => void;
  } = $props();

  /** The page's headings, each opening at its block. */
  let headings = $state.raw<{ id: string; label: string; level: number }[]>([]);
  let revealed = $state("");
  const focused = $derived(revealed || focusBlock);
  $effect(() => { void focusBlock; revealed = ""; });
  let editor = $state<ReturnType<typeof BlockEditor>>();
  type CitationContext = { id: string; page_id: number | null; title: string; text: string; count: number; contexts: { id: string; page_id: number; title: string; text: string; parent_text?: string }[]; next_offset: number | null };
  type TagContext = { topic: string; blocks: { id: string; page_id: number; title: string; text: string }[]; count: number; next_offset: number | null };
  type Mention = { block_id: string; page_id: number; title: string; text: string };
  let context = $state<CitationContext | null>(null);
  /** What carries a tag that is only written in text; one with keywords has its own page (`tagId`). */
  let tagged = $state<TagContext | null>(null);
  let mentions = $state<Mention[]>([]);
  let mentionsMore = $state(false);
  let error = $state("");
  /** The tag whose page is open in the side panel (a chip or a #tag with a tag record was clicked). */
  let tagId = $state<string | null>(null);
  /** Pinned citations ((id@seq)) on this page, checked against now (GET /api/blocks/citations). */
  let pinned = $state<Record<string, Citation>>({});
  /** The changed source whose diff is open in the side panel. */
  let source = $state<Citation | null>(null);
  let cites: string[] = [];
  let citeTimer: ReturnType<typeof setTimeout> | undefined;

  export function flush(): Promise<void> { return editor?.flush() ?? Promise.resolve(); }
  export function focusStart() { editor?.focusStart(); }
  export function pending(): boolean { return editor?.pending() ?? false; }
  export function exclusive(write: () => Promise<number | null>): Promise<void> { return editor ? editor.exclusive(write) : write().then(() => undefined); }
  export function moveToPage(ids: string[], page: PageRef): Promise<boolean> { return editor?.moveToPage(ids, page) ?? Promise.resolve(false); }

  // References and counts refresh after every change to this page; mentions follow them.
  let mentionTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    void references;
    void counts;
    const id = pageId;
    clearTimeout(mentionTimer);
    mentionTimer = setTimeout(() => {
      api<{ mentions: Mention[]; truncated: boolean }>(`/notes/pages/${id}/mentions`).then((result) => { if (id === pageId) { mentions = result.mentions.slice(0, 100); mentionsMore = result.truncated || result.mentions.length > 100; } }).catch(() => {});
    }, 300);
    return () => clearTimeout(mentionTimer);
  });

  // A cited block may change on any page, so pinned citations are checked again after every change.
  function checkCitations() {
    clearTimeout(citeTimer);
    citeTimer = setTimeout(async () => {
      const wanted = cites.slice(0, 50);
      if (!wanted.length) { pinned = {}; return; }
      try {
        const result = await api<{ citations: Citation[] }>(`/blocks/citations?cites=${wanted.map(encodeURIComponent).join(",")}`);
        pinned = Object.fromEntries(result.citations.map((item) => [`${item.id}@${item.cited_seq}`, item]));
      } catch { /* Citations stay unmarked; the block text is unaffected. */ }
    }, 400);
  }
  function blocksChanged(list: OutlineBlock[]) {
    onblocks?.(list);
    headings = list.filter((block) => block.type.startsWith("heading_") && block.text.trim())
      .map((block) => ({ id: block.id, label: readable(block.text).replace(/[`*]/g, "").trim(), level: Number(block.type.slice(-1)) }));
    const found = [...new Set(list.flatMap((block) => refsOf(block.text)).filter((ref) => ref.seq).map((ref) => `${ref.target}@${ref.seq}`))];
    if (found.join() !== cites.join()) { cites = found; checkCitations(); }
  }
  $effect(() => {
    const stop = onBlockChange(() => { if (cites.length) checkCitations(); });
    return () => { clearTimeout(citeTimer); stop(); };
  });
  async function jump(id: string) { revealed = ""; await tick(); revealed = id; }
  const panelOpen = $derived(Boolean(context || tagged || tagId || source));
  function closePanel() { context = null; tagged = null; tagId = null; source = null; }

  /** A pinned citation whose block changed, or went, after the cited moment. */
  const outdated = (ref: Ref) => { const citation = ref.seq ? pinned[`${ref.target}@${ref.seq}`] : undefined; return citation?.changed ? citation : undefined; };
  /** What a line links to; a cited block reads as its own words. Code has none: its `#` and brackets are code. */
  function refs(block: BlockData): Ref[] {
    if (block.type === "code") return [];
    return refsOf(block.text).map((ref) => {
      if (ref.kind === "page" || ref.kind === "tag") return ref;
      const status = outdated(ref)?.status;
      return { ...ref, shown: references[ref.target] ?? "…", ...(status ? { state: status, title: since(status) } : {}) };
    });
  }
  function openRef(ref: Ref) {
    if (ref.kind === "page") return onpage(ref.target);
    if (ref.kind === "tag") return void showTag(ref.target);
    const changed = outdated(ref);
    if (!changed) return void citations(ref.target);
    closePanel();
    source = changed;
  }
  async function citations(id: string) { try { const found = await api<CitationContext>(`/notes/blocks/${id}/contexts`); closePanel(); context = found; error = ""; } catch (cause) { error = (cause as Error).message; } }
  async function showTag(name: string) {
    try {
      const { id } = await findTag(name);
      if (id) return openTag(id);
      const found = await api<TagContext>(`/notes/topics?kind=tag&topic=${encodeURIComponent(name)}`);
      closePanel(); tagged = found; error = "";
    } catch (cause) { error = (cause as Error).message; }
  }
  function openTag(id: string) { closePanel(); tagId = id; error = ""; }
  async function makeTag(name: string) {
    try { openTag((await createTag({ name })).id); }
    catch (cause) { error = (cause as Error).message; }
  }
  async function moreContexts() {
    const current = context;
    if (!current || current.next_offset === null) return;
    try { const result = await api<CitationContext>(`/notes/blocks/${current.id}/contexts?offset=${current.next_offset}`); if (context === current) context = { ...result, contexts: [...current.contexts, ...result.contexts] }; }
    catch (cause) { error = (cause as Error).message; }
  }
  async function moreTagged() {
    const current = tagged;
    if (!current || current.next_offset === null) return;
    try { const result = await api<TagContext>(`/notes/topics?kind=tag&topic=${encodeURIComponent(current.topic)}&offset=${current.next_offset}`); if (tagged === current) tagged = { ...result, blocks: [...current.blocks, ...result.blocks] }; }
    catch (cause) { error = (cause as Error).message; }
  }
  async function copyReference(value: string) {
    try { await navigator.clipboard.writeText(value); }
    catch { error = `Copy this reference: ${value}`; }
  }
  /** Wrap the first unlinked mention of `title` in a block as [[title]]. */
  function link(mention: Mention) {
    const escaped = mention.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`(^|[^\\p{L}\\p{N}_])(${escaped})(?=$|[^\\p{L}\\p{N}_])`, "iu");
    void editor?.replaceText(mention.block_id, (text) => {
      let offset = 0;
      for (const part of text.split(/(\[\[[^\]]*\]\])/g)) {
        const match = part.startsWith("[[") ? null : pattern.exec(part);
        if (match) {
          const start = offset + match.index + match[1].length;
          return { start, end: start + match[2].length, text: `[[${match[2]}]]` };
        }
        offset += part.length;
      }
      return null;
    });
  }
  /** A passage quoted from the Mirror pane becomes a callout and quote in this page. */
  function quoteMirror(passage: string, source: Mirror) {
    if (!editor?.insertQuote(quoteSpecs({ passage, title: source.title, url: source.url, at: new Date() })))
      error = "The page is still loading; quote again in a moment.";
  }
</script>

{#snippet extras(block: BlockData)}
  {@const count = counts[block.id]}
  {#if count}{@const said = `${count} ${count === 1 ? "citation" : "citations"}`}<button class="citations" aria-label={said} title={said} onclick={() => void citations(block.id)}>{count}</button>{/if}
{/snippet}

<div class="text-note">
  <div class="page-scroll" data-sheet>
    <div class="sheet">
      {#if outline && headings.length > 3 && !panelOpen && !mirror}
        <nav class="toc" aria-label="On this page">
          {#each headings as heading (heading.id)}<button style:--level={heading.level - 1} aria-current={focused === heading.id ? "true" : undefined} title={heading.label} onclick={() => void jump(heading.id)}>{heading.label}</button>{/each}
        </nav>
      {/if}
      <article aria-label="Text note outline">
        {@render head?.()}
        {#if error}<p class="error" role="alert">{error}</p>{/if}
        <BlockEditor bind:this={editor} target={{ type: "page", number: pageId }} label="Text note blocks"
          pages={pages.filter((page) => page.id !== pageId).map((page) => ({ number: page.id, title: page.title }))}
          focusBlock={focused} {refs} onref={openRef} {extras} {onrevision} {onerror} {onopenpage} {oncreatepage} onblocks={blocksChanged} ontag={openTag}
          actions={(block) => [
            { label: "Copy reference", onselect: () => void copyReference(`((${block.id}))`) },
            { label: "Copy embed", onselect: () => void copyReference(`{{embed:${block.id}}}`) },
            { label: "Citations", onselect: () => void citations(block.id) },
          ]} />
        {#if mentions.length}
          <section class="mentions" aria-label="Unlinked mentions"><h3>Unlinked mentions</h3>
            {#each mentions as mention (`${mention.block_id}:${mention.page_id}`)}
              <div class="mention"><span>{readable(mention.text).slice(0, 160)}</span><button class="text-button" aria-label={`Link ${mention.title}`} onclick={() => link(mention)}>Link “{mention.title}”</button></div>
            {/each}
            {#if mentionsMore}<p class="muted">Link some to see the rest.</p>{/if}
          </section>
        {/if}
      </article>
    </div>
  </div>
  {#if panelOpen}
    <aside class="side" aria-label="Reference contexts">
      <button class="icon-button close" aria-label="Close" title="Close" onclick={closePanel}><Icon name="close" size={14} /></button>
      {#if tagId}
        <TagPage {tagId} onopen={(page, block) => onopen(page, block)} />
      {:else if context}
        <h3>{context.count === 1 ? "1 citation" : `${context.count} citations`}</h3>
        {#if context.page_id}<button class="context" onclick={() => context?.page_id && onopen(context.page_id, context.id)}><strong>{context.title}</strong><span>{readable(context.text)}</span></button>{:else}<p class="context">{readable(context.text)}</p>{/if}
        {#each context.contexts as item (item.id)}
          <button class="context" onclick={() => onopen(item.page_id, item.id)}>
            <strong>{item.title}</strong>{#if item.parent_text}<small>{readable(item.parent_text)}</small>{/if}<span>{readable(item.text)}</span>
          </button>
        {/each}
        {#if context.next_offset !== null}<button class="text-button" onclick={() => void moreContexts()}>Show more</button>{/if}
      {:else if tagged}
        <h3>#{tagged.topic}</h3>
        {#each tagged.blocks as item (item.id)}<button class="context" onclick={() => onopen(item.page_id, item.id)}><strong>{item.title}</strong><span>{readable(item.text)}</span></button>{/each}
        {#if tagged.next_offset !== null}<button class="text-button" onclick={() => void moreTagged()}>Show more</button>{/if}
        <button class="button" onclick={() => tagged && void makeTag(tagged.topic)}>Make it a tag with keywords</button>
      {:else if source}
        <section class="source" aria-label="Source changed since" data-status={source.status}>
          <h3><span class="dot" aria-hidden="true"></span>{since(source.status)}</h3>
          <p class="diff" aria-label="What changed">{#each source.diff as part, at (at)}{#if part.op === "equal"}<span>{part.text}</span>{:else if part.op === "delete"}<del>{part.text}</del>{:else}<ins>{part.text}</ins>{/if}{/each}</p>
          <button class="text-button" onclick={() => source && void citations(source.id)}>Show its citations</button>
        </section>
      {/if}
    </aside>
  {/if}
  {#if mirror}<MirrorPane onquote={quoteMirror} onclose={onclosemirror} />{/if}
</div>

<style>
  .text-note { position: relative; display: flex; height: 100%; min-width: 0; }
  .page-scroll { min-width: 0; container-type: inline-size; }
  /* The writing column stands in the middle; the headings take the room at its right. */
  .sheet { --gutter: 44px; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 652px) minmax(0, 1fr); padding: 34px 0 96px; }
  article { grid-area: 1 / 2; min-width: 0; }
  .toc { grid-area: 1 / 3; position: sticky; top: 34px; align-self: start; display: grid; gap: 1px; max-height: calc(100cqh - 68px); margin: 4px 14px 0 26px; overflow: auto; }
  .toc button { min-width: 0; padding: 5px 8px 5px calc(8px + var(--level) * 12px); overflow: hidden; border-radius: var(--r-item); background: none; color: var(--subtle); font: 400 var(--fs-label) / 1.4 var(--font-ui); text-align: left; text-overflow: ellipsis; white-space: nowrap; }
  .toc button:is(:hover, [aria-current="true"]) { background: var(--wash); color: var(--ink); }
  @container (max-width: 760px) {
    .sheet { --gutter: 30px; grid-template-columns: var(--gutter) minmax(0, 1fr) 18px; padding-block: 24px 72px; }
  }
  /* The block editor's handles hang in the margin, so the writing lines up with the title. */
  article > :global(.block-editor) { margin-left: calc(-1 * var(--gutter)); }
  .error { color: var(--error); }
  /* How often a line is cited, in the margin at its end. */
  .citations { position: absolute; top: 9px; left: calc(100% + 4px); min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--wash); color: var(--muted); font-size: 11px; line-height: 18px; font-variant-numeric: tabular-nums; }
  .citations:hover { color: var(--ink); }
  @container (max-width: 760px) { .citations { left: 100%; padding: 0; background: none; } }
  .mentions { margin-top: 48px; border-top: 1px solid var(--hairline); }
  .mentions h3 { margin: 14px 0 4px; color: var(--muted); font-size: var(--fs-label); }
  .mention { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 40px; border-bottom: 1px solid var(--hairline); color: var(--muted); }
  .mention span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mention .text-button { flex: none; max-width: 50%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  .side { position: relative; flex: none; width: 320px; padding: 18px; overflow: auto; border-left: 1px solid var(--hairline); }
  .side .close { position: absolute; top: 12px; right: 10px; }
  .side h3 { margin: 0 32px 10px 0; font-size: var(--fs-heading); overflow-wrap: anywhere; }
  .context { display: grid; gap: 4px; width: 100%; margin: 0; padding: 10px 0; border-bottom: 1px solid var(--hairline); background: none; color: var(--muted); font: 400 var(--fs-control) / 1.5 var(--font-ui); text-align: left; white-space: pre-wrap; overflow-wrap: anywhere; }
  .context strong { color: var(--ink); font-weight: 500; }
  .context small { color: var(--subtle); font-size: var(--fs-label); }
  button.context:hover { color: var(--ink); }
  .side > :is(.text-button, .button) { margin-top: 12px; }
  .source h3 { display: flex; align-items: center; gap: 8px; }
  .source .dot { flex: none; width: 6px; height: 6px; border-radius: min(2px, var(--r-panel)); background: var(--warning); }
  .source:not([data-status="changed"]) .dot { background: var(--error); }
  /* The word diff reads as running text: removed words struck through, added ones on their own wash. */
  .diff { margin: 0 0 8px; padding: 10px 0; border-block: 1px solid var(--hairline); line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere; }
  del, ins { padding: 1px 2px; border-radius: 3px; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
  del { background: color-mix(in srgb, var(--error) 12%, transparent); color: color-mix(in srgb, var(--error) 62%, var(--ink)); text-decoration: line-through; }
  ins { background: color-mix(in srgb, var(--success) 14%, transparent); color: color-mix(in srgb, var(--success) 62%, var(--ink)); text-decoration: none; }
  @media (max-width: 760px) { .side { position: absolute; inset: 0; z-index: 4; width: auto; border-left: 0; background: var(--solid-panel); } }
</style>
