<!-- Kitty's nebula: two drifts of dust in the theme's card colours, drawn with the app's own dither and still. -->
<div class="dust"></div>

<style>
  .dust {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(44vmax 30vmax at 88% 4%, var(--tile-4), color-mix(in srgb, var(--tile-1) 40%, transparent) 42%, transparent 72%),
      radial-gradient(40vmax 26vmax at 34% 100%, var(--tile-2), color-mix(in srgb, var(--tile-3) 34%, transparent) 40%, transparent 72%);
    mask: var(--dither-grain);
    opacity: 0.2;
  }
</style>
