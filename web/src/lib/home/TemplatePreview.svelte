<script lang="ts">
  import { HOME_WIDGETS } from "./layout";
  import { toneColor } from "./tones";
  import type { Template } from "./templates";

  /**
   * A template's home in miniature, drawn from its own arrangement: Rika's column on its side,
   * a band across the top, a small window floating at the top right (or none when Rika waits
   * in the drawer) and the widgets by title, coloured as the template colours them. A chat
   * start draws its whole question, a field and as many prompts as fit instead. `plain` draws
   * the same shapes without words, every widget coloured. Decorative: the card around it
   * carries the name.
   */
  let { template, plain = false }: { template: Template; plain?: boolean } = $props();
  const home = $derived(template.home);
  const titleOf = (id: string) => HOME_WIDGETS.find((widget) => widget.id === id)?.title ?? id;
  const columns = $derived(home.columns);
  const side = $derived(home.rika_side === "middle" && columns.length < 2 ? "left" : home.rika_side);
  /** Rika's track first, between or last; its width follows the template's share. On top or floating Rika takes no column. */
  const tracks = $derived.by(() => {
    const rika = `${Math.round((home.rika || 0.3) * 100)}fr`;
    const widgets = columns.map(() => `${Math.round(((1 - (home.rika || 0.3)) / Math.max(1, columns.length)) * 100)}fr`);
    if (!home.panel || side === "top" || side === "floating") return columns.map(() => "1fr").join(" ");
    if (side === "left") return [rika, ...widgets].join(" ");
    if (side === "right") return [...widgets, rika].join(" ");
    return [widgets[0], rika, widgets[1]].join(" ");
  });
  const order = (index: number) => (side === "middle" && index === 1 ? 3 : side === "left" ? index + 2 : index + 1);
</script>

<div class="preview" class:plain aria-hidden="true" data-start={home.start} data-side={home.panel ? side : "drawer"}>
  {#if home.start === "chat"}
    <div class="chat">
      {#if plain}<span class="ask-bar"></span>{:else}<span class="ask">{template.ask}</span>{/if}
      <span class="field"><i></i></span>
      <span class="prompts">{#each template.prompts as prompt (prompt)}<span class="prompt"><span>{plain ? "" : prompt}</span></span>{/each}</span>
    </div>
  {:else}
    <div class="board" class:top={home.panel && side === "top"} class:floating={home.panel && side === "floating"} style:grid-template-columns={tracks}>
      {#if home.panel}
        <div class="rika" style:order={side === "top" ? 0 : side === "left" ? 1 : side === "middle" ? 2 : 99}>
          {#if !plain}<span class="name">Rika</span>{/if}
          <span class="line"></span><span class="line short"></span><span class="line"></span>
          <span class="field"></span>
        </div>
      {/if}
      {#each columns as column, index (index)}
        <div class="column" style:order={order(index)}>
          {#each column as widget, row (widget)}
            {@const tone = toneColor(home.tones, widget) ?? (plain ? `var(--c${((index * 3 + row) % 6) + 1})` : undefined)}
            <span class="widget" class:toned={!!tone} style:--tone={tone}>{#if !plain}{titleOf(widget)}{/if}</span>
          {/each}
        </div>
      {/each}
    </div>
  {/if}
</div>

<style>
  .preview {
    aspect-ratio: 16 / 10;
    padding: 6px;
    overflow: hidden;
    border-radius: var(--r-item);
    background: var(--canvas);
    border: 1px solid var(--hairline);
    font-size: 9px;
    line-height: 1.2;
    color: var(--muted);
  }
  .board {
    display: grid;
    gap: 4px;
    height: 100%;
  }
  /* On top: a band across home above the columns; floating: a small window over them. */
  .board.top {
    grid-template-rows: 30% minmax(0, 1fr);
  }
  .board.top .rika {
    grid-column: 1 / -1;
  }
  .board.floating {
    position: relative;
  }
  .board.floating .rika {
    position: absolute;
    top: 6%;
    right: 4%;
    z-index: 1;
    width: 34%;
    height: 52%;
    box-shadow: var(--overlay-shadow);
  }
  .rika,
  .column {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }
  .rika {
    padding: 4px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--accent) 14%, var(--surface));
    border: 1px solid color-mix(in srgb, var(--accent) 40%, transparent);
  }
  .name {
    color: var(--ink);
    font-weight: 600;
  }
  .line {
    height: 3px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--ink) 22%, transparent);
  }
  .line.short {
    width: 60%;
  }
  .rika .field {
    margin-top: auto;
    height: 9px;
    border-radius: 999px;
    border: 1px solid var(--border);
  }
  .widget {
    flex: 1 1 0;
    min-height: 0;
    max-height: 44px;
    padding: 3px 4px;
    overflow: hidden;
    border-radius: 4px;
    background: var(--surface);
    border: 1px solid var(--hairline);
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .widget.toned {
    background: color-mix(in srgb, var(--tone) 26%, var(--surface));
    border-color: color-mix(in srgb, var(--tone) 50%, transparent);
    color: var(--ink);
  }
  /* The question always shows whole (up to two lines, sized to the card); the prompts give way below it. */
  .chat {
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: safe center;
    gap: 5px;
    padding: 2px 8%;
    overflow: hidden;
    container-type: inline-size;
  }
  .ask {
    flex: none;
    max-width: 100%;
    color: var(--ink);
    font-family: var(--font-title);
    font-size: clamp(10px, 7.5cqi, 18px);
    line-height: 1.15;
    text-align: center;
    overflow-wrap: anywhere;
  }
  .chat .field {
    flex: none;
    width: 100%;
    height: 14px;
    display: flex;
    justify-content: flex-end;
    align-items: center;
    padding: 2px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--surface);
  }
  .chat .field i {
    width: 9px;
    height: 9px;
    border-radius: 3px;
    background: var(--accent);
  }
  /* One prompt a row; the rows that do not fit wrap into a second column out of sight, so a small card shows fewer prompts, each whole. */
  .prompts {
    flex: 0 1 auto;
    min-height: 0;
    width: 100%;
    display: flex;
    flex-direction: column;
    flex-wrap: wrap;
    align-content: flex-start;
    gap: 3px 0;
    overflow: hidden;
  }
  .prompt {
    flex: none;
    width: 100%;
    display: flex;
    justify-content: center;
  }
  .prompt > span {
    max-width: 100%;
    padding: 1px 5px;
    overflow: hidden;
    border-radius: 999px;
    border: 1px solid var(--hairline);
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  /* Plain: the question as a bar and the prompts as empty pills. */
  .ask-bar {
    width: 60%;
    height: 6px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--ink) 40%, transparent);
  }
  .plain .prompt > span {
    width: 40%;
    height: 8px;
  }
</style>
