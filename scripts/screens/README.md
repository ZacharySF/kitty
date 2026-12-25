# Screenshot scripts

They take pictures of the demo (synthetic data only) with the Chromium the browser tests use.

```bash
npm --prefix web run build
uv run kitty-web --demo --port 8890    # prints a one-use link; later runs need the "next link" it prints
```

- **Reviewing a change:** `.claude/skills/rika-ui-polish/scripts/shots.mjs "<link>" <page> [page …]` takes each page at desktop
  and phone size, checks it, and writes a folder; `python3 scripts/screens/gallery.py <that folder> "Title"` makes one page of it.
- **The README's pictures:** `node scripts/screens/readme.mjs "<link>" docs/screenshots/readme`. It fills the demo with a
  student's week first (`demo.mjs`), so start a fresh demo for it.

On NixOS set `PLAYWRIGHT_BROWSERS_PATH` to the store path of `playwright-driver.browsers` and
`PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true`, and run node as `nix shell nixpkgs#nodejs_22 -c node …`.
A demo serves `web/dist` as it is when a page loads: do not rebuild while a script is running.
The Kitty theme's stills are made by `scripts/kitty-theme-scenes.py` and `scripts/kitty-theme-render.mjs`.
