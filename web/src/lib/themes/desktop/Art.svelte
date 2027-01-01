<script lang="ts">
  import { apiFetch } from "../../api";
  import { desktop } from "../desktopLook.svelte";

  /**
   * The wallpaper with the terminal's ground over it, for a browser tab. In the app's own window the desktop itself is
   * behind: only how much of the ground lies over it is told (desktop.css). The picture is placed as on the screen, behind
   * a window in its middle.
   */
  const own = document.documentElement.dataset.window === "transparent";
  let picture = $state("");

  $effect(() => {
    const share = desktop.look?.opacity;
    if (share !== undefined) document.documentElement.style.setProperty("--desk-fill", `${Math.round(share * 100)}%`);
    return () => document.documentElement.style.removeProperty("--desk-fill");
  });
  $effect(() => {
    if (own || !desktop.look?.wallpaper) return;
    let gone = false, url = "";
    void apiFetch("/looks/wallpaper").then(async (answer) => {
      if (!answer.ok) return;
      url = URL.createObjectURL(await answer.blob());
      const image = new Image();
      image.src = url;
      await image.decode();
      if (!gone) picture = url;
    }).catch(() => { /* The ground stays without a picture. */ });
    return () => { gone = true; if (url) setTimeout(() => URL.revokeObjectURL(url), 1000); };
  });
</script>

{#if !own}
  <div class="screen" style:width={`${screen.width}px`} style:height={`${screen.height}px`} style:background-image={picture ? `url(${picture})` : undefined}></div>
  <div class="ground"></div>
{/if}

<style>
  .screen {
    position: absolute;
    top: 50%;
    left: 50%;
    min-width: 100%;
    min-height: 100%;
    background: center / cover no-repeat;
    translate: -50% -50%;
  }
  .ground {
    position: absolute;
    inset: 0;
    background: var(--solid-void);
    opacity: var(--desk-fill, 78%);
  }
</style>
