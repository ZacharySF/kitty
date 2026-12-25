<!-- One page of HeadHarness.svelte: a control, a tab and a menu item of its own. -->
<script>
  import PageActions from "/src/lib/PageActions.svelte";
  import { usePageMenu, usePageTabs } from "/src/lib/workspaceContext.svelte";
  let { name } = $props();
  usePageTabs(() => ({ label: "Pages", items: [{ id: name, label: `${name} tab` }], current: name, select() {} }));
  usePageMenu(() => [{ label: `Import ${name}`, onselect() {} }]);
</script>

<PageActions><button class="button primary">New {name}</button></PageActions>
