# Design decisions (from the design-lab session)

## Round 1: default theme (2026-11-13)
- Default theme = Apple product-page look, **always black**: #000000 ground, #161617 surfaces, #F5F5F7 text.
- **No accent colour**: pure black and white; primary buttons and the active state are inverted.
- **No blur anywhere except the top bar**, which gets Apple's frosted bar; everything else flat (hairlines, one-step greys).
- Type: **Inter**, weights 300–600, larger sizes, **no monospace**.
- Other themes stay as options; today's pink Kitty becomes "Blossom". No petals/blossom backdrop in the default.

## Inspiration: ginseng / ginseng-tui (github.com/ZacharySF)
- Dot-matrix point fields on near-black (ginseng-tui "liquid study", "ambient geometry"): basis for 2D nodes as stippled,
  star-like points and for the brain loader as a point cloud (braille/dot rendering: engine/ginseng/braille.py).
- Palette: brand cobalt #0100F4 on paper #F7F7F2, ink #070C56. Type: Archivo Narrow. Layout: numbered sections,
  quiet technical labels.

## Module picker (first run)
- **B: sets first** (Student, Job search, Builder, Minimal) fill the switches; fine-tune in the list below. Sets shared with Templates.
- After picking: **restart automatically on first run**; later, one "Restart now" button.

## From the labs page (2026-11-13) — full wording in lab-answers.md
- **Type:** TeX Gyre Heros (open Helvetica; supersedes Round 1's Inter). Titles in the text face, light/regular, no Fraunces.
  Mono only inside code blocks and the terminal. Density switch becomes Standard / Larger. (Heros has only 400/700: no thin weight.)
- **Top bar:** C, centred groups with a tab switcher, one row; *no Settings or anything unnecessary in the bar, only
  important things*. Theme picker lives in Settings (+ "Theme" in search). Breadcrumb only inside nested schemas. In the
  desktop app the row is the window title bar.
- **Module picker:** C, one question then the list (supersedes B). Defaults: every module without a download on, downloads
  off. One component for first run and Settings. Names bundled; packs and sizes from the release's signed packs.json,
  cached, offline falls back. Sizes on downloading modules + a total. Restart now; first run restarts itself. Lines say
  what you do ("Review cards on a schedule").
- **Templates:** Student, Job search, Builder, Minimal. Rika suggests one. A template arranges, then offers each missing module.
- **Widgets:** edit mode (Edit shows handles/sizes/library, Done locks); free resize by grid cells; library = drawer beside
  Home; Pomodoro = a single line with a hairline bar; one shared timer with Study.
- **2D nodes:** constellation points with spikes on hubs; one-hue ramp in lightness steps; names only on hover; links within
  a group at rest; 2D map is the default Brain look.
- **Loader:** point-cloud brain everywhere (start, views, Brain, buttons); captions name the thing ("Opening Brain…"); no
  skeleton rows; the Brain turns after 30 s untouched, at 0.5× (a turn every 57 s).
- **Notifications:** Linux notifications + an in-app centre from search; events: calendar soon, agent waiting, study timer
  end, Rika strong match; click opens, buttons Snooze 10 min and Done; quiet hours: desktop DND + rika!'s dial; nothing
  critical; a systemd user service keeps the core running when the window is closed; one card per item updated in place;
  a Recent list in Settings (24 h).
- **Agents:** ambient: one number + a notification; on both surfaces plus a pinnable per-session widget; numbers: context
  %, new tokens, cache reads apart, tool calls, files changed; price from a model table; read the CLIs' own logs locally,
  opt-in per agent kind, keep only per-session totals; watch files, push at most every 5 s; notify only when waiting for input.

## Round of 15 Nov 2026 (the owner's feedback on the first attempts; these override anything above)
- **2D map points carry their names** (over the point), always; not only on hover.
- **Job list:** no wide bar above the list. Actions on ticked rows live in a bar at the bottom that exists only while rows are ticked.
- **Widget colours:** the theme's own six data colours as dark glass panes; no outlines, no off-theme hues.
- **Kitty theme:** art-directed from the owner's references (Shiina Ringo subway photograph, Placebo "Without You I'm Nothing B-Sides", a blue car park): cross-processed film stills, flat square panes, heavy grotesque type, tube yellow and signal orange. No ASCII art, no glow, no aqua glass ("AI ugly").
- **Animations** must be seen: page turns, sliding markers, springs. Fades alone read as "flashing".
- **Any page can be rearranged** with Ctrl+Shift+Space (move and resize blocks).
- **Calendar:** Notion Calendar / Apple Calendar as the bar: hairlines, one clear now-line, soft event blocks, no floating pill, no cards in cards.

## Module downloads (15 Nov 2026)
- One full-window, opaque download surface covers the title bar and any onboarding dialog, whether a download starts in Settings, onboarding, or a theme choice. Reuse the turning point-cloud brain, with a short pack label and aggregate byte progress; no blur.
- Use the native modal top layer: keep background controls inert and keyboard focus inside until the download succeeds or fails, then return focus to its caller (or the next available control). Escape does not hide a running download. Reduced motion keeps the brain still.

## Navigation and polish round (16 Nov 2026)
- The top bar ends with a Settings gear right of search. Ctrl + R (Cmd + R) docks Rika beside any page at her home width, never reloading; on home and the Rika page it just focuses her field.
- Ctrl + Tab / Ctrl + Shift + Tab step through tabs in the capture phase, so editors that take Tab never swallow them. Ctrl + O lays every tab out as a card (arrows or 1–9, Enter, Esc). Ctrl + Y slides through the installed themes, previewing each live; Enter keeps, Esc undoes; in a text field it stays redo.
- Job search is now Career and opens on Track with Rika in a right column. Its bar is Find · Saved · Track with More far right; Apply is Find's "Ready to apply" toggle, and #queue, #apply and #find still land there.
- Calendar's sub-bar is gone: the Calendar title is a menu of its pages. All-day and timed events convert by dropping on the other row; a scheduled task leaves Tasks to schedule. Imports are plain buttons; Google setup sits behind "How to set up".
- Home edit mode (Ctrl + Shift + Space or "Edit home" in search; no Edit link) moves widgets by their handle with a live preview, sets column widths by dividers, and sets widget heights by a bottom edge on an 8px grid (`ui.home.heights`); every action has a keyboard path on the handle and is announced. Widgets only glide after an actual move.
- Study's drawer controls are upright pills along the top, drawers open beneath them, and the session ring sizes to the room (240–380px). Progress' share ring has a fixed size so WebKit never draws it over its legend.
- Notes and Docs show a visible Full screen button (Ctrl + Shift + F works everywhere). Goal target dates use `ui/DatePicker.svelte`. Mind maps have no per-map Graph mode.

## Home tiles (18 Nov 2026)
- The owner called the colour-coded home "bland, confusing and ugly". Rounds tried, in order, with the owner watching screenshots: Apple's widgets as the model (Human Interface Guidelines: fixed sizes on a grid, glanceable, graphics over text, press the widget to open the app), then "too much a copy"; point-field graphics, then "the circles don't make sense"; a flat Meta-style product pass, then "the tint look was better". What stands is below.
- A colour-coded widget is a tile: all tiles one height (a share of an even column's width), one 20px gutter both ways, top edge on Rika's top line.
- A tile reads label, figure, graphic: a small label top-left with its icon on a badge (this reverses the large-title choice of the Type lab, on tiles only; plain widgets keep 22px titles), the figure large and light at the foot, and the tile's own graphic on the right: nested gauges open at the foot for Goals (not closed activity rings), a slim rounded bar per stage for Applications, a dial with a point per hour for the Clock, a bezel of sixty ticks for Focus.
- Colour on Black (owner chose it over staying black and white): the chrome stays black and white; what a tile draws is in rika!'s own six (`--tile-1..6`: blossom, sky, mint, violet, amber, coral, not a platform's system colours), and each tile carries a wash of its own colour with a coloured label. Other themes keep their six data colours and no wash (`--tile-wash`).
- No "Open" links: a widget's title opens its page (a chevron marks it) and the whole tile presses it. Controls that act (Start, Find jobs) stay buttons.
- Focus is no longer "a single line with a hairline bar"; the shared timer with Study stands.
- Rika stands on the left of home by default and moves in edit mode (owner requests): its handle drags it to the middle (between the two widget columns), the right or back to the left, landing in the third of home it is held over; Left/Right on the handle does the same. `ui.home.rika_side` keeps it. Unless it is on the right Rika also comes first in the page, so Tab follows what is seen.
- Small tiles (owner chose them over uniform tiles): Clock, Focus and Flashcards need half a column, so two next to each other in a column stand side by side as squares and a board of five widgets has no empty cell. A lone small tile fills its row, so no arrangement saved before changes.

## Calendar delete (18 Nov 2026)
- An event deletes from the grid: an x in its top-right corner on hover, focus or selection, or Delete / Backspace on the clicked or focused event. A single event goes at once with an Undo toast; a repeating one asks and loses that occurrence. Read-only (Outlook) events offer neither. A click leaves focus on the event; typing or Enter there still goes to the drawer's title.

## Calendar time zone and the way back (19 Nov 2026)
- The Personal calendar's zone decides Rika's times and "today". Migration 010 seeded it as UTC, so on a computer in Matamoros "6 pm" was saved as 18:00 UTC and drawn at noon. Opening a workspace (`open_workspace`) gives a still-UTC Personal calendar the computer's zone (`kitty.core.calendar.device_zone`: TZ, every link from /etc/localtime, /etc/timezone); a zone other than UTC is the user's choice and stays. Events already saved keep their instant.
- The range bar's way back names the view's unit: Today (day, agenda, plan), This week, This month, This year.

## Top bar order (23 Nov 2026)
- Rika and Study swap places: the top bar reads Brain, Plan, Rika, Career, Study. Ctrl + ← / → steps through them in that order.

## Rika over the page (30 Nov 2026)
- Ctrl + R and Ask Rika float Rika in the bottom-right corner over the page; docking beside the page is the person's choice (Dock to the side), and each opening floats again.
- Rika's page lists its sections in a Career-style left rail instead of a tab bar above the page.
- Rika's field is one box in every theme: the words take no fill of their own, and a theme's focus ornament wraps the whole field (`data-focus-box`) and follows it as the layout moves.

## Templates, chat start and Rika's place (30 Nov 2026)
- Owner asked for many more templates, a "What do you want to do?" chat start like rika-learn's Learn page, and Rika easy to move left/right in edit mode. Built as the lab's shipped options (lab: branch `design/rika-template-lab`, `web/lab.html`, questions q1–q9); the other letters stay open for the owner.
- 41 templates in six groups (Chat, Study, Career, Build, Plan, Focus). A template sets widgets, tones, Rika's side and share, whether Rika's panel is on home, and `ui.home.start`.
- Chat start (q1 A, q2 A, q3 A): the question as the page title, a large field, 3 prompts; the conversation then grows in that column; "Widgets" shows the board for the session.
- Onboarding gets "Pick a home" after modules (q4 A, q5 A); cards draw the home in miniature (q6 A); all templates with group pills (q7 A).
- The other template-step and card options are choosable in the gallery (owner request): views Grid (q4 A), List (q4 B), Carousel (q4 C) and Help me pick (q4 D) in `ui.home.template_view`; Wireframe (q6 A), Blocks (q6 C) or Names only (q6 D) in ⋯, `ui.home.template_preview`; search (q7 C) and a Featured pill of eight (q7 B) beside the group pills. Help me pick scores the answered group first (a chat template by its topic), then Rika's side, then the start, ties by library order; Top and Floating (no template stands Rika there) use the best by group and start with Rika moved there. q6 B (a scaled live render) is left out: every card would draw real widgets and ask the backend for their data.
- Rika moves with a Left/Middle/Right control in the edit bar, by dragging the whole panel onto labelled places, or its handle (q8 A, q9 A).
- Owner then asked for the other letters to be choosable, not only A. Chat look (q1 A–E) is `ui.home.chat_look`, after the first message (q2 A–C) `ui.home.chat_after`, the way to the widgets (q3 A–C) `ui.home.chat_widgets` (C is Alt + W, unbound elsewhere), all under **Chat** next to Opens on in the edit bar; chat templates show each look (Learn → cards, Build → command line, Plan → rail, Writing → field at the foot) and give each prompt a one-line hint. Rika can also stand on **Top** or **Floating** (q9 B, C; `ui.home.rika_float` keeps the window's place); five places make the bar's Rika control a list.
- Modes (owner request): named homes, each from a picked template (Student → Student, Work → Career by default), in `ui.modes`. The mode in use's home is `ui.home`; leaving a mode keeps a copy of it (all of `ui.home` but the Brain/2D look and Rika's one offer) and a mode never entered starts from its template, so a switch never wipes a hand-made home and edit mode's Done belongs to the mode in use. Ctrl + Shift + M (owner's choice: Ctrl + T stays New tab; Ctrl + M and Ctrl + U belong to the terminal and rich text) opens a strip of mode cards like the theme carousel, each drawing its home in miniature; again for the next, letting go of Ctrl or 900 ms untouched switches, Esc stays. A chip in the top bar holds the list, Add mode and each mode's Rename / Change template / Remove; Ctrl K has "Switch to … mode" and "Add mode". The chord is one constant (`MODE_CHORD`, home/modes.ts).

## Home, tabs and the focus clock (30 Nov 2026)
- The top bar's Rika button opens home, keeps the theme's accent colour, and is current on home and Rika's page. Her full page opens from the expand icon in home's Rika title row or search; the floating panel keeps its Dock/Close controls.
- The rika! logo is the single tab-menu trigger, with a count badge only when multiple tabs are open. The menu and all existing tab shortcuts retain their actions; there is no second trigger at the bar's right.
- The study timer stays visible as a clock icon at rest, with Start focus and Open Study in its popover. Running and paused sessions retain the ring, remaining time and controls; alerts retain their attention dot. The clock glyph has quarter ticks and hands turning around a blossom.

## Plan and Study rails (30 Nov 2026)
- Every Plan and Study page stands beside a Career-style left rail of its section's pages (owner choice): one shared rail (`SectionRail.svelte`), Career's with its counts and groups, Plan's and Study's read from `navigationGroups`, so a view added to a group joins its rail.
- Plan's rail leaves out Home and the Brain, which have their own top-bar buttons; Study's lists only pages whose module is on. Home, the Brain, Settings and Rika's page have no section rail.
- Wide editors (Notes, Sheets, Mind maps, Documents, Math, LearnHarness) open with the rail folded to icons, as the Resume Workshop does. In-page controls (Calendar's title menu and range bar, Study's tool tabs, Math's modes) stay; no page had a switcher the rail replaces.
- At phone widths (a pane under 600px) the icon strip lies above the page as one row instead of beside it, so the page keeps the whole width (Study's progress card overflowed beside the 56px strip).

## Aspire (30 Nov 2026)
- Plan gets Aspire (after Goals), a place to drop what you want to do some day before it is forgotten. A thought is a top-level block of one well-known note page (`properties.aspire`, titled and filed "Aspire", made by the first capture as the Inbox page is) rather than a store of its own, so links, tags, references, backlinks, search, History and Trash work on it unchanged. `kitty.core.aspire` adds only the capture, the edit and the map read (`/api/aspire`, answered by the Python worker through the front's fallthrough; no Rust route).
- The page is a node map drawn by the shared 2D renderer. Two renderer options came with it: `accent` nodes (a size larger, in the theme's accent: the thoughts) and `allLinks` (every link drawn at rest, since a thought's links all cross groups). The list beside the map holds the same nodes and names what each links, for the keyboard and screen readers.
- The capture field never loses text: it is kept in local storage until saved, a failed save leaves it, and text typed while a save is in flight stays for the next thought.

## Study shell and Session (30 Nov 2026)
- Study lab q1, D (classes first, tools beside): a persistent class list (`SubjectsColumn.svelte`) holds each class with this week's time and its next exam; the chosen class opens its tasks and concepts under its row, and "Open study" holds tasks without a class. The tabs, Guide & notes and Ask Rika sit in that class's pane. The drawers are gone: `[` folds the class list, `]` opens Guide & notes beside the work (both remembered, as is the chosen class); the list starts folded on a phone and stacks over the pane.
- Study lab q2, C (task first, timer second): the class's current task (open first, by priority, then due date) is the headline with its checklist; the timer is a band under it (clock, the phase's bar, Start / Pause / Stop, ⚙). Up next lists the next three open tasks with a break before each and when the queue ends; picking one makes it the headline, and T opens Add to queue. The ring left the Session page; the top bar keeps its ring.
- 1 Dec 2026, owner: three side-by-side regions (class list, task, Up next) were too much, so Session is one column: the task and its checklist, Up next under it, the timer band at the foot. The column no longer repeats the class name the pane's header shows; with no task the headline is "Nothing due for this class". The timer band puts the phase over the clock with the controls on its line and the bar under both; its buttons carry their shortcuts in tooltips instead of keycaps. Study's header drops Ask Rika (Ctrl + R opens her on every page).

## Study Exams & plans (30 Nov 2026)
- Study lab q4, A and C, the two layouts of `ui.study.plans_view`. Timeline (`timeline`, A): countdown tiles over a two-week Gantt with a row per exam, a spaced-returns row and each day's planned minutes; the picked block or return drives the bar below (Mark done, Start block, ⋯ Add to calendar / Delete block; Open session, Recalled, Shaky). Blocks drag to another day of their row or move with Alt + ←/→; a phone shows one week. Agenda (`days`, C): each of the next 14 days as a list (exams, blocks with a done tick and ⋯, returns graded in place), filtered by subject, beside a rail of countdowns and the 14-day load. Rows drag onto another day; their ⋯ moves them a day.
- Both share Add exam and a ⋯ with Make a plan (now a modal) and past exams. The countdown cards' Study now and the separate returns queue are gone: Start block / Start begins a session on the block's subject, and returns are graded where they sit.

## Study Progress (30 Nov 2026)
- Study lab q3, C (one row per class): the week as a table, a row per class with its days as mini bars in the class colour, a bar toward its weekly goal (the class's weekly goal, with a tick), the change on last week and its own Log button (Log study with that class picked); a daily total row with the daily goal sits underneath, over the week's total against the weekly goal. Month turns the day columns into the month's weeks, the change into last month's and each weekly goal into its share of the month.
- The header holds Week / Month, previous and next, the range (it opens Jump to date and This week / This month), the day streak (the week streak in its tooltip), today's flashcard reviews when any are due, Log study and a ⋯ with every goal and Add goal. A class with no weekly goal offers Set goal in its row. The share ring, the month calendar and the goal rings are gone.

## Tern view (1 Dec 2026)
- No fluff: the title and Open in Tern, then one state line (version · tern path · session · windows) with Start session inline; the lede, the four stat boxes, the session card and its paragraph, the WebGPU paragraph and the sessions table that repeated the Panes list are gone. The plugin is one row (rika! plugin · state · Install/Update/Remove), the pairing hint only the Install button's tooltip; the executable override stays a collapsed disclosure.

## Opportunities & projects removed (1 Dec 2026)
- Owner request ("get rid of opportunities"): the Plan page Opportunities & projects (`Opportunities.svelte`, its category → source → opportunity map) is gone with its rail entry, view id, icon, atlas edges and the `/api/atlas/sections/opportunities` graph and home count only it drew. No alias: an old `#opportunities` link names no view and opens Home. Rika's `open_view` and her view labels no longer offer it; a goal's opportunity link opens nothing (`view: null`, as email links).
- Its "projects" were an opportunity's own project and task list (`opportunity_projects`, `opportunity_project_items`), shown only on that page, so they went with it; their rows stay in the database. Study's projects are a separate store and stay in Study.
- Stored opportunities and their routes stay: calendar deadlines (`opportunity:<id>:deadline`), Home's Up next, Goals links and matches, Rika's brief and `list_opportunities`, the Brain's records, the build file's monitoring settings and the `/api/opportunities` routes (rika-server and the Python monitor) keep working, so nothing saved is lost or orphaned.
