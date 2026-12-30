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
- **When it was written.** A stroke has `at`, ms since 1970; its samples count from there (`beganAt`). Strokes from before have none
  and get none.
- **Boxes** (`ink/boxes.ts`). An element of its own kind, `box`; what it holds is worked out from what lies in it. A rectangle is one
  when the strokes that draw it run along four sides, everything in it was there before, no line ends at it or divides it, its
  signs fill it, and it shows what only a formula has: an equals sign, a fraction, a root, a plus between two signs. The sheet asks
  the workspace for the boxes of the class (`server/src/notes/formulas.rs`) and is laid on letter paper by `ink/letter.ts`.
- **Neater** (`ink/neater.ts`). Signs → pieces that stay whole (fraction, root, matrix) → lines → each line turned level by where most
  feet stand, evened along its length, its signs brought to the height of their kind. Every stroke gets one affine way, so half
  the way is a pull of the handle; it is worked out until a second time changes nothing.
- **What plays over a page** (`ink/shows.svelte.ts`): neater, played back, listened to. The scene is told how strongly to draw each
  stroke and draws again only those that changed; the stroke under way is on the wet canvas.
- **Sound** (`ink/hearing.svelte.ts`). WebKitGTK 2.54 as the app runs it has no MediaRecorder: it says it can write webm and then
  refuses, because GStreamer's transcoder is in gst-plugins-bad, which is not shipped. Its Opus encoder (WebCodecs) works at the
  16 kHz of Rika's microphone (`rika/mic.ts`), so that is used, and `ink/ogg.ts` writes the file: Ogg grows by whole pages and is
  found by time wherever it breaks off. A lost buffer becomes silence, so words and strokes stay together.
- **Reading** (only with the switch on). `ink/lines.ts` cuts what is written into lines, and `ink/read.ts` sends one picture of
  the new ones when the pen rested for a second; `kitty.core.rika.hand` asks one small model for the words and two strong ones
  for each formula. `ink/formula.ts` sets the two readings against each other; where they differ is the sign that gets the dotted
  line. A model is never asked how sure it is. `ink/places.ts` works out here which strokes each sign of the formula is.
- **What was read is kept** (`server/src/notes/hand.rs`) by the ids of its strokes and a hash of their ink, not of their place: moved,
  it stays; neater or erased, it is gone, and an Undo within a day has it back. A settled sign is kept with its shape (`ink/shape.ts`).
- **Asking** (`ink/asking.svelte.ts`). `ink/spot.ts` says which strokes, words, drawing or part of a slide a loop or a point means;
  the worker (`kitty.core.rika.hand_ask`) asks Rika's model for two lines and keeps them by the ink. `ink/curve.ts` reads the
  formula's signs as a function of one variable, with its numbers left open. `ink/letters.ts` cuts sure words into letters
  with `ink/places.ts` and keeps those of which two look alike; a stroke that joins letters gives none.
- **The clean copy** (`ink/copy.ts`): the lines that were read where they stand, the rest as it was drawn. For paper it is cut
  between lines and set by Typst (`kitty/core/clean-copy.typ`) from the same signs KaTeX shows on the screen.
- The eraser end and the upper button erase, the lower button picks up with a loop, on the canvas and in maps.

## Measuring
- `node web/tests/ink-bench.mjs [web folder of another checkout]`: samples kept, sample to picture, work a picture, page size,
  in Chromium.
- ⋯ → Pen check… on a canvas writes what the real pen delivers to `data/pen-check.json`.

## Next
1. Letters out of joined writing, so that a cursive hand can be answered in.
2. Ink everywhere: over notes, PDFs, slides and pictures, anchored to its words; cells, quick notes, text fields.
3. Handwriting understood on this computer: measured models first.

## Sources
- Pointer Events 3 (W3C Recommendation): coalesced and predicted events, tilt, `altitudeAngle`. https://www.w3.org/TR/pointerevents3/
- WebKitGTK builds its mouse events without pressure or pointer type: `Source/WebKit/Shared/gtk/WebEventFactory.cpp`.
- Delegated ink (`navigator.ink`) lets the compositor draw the last stretch; Chromium only, so for the Windows build.
  https://developer.mozilla.org/docs/Web/API/Ink_API
