<script lang="ts">
  import RikaMark from "../../lib/rika/RikaMark.svelte";

  /**
   * RikaInput's look without its store: the mark, the words (or the placeholder) and the
   * model and thinking chips. `hero` is the large field of a chat start.
   */
  let { text = "", placeholder = "Ask Rika…", chips = true, hero = false, wrap = false }: {
    text?: string;
    placeholder?: string;
    chips?: boolean;
    hero?: boolean;
    /** The chips on a line of their own at the field's foot (a narrow field). */
    wrap?: boolean;
  } = $props();
</script>

<div class="rika-field" class:hero class:wrap>
  <RikaMark size={hero ? 20 : 16} />
  <span class="words" class:empty={!text}>{text || placeholder}{#if text}<i class="caret"></i>{/if}</span>
  {#if chips}
    <span class="chips">
      <span class="chip"><span class="k">Model</span> Auto</span>
      <span class="chip"><span class="k">Thinking</span> Off</span>
    </span>
  {/if}
  {#if hero}<span class="send" aria-hidden="true"><svg viewBox="0 0 16 16" width="14" height="14"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg></span>{/if}
</div>

<style>
  .rika-field {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    height: 44px;
    padding: 0 6px 0 14px;
    border: 1px solid var(--hairline);
    border-radius: 14px;
    background: color-mix(in srgb, var(--solid-inset, var(--canvas)) 45%, transparent);
  }
  .rika-field.wrap {
    flex-wrap: wrap;
    height: auto;
    padding: 0 6px 6px 14px;
  }
  .wrap .words {
    flex-basis: calc(100% - 26px);
    height: 42px;
  }
  .wrap .chips {
    margin-left: auto;
  }
  .hero {
    height: 60px;
    padding: 0 10px 0 18px;
    border-color: var(--border);
    border-radius: 16px;
    background: color-mix(in srgb, var(--solid-inset, var(--canvas)) 70%, transparent);
    box-shadow: 0 10px 40px color-mix(in srgb, var(--shadow-tint) 18%, transparent);
  }
  .words {
    flex: 1;
    display: flex;
    align-items: center;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    color: var(--ink);
    font-size: 13.5px;
  }
  .hero .words {
    font-size: 17px;
  }
  .words.empty {
    color: var(--muted);
  }
  .caret {
    width: 1.5px;
    height: 1.2em;
    margin-left: 1px;
    background: var(--ink);
  }
  .chips {
    flex: none;
    display: flex;
    gap: 4px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 30px;
    padding: 0 10px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--ink) 6%, transparent);
    color: var(--muted);
    font-size: 12px;
  }
  .k {
    color: var(--subtle);
  }
  .send {
    flex: none;
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    border-radius: 11px;
    background: var(--ink);
    color: var(--solid-void, var(--canvas));
  }
</style>
