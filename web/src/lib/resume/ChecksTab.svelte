<script lang="ts">
  import { ask } from "./api";
  import type { Desk } from "./desk.svelte";
  import { brief, count } from "./parts";
  import type { Finding, Read } from "./types";

  /** What is wrong with a resume, worst first, and what an application form reads from its PDF. */
  let { desk }: { desk: Desk } = $props();
  let read = $state.raw<Read | null>(null);
  $effect(() => {
    const { id } = desk;
    void desk.drawn?.page.mark; // the finished page is what a form reads
    let old = false;
    const timer = setTimeout(() => ask<Read>("reads", { id }).then((found) => { if (!old) read = found; }, (error) => { if (!old) desk.warn(error); }), 400);
    return () => {
      old = true;
      clearTimeout(timer);
    };
  });
  const [errors, warnings, notes] = $derived(["error", "warn", "info"].map((level) => desk.found.filter((one) => one.level === level)));
  /** What is printed at the top and does not reach a form. */
  const unread = $derived.by(() => {
    const doc = desk.doc;
    if (!read || !doc) return [];
    const printed = { name: Boolean(doc.name), email: doc.contact.some((one) => one.text.includes("@")), phone: doc.contact.some((one) => one.text.replace(/\D/g, "").length >= 10 && !/[/.]\w/.test(one.text)) };
    return (["name", "email", "phone"] as const).filter((field) => printed[field] && !read!.fields[field]);
  });
</script>

{#snippet rows(found: Finding[])}
  <ul>
    {#each found as one, i (i)}
      <li>{#if one.key}<button type="button" class="where" onclick={() => desk.selectKey(one.key!)}>{one.where}</button>{:else}<span class="where whole">Whole page</span>{/if}<p title={one.message}>{brief(one)}</p></li>
    {/each}
  </ul>
{/snippet}

<div class="checks">
  {#if !errors.length && !warnings.length && !unread.length}<p>Nothing to fix.</p>{/if}
  {#if errors.length}<h2>Fix</h2>{@render rows(errors)}{/if}
  {#if warnings.length}<h2>Worth a look</h2>{@render rows(warnings)}{/if}
  {#if unread.length}<p class="unread">A form cannot read your {unread.join(" or ")}.</p>{/if}
  {#if notes.length}<details><summary>{count(notes.length, "minor note")}</summary>{@render rows(notes)}</details>{/if}
  {#if read}<details><summary>Text an application form sees</summary><pre>{read.text}</pre></details>{/if}
</div>

<style>
  .checks {
    display: grid;
    gap: 6px;
    padding: 18px 20px 48px;
  }
  h2 {
    margin: 12px 0 2px;
    font-size: calc(var(--fs-control) + 4px);
    font-weight: 650;
  }
  h2:first-child {
    margin-top: 0;
  }
  ul {
    display: grid;
    gap: 14px;
    margin: 0;
    padding: 4px 0 8px;
    list-style: none;
  }
  p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .where {
    padding: 0;
    background: none;
    color: var(--ink);
    font-weight: 600;
    text-align: start;
  }
  button.where:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .unread {
    color: var(--warning);
  }
  summary {
    font-size: var(--fs-control);
  }
  pre {
    max-height: 340px;
    margin: 4px 0 0;
    padding: 14px 16px;
    overflow: auto;
    border-radius: var(--r-card);
    background: color-mix(in srgb, var(--ink) 4.5%, transparent);
    font-size: 12px;
    line-height: 1.5;
    white-space: pre-wrap;
  }
</style>
