<script lang="ts">
  /** What the glass bends: three soft bands of light across a dark field, still and nearly colourless. */
</script>

<div class="light"></div>

<style>
  .light {
    position: absolute;
    inset: 0;
    background:
      linear-gradient(122deg, transparent 20%, rgb(178 200 236 / 0.17) 29%, rgb(226 234 246 / 0.24) 31.5%, transparent 33%),
      linear-gradient(118deg, transparent 46%, rgb(196 210 232 / 0.13) 57%, rgb(226 234 246 / 0.2) 59%, transparent 61.5%),
      linear-gradient(126deg, transparent 72%, rgb(160 184 224 / 0.16) 84%, rgb(226 234 246 / 0.21) 86.5%, transparent 88%),
      radial-gradient(60vmax 46vmax at 14% 6%, rgb(255 255 255 / 0.06), transparent 70%);
  }
  :global(:root[data-window="transparent"]) .light {
    opacity: 0.4;
  }
</style>
