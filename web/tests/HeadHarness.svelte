<!-- Browser fixture for tests/controls.browser.test.mjs: the app's page header over two pages that take turns. -->
<script>
  import PageHead from "/src/lib/PageHead.svelte";
  import { provideWorkspaceContext } from "/src/lib/workspaceContext.svelte";
  import HeadPage from "./HeadPage.svelte";

  const head = $state({ tabs: null, list: null, menu: [], actions: null });
  const trail = { section: null, root: null, nodes: [] };
  provideWorkspaceContext({ id: "harness", active: true, head, trail, setTrail() {}, clearTrail() {}, status: null, setStatus() {} });
  let page = $state("Decks");
</script>

<section aria-label="Header">
  <PageHead view="flashcards" place={null} title="Flashcards" {trail} status={null} {head} onview={() => {}} />
  {#if page === "Decks"}<HeadPage name="Decks" />{:else if page === "Cards"}<HeadPage name="Cards" />{/if}
  <button class="button" onclick={() => (page = page === "Decks" ? "Cards" : "")}>Swap the page</button>
</section>
