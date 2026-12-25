<script lang="ts">
  /** Rika's mark: a hairline ring around a solid core, in the theme's accent. While she works or listens an arc travels round the ring. */
  let { size = 18, active = false }: { size?: number; active?: boolean } = $props();
</script>

<span class="rika-mark" class:active style:--size={`${size}px`} aria-hidden="true"><span class="ring"></span><span class="core"></span></span>

<style>
  .rika-mark {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: var(--size);
    height: var(--size);
    color: var(--accent);
  }
  .ring,
  .core {
    grid-area: 1 / 1;
    border-radius: 50%;
  }
  .ring {
    width: 100%;
    height: 100%;
    border: max(1px, calc(var(--size) * 0.08)) solid color-mix(in srgb, currentColor 55%, transparent);
  }
  .core {
    width: 42%;
    height: 42%;
    background: currentColor;
  }
  .active .ring {
    border-color: color-mix(in srgb, currentColor 22%, transparent);
    border-top-color: currentColor;
    animation: rika-mark-turn calc(var(--motion-ms, 160ms) * 7) linear infinite;
  }
  @keyframes rika-mark-turn {
    to {
      rotate: 1turn;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .active .ring {
      animation: none;
    }
  }
  :global(:root[data-motion="reduced"]) .active .ring {
    animation: none;
  }
</style>
