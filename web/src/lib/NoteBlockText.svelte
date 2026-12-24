<script module lang="ts">
  /** GET /api/blocks/citations: one pinned citation ((id@seq)) checked against now. */
  export type Citation = {
    cite: string; id: string; cited_seq: number; seq: number; changed: boolean;
    status: "unchanged" | "changed" | "deleted" | "purged" | "compacted" | "unknown";
    then: { text: string; type: string } | null; now: { text: string; type: string } | null;
    diff: { op: "equal" | "delete" | "insert"; text: string }[];
  };
  /** Every pinned citation `id@seq` written in `text`. */
  export function pinnedCites(text: string): string[] {
    return Array.from(text.matchAll(/\(\(([0-9a-f-]{36})@([0-9]{1,18})\)\)/gi), (match) => `${match[1].toLowerCase()}@${match[2]}`);
  }
</script>
<script lang="ts">
  let { text, linksOnly = false, references = {}, citations = {}, onpage, ontopic, onreference, oncitation = () => {} }: {
    text: string;
    /** Only what can be opened, without the words between. */
    linksOnly?: boolean; references?: Record<string,string>; citations?: Record<string, Citation>; onpage:(title:string)=>void;
    ontopic:(kind:"page"|"tag",topic:string)=>void; onreference:(id:string)=>void; oncitation?:(citation: Citation)=>void;
  } = $props();
  const parts = $derived(Array.from(text.matchAll(/\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]|(?<![\p{L}\p{N}_#])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)|\(\(([0-9a-f-]{36})(?:@([0-9]{1,18}))?\)\)|\{\{embed:([0-9a-f-]{36})\}\}/giu)));
  // A pinned citation whose block changed after the cited moment says so.
  const changed = (id: string, seq: string | undefined) => (seq ? citations[`${id.toLowerCase()}@${seq}`] : undefined);
</script>
{#each parts as part,index}
  {#if !linksOnly}{text.slice(index ? parts[index-1].index! + parts[index-1][0].length : 0,part.index)}{/if}
  {#if part[1]}<button class="text-link" onclick={()=>onpage(part[1])}>{part[2]||part[1]}</button><button class="topic-link" aria-label={`Topic ${part[1]}`} onclick={()=>ontopic("page",part[1])}>↗</button>
  {:else if part[3]}<button class="text-link" onclick={()=>ontopic("tag",part[3])}>#{part[3]}</button>
  {:else}<button class:embed={!!part[6]} class="block-reference" title="Open citation contexts" onclick={()=>onreference((part[4]||part[6]).toLowerCase())}>{references[(part[4]||part[6]).toLowerCase()]??"[loading or unavailable block]"}</button>{#if part[4] && changed(part[4], part[5])?.changed}{@const citation = changed(part[4], part[5])!}<button class="source-changed" data-status={citation.status} title={`The cited block changed after seq ${citation.cited_seq} (now at ${citation.seq}): show what changed`} onclick={()=>oncitation(citation)}><span class="dot" aria-hidden="true"></span>{citation.status === "changed" ? "source changed since" : citation.status === "deleted" ? "source in Trash since" : "source removed since"}</button>{/if}{/if}
{/each}
{#if !linksOnly}{text.slice(parts.length ? parts[parts.length-1].index! + parts[parts.length-1][0].length : 0)}{/if}
<style>
  button { padding: 0; background: none; color: var(--accent); font: inherit; text-align: left; white-space: pre-wrap; overflow-wrap: anywhere; }
  button:hover { text-decoration: underline; text-underline-offset: 3px; }
  .topic-link { margin: 0 .3em; font-size: .7em; }
  .block-reference { border-bottom: 1px dashed var(--accent); color: inherit; }
  .embed { display: block; width: 100%; margin: 4px 0; padding: 8px 0; border: 1px solid var(--hairline); border-width: 1px 0; }
  /* A pinned citation's source moved on: a small mark in the warning colour, or the error's once it is gone. */
  .source-changed { --tone: var(--warning); display: inline-flex; align-items: center; gap: 5px; height: 20px; margin-left: .4em; padding: 0 7px; border: 1px solid color-mix(in srgb, var(--tone) 38%, transparent); border-radius: var(--r-chip); color: color-mix(in srgb, var(--tone) 62%, var(--ink)); font: 500 var(--fs-chrome) / 1 var(--font-ui); white-space: nowrap; vertical-align: .1em; }
  .source-changed:not([data-status="changed"]) { --tone: var(--error); }
  .dot { flex: none; width: 6px; height: 6px; border-radius: min(2px, var(--r-panel)); background: var(--tone); }
</style>
