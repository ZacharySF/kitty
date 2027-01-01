// A stand-in for rika!'s build routes (src/kitty/web_build.py) for browser harnesses that
// answer the API themselves: GET /api/build, POST /api/build/preferences (merged like the
// server), POST /api/build/save (the whole file) and GET /api/build/history. The build survives a reload of the page (sessionStorage
// plays the build file), so harness tests can check that preferences are remembered.
// Also stands in for server/src/looks/*: GET /api/looks/desktop (null unless a test sets
// `stub.desktopLook`) and the cover themes wear (GET/POST /api/looks/cover and /sleeve), so no theme test
// ever reaches a real network. A cover is never a real one: `COVER_PNG` is a made-up 1x1 pixel.
import { DEFAULT_BUILD, deepMerge } from "/src/lib/buildCore.ts";

const KEY = "harness.build";
/** A made-up 1x1 picture, decodable, never a real cover: `createImageBitmap` only needs valid bytes. */
const made = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
const COVER_PNG = made("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="), WHITE_PNG = made("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAsTj2FAAAAABJRU5ErkJggg==");

/** The cover for the window and the small one for its sleeve. */
const PICTURES = ["/api/looks/cover", "/api/looks/sleeve"];

/** `initial` is merged into the default build the first time this tab loads. */
export function createBuildStub(initial = {}) {
  const read = () => JSON.parse(sessionStorage.getItem(KEY) || "null");
  if (!read()) sessionStorage.setItem(KEY, JSON.stringify(deepMerge(DEFAULT_BUILD, initial)));
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
  const stub = {
    /** Every preferences POST body, in order. */
    preferences: [],
    /** `/api/looks/desktop`'s answer; null (no such look, as in the demo) unless a test sets it. */
    desktopLook: window.__coverStub?.desktopLook ?? null,
    /**
     * A cover theme's kept state: "missing" (default, a 404 until posted), "kept" (served, a made-up picture),
     * "white" (kept, and white, to be seen on a dark ground),
     * "broken" (served but not a decodable picture, even once "kept"), or "offline" (posting it always refuses).
     * `window.__coverStub` (set by an init script before the page loads) overrides the default per theme.
     */
    covers: { ...window.__coverStub?.covers },
    /** How many times `/api/looks/cover` was posted for each theme ("a second start that asks nobody"). */
    coverPosts: {},
    get build() { return read(); },
    /** Change the stand-in file as another window or editor would (then reload the build). */
    write(patch) { sessionStorage.setItem(KEY, JSON.stringify(deepMerge(read(), patch))); },
    /** Answer a build request, or null for other paths. */
    fetch(url, init = {}) {
      const parsed = new URL(String(url), location.href);
      const path = parsed.pathname;
      const method = init.method ?? "GET";
      if (path === "/api/build" && method === "GET") {
        const build = read();
        return json({
          revision: "harness", active_revision: "harness", build, text: JSON.stringify(build, null, 2), problems: [],
          invalid: false, restart_required: false, safe: false, history: [], local_preferences_moved: true,
        });
      }
      if (path === "/api/build/save" && method === "POST") {
        const { text } = JSON.parse(init.body);
        sessionStorage.setItem(KEY, JSON.stringify(deepMerge(DEFAULT_BUILD, JSON.parse(text))));
        return json({ ok: true });
      }
      if (path === "/api/build/history") return json({ history: [] });
      if (path === "/api/build/preferences" && method === "POST") {
        const patch = JSON.parse(init.body);
        stub.preferences.push(patch);
        sessionStorage.setItem(KEY, JSON.stringify(deepMerge(read(), patch)));
        return json({ ok: true });
      }
      if (path === "/api/looks/desktop" && method === "GET") return json({ look: stub.desktopLook });
      if (PICTURES.includes(path) && method === "GET") {
        const theme = parsed.searchParams.get("theme");
        const state = stub.covers[theme] ?? "missing";
        // Not kept yet, whether nothing has asked ("missing") or asking always refuses ("offline").
        if (state === "missing" || state === "offline") return new Response(null, { status: 404 });
        const bytes = state === "broken" ? new TextEncoder().encode("not a picture, made up for the test") : state === "white" ? WHITE_PNG : COVER_PNG;
        return new Response(bytes, { status: 200, headers: { "Content-Type": "image/png" } });
      }
      if (PICTURES.includes(path) && method === "POST") {
        const { theme } = JSON.parse(init.body);
        if (path === PICTURES[0]) stub.coverPosts[theme] = (stub.coverPosts[theme] ?? 0) + 1;
        if (stub.covers[theme] === "offline") return json({ error: "The cover could not be fetched: Apple Music cannot be reached" }, 502);
        if (stub.covers[theme] !== "broken") stub.covers[theme] = "kept";
        return json({ kept: true });
      }
      return null;
    },
  };
  window.harnessBuild = stub;
  return stub;
}

/**
 * For harnesses that answer the API themselves: the build routes come from a stub whose
 * first build is the defaults plus whatever old per-browser preferences a test seeded in
 * localStorage (moved once, as `POST /api/build/local` does) and `window.__buildSeed`, and the build is loaded so
 * the look and its motif are in before the harness mounts. Call it after the harness's own
 * `window.fetch`, which it chains to.
 */
export async function installBuild() {
  const { collectLegacy } = await import("/src/lib/buildCore.ts");
  const stub = createBuildStub({ ...collectLegacy(localStorage).patch, ...window.__buildSeed });
  const next = window.fetch.bind(window);
  window.fetch = (input, init) => stub.fetch(input, init) ?? next(input, init);
  const build = await import("/src/lib/build.svelte.ts");
  await build.loadBuild();
  await build.lookApplied();
  return stub;
}
