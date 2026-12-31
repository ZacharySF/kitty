import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig, type Plugin } from "vite";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** What the page is made of besides rika!, with its licences. */
function licences(): Plugin {
  return {
    name: "licences",
    generateBundle() {
      const own = at("public/licences/");
      const texts: Record<string, string> = { "inter-OFL.txt": at("node_modules/@fontsource-variable/inter/LICENSE"), "svelte-MIT.txt": at("node_modules/svelte/LICENSE.md") };
      for (const name of readdirSync(own)) texts[name] = own + name;
      for (const [name, path] of Object.entries(texts)) this.emitFile({ type: "asset", fileName: `licences/${name}`, source: readFileSync(path, "utf8") });
    },
  };
}

/** The page of the resume editor that runs without rika! (editor/). */
export default defineConfig({
  root: at("src/editor"),
  configFile: false,
  publicDir: false,
  plugins: [svelte(), licences()],
  resolve: {
    alias: [
      { find: /^\.\.\/live$/, replacement: at("src/editor/live.ts") },
      { find: /^\.\/(?:aero|blossom|bloodluxe|c|halfblood|liquid-glass|pretti|red|scythe|speed|cram-sky|sky|desktop)$/, replacement: at("src/editor/noTheme.ts") },
      { find: /^(?:\.\.\/)+vendor\/internships\/index\.js$/, replacement: at("src/editor/kit.js") },
    ],
  },
  build: { outDir: at("dist-editor"), emptyOutDir: true, assetsInlineLimit: 0, rollupOptions: { external: ["/score.js"] } },
});
