<script lang="ts">
  import Head from "../pipeline/Head.svelte";

  /** A session look with no session read yet, in home's edit mode: its title, and when it will show. */
  let { id }: { id: string } = $props();
</script>

<section class="home-widget idle" aria-labelledby={id}>
  <Head {id} title="Agent session" icon="pulse">
    {#snippet meta()}Shows once usage is on{/snippet}
  </Head>
</section>

<style>
  .idle {
    position: relative;
    min-width: 0;
    color: var(--tile-ink);
  }
</style>
