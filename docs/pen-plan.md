# Pen

## How it works
- **Where a sample comes from.** WebKitGTK (2.54) hands a page the pen as a mouse: pressure 0.5, no tilt, no eraser end, no
  buttons of its own. `desktop/src/pen.rs` reads every sample from GDK and hands them over as `kitty:pen`;
  `web/src/lib/ink/nativePen.ts` makes pointer events of them on surfaces marked `data-ink` and keeps the mouse's double from
  the page. Samples that come while the page is busy go together, so nothing is lost and nothing queues. In a browser and in
  WebView2 the engine's own pen events are used. One input layer, two sources (`ink/press.ts`).
- **What a stroke is.** `ink/samples.ts`: x, y, pressure, tilt and time of every sample, packed to about 8 bytes each.
  Strokes from before are kept as `points` and drawn by `freehand.ts` exactly as they were.
- **What a nib leaves.** `ink/inks.ts` has one small entry an ink, those of old strokes too; `ink/nibs.ts` smooths each point with as many neighbours
  before it as after it, so the newest one stands under the pen and nothing lags. `ink/predict.ts` guesses 16 ms ahead.
- **What is drawn.** `ink/wet.ts` holds only the stroke being written, on a clear canvas over the page; `ink/scene.ts` draws the
  page again only where it changed. Below 100% every line keeps the width of a pixel. Fresh ink (`ink/fresh.ts`) is drawn again
  once a second, only its own part of the page, and not while the pen is down.
- **What lies under it.** `ink/slides.ts` asks for the slides in sight at the size they are shown; `core/note_slides.py` draws
  them with PyMuPDF.
- The eraser end and the upper button erase, the lower button picks up with a loop, on the canvas and in maps.

## Measuring
- `node web/tests/ink-bench.mjs [web folder of another checkout]`: samples kept, sample to picture, work a picture, page size,
  in Chromium.
- ⋯ → Pen check… on a canvas writes what the real pen delivers to `data/pen-check.json`.

## Next
1. Tools: hold at the end of a stroke for a clean shape, whole and precise eraser, a lasso that moves, scales, recolours, copies,
   a ruler, insert space, pan with a pen button, scribble out.
2. Ink everywhere: over notes, PDFs, slides and pictures, anchored to its words; cells, quick notes, text fields.
3. Handwriting understood on this computer: measured models first.

## Sources
- Pointer Events 3 (W3C Recommendation): coalesced and predicted events, tilt, `altitudeAngle`. https://www.w3.org/TR/pointerevents3/
- WebKitGTK builds its mouse events without pressure or pointer type: `Source/WebKit/Shared/gtk/WebEventFactory.cpp`.
- Delegated ink (`navigator.ink`) lets the compositor draw the last stretch; Chromium only, so for the Windows build.
  https://developer.mozilla.org/docs/Web/API/Ink_API
