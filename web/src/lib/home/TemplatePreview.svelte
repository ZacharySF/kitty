<script lang="ts">
  import { HOME_WIDGETS } from "./layout";
  import { toneColor } from "./tones";
  import type { Template } from "./templates";

  /**
   * A template's home in miniature, drawn from its own arrangement: Rika's column on its side
   * (or none when Rika waits in the drawer) and the widgets by title, coloured as the template
   * colours them. A chat start draws its question, a field and its prompts instead. Decorative:
   * the card around it carries the name.
   */
  let { template }: { template: Template } = $props();
  const home = $derived(template.home);
  const titleOf = (id: string) => HOME_WIDGETS.find((widget) => widget.id === id)?.title ?? id;
  const columns = $derived(home.columns);
  const side = $derived(home.rika_side === "middle" && columns.length < 2 ? "left" : home.rika_side);
  /** Rika's track first, between or last; its width follows the template's share. */
  const tracks = $derived.by(() => {
    const rika = `${Math.round((home.rika || 0.3) * 100)}fr`;
    const widgets = columns.map(() => `${Math.round(((1 - (home.rika || 0.3)) / Math.max(1, columns.length)) * 100)}fr`);
    if (!home.panel) return columns.map(() => "1fr").join(" ");
    if (side === "left") return [rika, ...widgets].join(" ");
    if (side === "right") return [...widgets, rika].join(" ");
    return [widgets[0], rika, widgets[1]].join(" ");
  });
  const order = (index: number) => (side === "middle" && index === 1 ? 3 : side === "left" ? index + 2 : index + 1);
</script>

<div class="preview" aria-hidden="true" data-start={home.start}>
  {#if home.start === "chat"}
    <div class="chat">
      <span class="ask">{template.ask}</span>
      <span class="field"><i></i></span>
      <span class="prompts">{#each template.prompts as prompt (prompt)}<span>{prompt}</span>{/each}</span>
    </div>
  {:else}
    <div class="board" style:grid-template-columns={tracks}>
      {#if home.panel}
        <div class="rika" style:order={side === "left" ? 1 : side === "middle" ? 2 : 99}>
          <span class="name">Rika</span>
          <span class="line"></span><span class="line short"></span><span class="line"></span>
          <span class="field"></span>
        </div>
      {/if}
      {#each columns as column, index (index)}
        <div class="column" style:order={order(index)}>
          {#each column as widget (widget)}
            {@const tone = toneColor(home.tones, widget)}
            <span class="widget" class:toned={!!tone} style:--tone={tone}>{titleOf(widget)}</span>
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
  .chat {
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 0 10%;
  }
  .ask {
    color: var(--ink);
    font-family: var(--font-title);
    font-size: 12px;
    text-align: center;
  }
  .chat .field {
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
  .prompts {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 3px;
  }
  .prompts span {
    padding: 1px 5px;
    border-radius: 999px;
    border: 1px solid var(--hairline);
    white-space: nowrap;
  }
</style>
