<script lang="ts">
  import { api } from './api';
  import { sheetHref } from './sheets';
  type Ref = {kind:string;id:number|string;title:string;snippet:string;shared_terms:string[];score:number;view:string};
  let { text, pageId, onopen, onlink }: { text:string;pageId:number;onopen:(id:number)=>void;/** Turns the title written on the canvas into a link. */onlink?:(title:string)=>void } = $props();
  let data = $state<{linked:Ref[];unlinked:Ref[];related:Ref[]}>({linked:[],unlinked:[],related:[]});
  let error = $state(''), loaded = $state(false);
  $effect(() => {
    const body = {text:text.slice(0,20000),exclude:`note_page:${pageId}`};
    let active = true;
    const timer = setTimeout(() => {
      void api<typeof data>('/backlinks/related',body).then(result => {if(active){data=result;loaded=true;error='';}}, cause => {if(active)error=cause.message;});
    }, 600);
    return () => {active=false;clearTimeout(timer);};
  });
  function open(ref:Ref) {
    if(ref.kind==='note_page')onopen(Number(ref.id));
    else if(ref.kind==='sheet')location.hash=sheetHref(Number(ref.id));
    else {
      if(ref.kind==='flashcard_note')sessionStorage.setItem('kitty.flashcards.open-note',String(ref.id));
      location.hash='#'+ref.view;
    }
  }
</script>
{#if error}<p class="error" role="alert">{error}</p>{/if}
{#each [{key:'linked',title:'Linked'},{key:'unlinked',title:'Mentions'},{key:'related',title:'Related'}] as group (group.key)}
  {@const refs = data[group.key as keyof typeof data]}
  {#if refs.length}
    <section aria-label={group.title}>
      <h3 class="eyebrow">{group.title}</h3>
      {#each refs as ref (`${ref.kind}:${ref.id}`)}
        <div class="ref"><button onclick={()=>open(ref)}><strong>{ref.title}</strong><span>{ref.snippet}</span></button>
          {#if group.key==='unlinked'&&onlink}<button class="text-button" aria-label={`Link ${ref.title}`} onclick={()=>onlink(ref.title)}>Link</button>{/if}
        </div>
      {/each}
    </section>
  {/if}
{/each}
{#if loaded&&!data.linked.length&&!data.unlinked.length&&!data.related.length}<p class="muted">Nothing related yet.</p>{/if}
<style>
  .error { color: var(--error); }
  .eyebrow { margin: 0 0 4px; }
  section + section { margin-top: 12px; }
  .ref { display: flex; align-items: center; gap: 12px; border-bottom: 1px solid var(--hairline); }
  .ref > button:first-child { flex: 1; display: grid; gap: 3px; min-width: 0; padding: 9px 0; background: none; color: var(--muted); text-align: left; line-height: 1.45; overflow-wrap: anywhere; }
  .ref > button:first-child:hover { color: var(--ink); }
  .ref strong { color: var(--ink); font-weight: 500; }
</style>
