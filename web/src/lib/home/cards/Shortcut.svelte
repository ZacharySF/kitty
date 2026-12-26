<script lang="ts">
  import Icon from "../../Icon.svelte";

  /** One press to a page of the app, or to a site. */
  let { icon, label, href }: { icon: string; label: string; href: string } = $props();
  const away = $derived(!href.startsWith("#"));
</script>

<a class="pane" {href} target={away ? "_blank" : undefined} rel={away ? "noopener noreferrer" : undefined}><Icon name={icon} size={18} /><span>{label}</span></a>

<style>
  a {
    display: flex;
    align-items: center;
    gap: 12px;
    height: var(--piece-height, auto);
    min-height: 56px;
    padding: 0 18px;
    color: var(--ink);
    font-weight: 500;
    text-decoration: none;
  }
  a:hover {
    background-image: linear-gradient(var(--wash), var(--wash));
  }
  a > :global(svg) {
    flex: none;
  }
  span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
