# Design decisions (from the design-lab session)

Rounds are in the order they were taken; a later one overrides an earlier one. The window, home, settings and page
layouts are those of the last two sections, **One window** and **Softer**.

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
- **Home is rearranged freely** with Ctrl+Shift+Space (move and resize anything on it).

## Module downloads (15 Nov 2026)
- One full-window, opaque download surface covers the title bar and any onboarding dialog, whether a download starts in Settings, onboarding, or a theme choice. Reuse the turning point-cloud brain, with a short pack label and aggregate byte progress; no blur.
- Use the native modal top layer: keep background controls inert and keyboard focus inside until the download succeeds or fails, then return focus to its caller (or the next available control). Escape does not hide a running download. Reduced motion keeps the brain still.

## Calendar delete (18 Nov 2026)
- An event deletes from the page: an x in its top-right corner on hover or focus, or Delete / Backspace on the clicked or focused event. A single event goes at once with an Undo toast; a repeating one asks which of its days go. Read-only (Outlook) events offer neither. A click leaves focus on what it opened; typing there goes on in its name.
- Tasks do the same (27 Dec 2026): the same x, keys, Undo and question. A task's box is a real one on every view, answers before the server does, and a press on it never starts a drag.

## Calendar time zone and the way back (19 Nov 2026)
- The Personal calendar's zone decides Rika's times and "today". Migration 010 seeded it as UTC, so on a computer in Matamoros "6 pm" was saved as 18:00 UTC and drawn at noon. Opening a workspace (`open_workspace`) gives a still-UTC Personal calendar the computer's zone (`kitty.core.calendar.device_zone`: TZ, every link from /etc/localtime, /etc/timezone); a zone other than UTC is the user's choice and stays. Events already saved keep their instant.

## Rika over the page (30 Nov 2026)
- Ctrl + R and Ask Rika float Rika in the bottom-right corner over the page; docking beside the page is the person's choice (Dock to the side), and each opening floats again.
- Rika's page lists its sections in a Career-style left rail instead of a tab bar above the page.
- Rika's field is one box in every theme: the words take no fill of their own, and a theme's focus ornament wraps the whole field (`data-focus-box`) and follows it as the layout moves.

## Aspire (30 Nov 2026)
- Plan gets Aspire (after Goals), a place to drop what you want to do some day before it is forgotten. A thought is a top-level block of one well-known note page (`properties.aspire`, titled and filed "Aspire", made by the first capture as the Inbox page is) rather than a store of its own, so links, tags, references, backlinks, search, History and Trash work on it unchanged. `kitty.core.aspire` adds only the capture, the edit and the map read (`/api/aspire`, answered by the Python worker through the front's fallthrough; no Rust route).
- The page is a node map drawn by the shared 2D renderer. Two renderer options came with it: `accent` nodes (a size larger, in the theme's accent: the thoughts) and `allLinks` (every link drawn at rest, since a thought's links all cross groups). The list beside the map holds the same nodes and names what each links, for the keyboard and screen readers.
- The capture field never loses text: it is kept in local storage until saved, a failed save leaves it, and text typed while a save is in flight stays for the next thought.

## Opportunities & projects removed (1 Dec 2026)
- Owner request ("get rid of opportunities"): the Plan page Opportunities & projects (`Opportunities.svelte`, its category → source → opportunity map) is gone with its rail entry, view id, icon, atlas edges and the `/api/atlas/sections/opportunities` graph and home count only it drew. No alias: an old `#opportunities` link names no view and opens Home. Rika's `open_view` and her view labels no longer offer it; a goal's opportunity link opens nothing (`view: null`, as email links).
- Its "projects" were an opportunity's own project and task list (`opportunity_projects`, `opportunity_project_items`), shown only on that page, so they went with it; their rows stay in the database. Study's projects were a separate store (gone with its page, 26 Dec 2026).
- Stored opportunities and their routes stay: calendar deadlines (`opportunity:<id>:deadline`), Home's Up next, Goals links and matches, Rika's brief and `list_opportunities`, the Brain's records, the build file's monitoring settings and the `/api/opportunities` routes (rika-server and the Python monitor) keep working, so nothing saved is lost or orphaned.

## Kept from the design interviews (31 Oct – 1 Dec 2026)
The interviews about the old window, and the rounds on its top bar, rails, home tiles, templates and study pages, are gone;
these of their decisions still hold.
- **Tabs and themes by key.** Ctrl + Tab is taken in the capture phase, so an editor that uses Tab never swallows it. Ctrl + O
  lays every tab out as a card. Ctrl + Y previews each installed theme live: Enter keeps it, Esc puts yours back, and in a text
  field it stays redo. Ctrl + T is New tab, so a mode is Ctrl + Shift + M.
- **Calendar.** What is linked to a class has its colour; the rest take one of the theme's six. An all-day event dropped among
  the hours becomes a timed one, and the other way round.
- **What the owner turned down:** colour-coded tiles ("bland, confusing and ugly"), widgets copied from a phone, circles as
  graphics, three regions side by side in Study.
- **Words.** Help stands only in an empty state or right before something consequential, in at most 12 words. Any other
  explanation is a tooltip on its control, or goes. The normal state is silent: a dot shows only for unsaved or failed work.
- **Controls.** Up to four choices are a segmented control; more are a themed list, searchable when long. The browser's own
  menus are not used. Making something is a small popover with one field; every field of it is a side panel.
- **Themes** own surfaces, marks, background art, loaders, empty states, focus, selection and motion, not the reading type.
  Text keeps WCAG AA over the art. Art is original or real, never traced from a reference: the owner allowed the albums' own
  covers (29 Dec 2026), which his computer fetches; no pixel of one is in the repository. Filtered art is painted once to WebP
  (`web/scripts/render-theme-art.mjs`), because live SVG filters ran at 2–15 frames a second.
- **Keyboard.** Whatever can be dragged can also be done with keys. Maps are built as in MindNode: Tab, Enter, arrows, D while
  dragging. Pen, mouse and touch share one path; near a pen, a finger is a palm.
- **One map editor** for note pages and maps of their own. Notes' old concept maps were moved into it, after a JSON export.
- **Notifications.** Every source goes through one queue: shown once, listed until read or cleared, held by quiet hours.
- **Terminal.** Real herdr, not a copy of it, pinned by rika! and run as a session of our own, so your herdr is never touched.
  Agents use herdr's own CLI, each in its own tab. The page reaches it over a WebSocket on our origin rather than Tauri IPC, so
  a compromised page gets no native access. Closing the window follows Keep running when closed; Quit stops it.
- **Tern** is gone (owner, 27 Dec 2026: "also get rid of tern oon rika"): Terminal is herdr and Skills.
- **Graphs.** LearnHarness's graph is AGPL and rika! is MIT: its look may be a reference, its code may not be copied.
- **Resumes.** Templates are one family in black and grey, in one column, because parsers misread two. How well a job fits is
  said in skills covered, never as a percentage: the ranking is not that precise. (Since 27 Dec 2026 the Resumes page
  also shows Kaleb Kim's fit, with its range; jobs are still not ranked by it. resume-module-design.md, 11.)

## One window (23 Dec 2026)
- Owner: "get rid of any bad things or fluff … make the UI more simple and together … make it look like my project Cram but still in this style with the themes and Apple design … a lot of things are bad UX design or overdoing it". Overrides every earlier decision it disagrees with: the top bar, section rails, home templates, looks, tones and edit bar, page editing, presets, widget look packs, tile systems, title font, and settings pages.
- **Panes on the backdrop.** The window is one page and (docked) Rika, 8px apart; only what is inside a pane scrolls, never the window. A page is one surface divided by hairlines: rows, not cards; no box in a box.
- **One navigation.** The sidebar lists 14 places in four groups (`places.ts`); a place's pages are tabs in the page header, its rarer pages in that header's ⋯. A phone gets a bar of four places and a sheet. No two places wear one symbol, an add-on's included. Where the sidebar is and what stands above the places: **The page alone**, below.
- **Flashcards and Math** are modules, off in a new workspace, and Study holds Study and Notes without them (owner, 27 Dec 2026: "the bar has a lot going on", "get rid of these two"). A module that is off is not offered anywhere but in Settings → Modules, and leaves its places on Home empty.
- **One header**, drawn by the app on every page but home and the calendar: name or path, tabs, at most three controls with the one primary action last, ⋯, Rika. A page never draws a title of its own.
- **One next step.** One line in the sidebar is the next thing to do from the calendar, tasks, cards, reminders and Math (`upNext.ts`); while a focus runs it is that timer, on every page.
- **Home**: see **One line** below, which replaces the board of cards. Modes are added, switched, renamed and removed in a strip like the themes' (Ctrl + Shift + M). 41 templates, six chat looks, three board densities, tile systems, tones, spans, Rika's five places and the preview kinds are gone; saved values of them stay in the build file, ignored.
- **Rika** has her own page (Chat, Agents, Memory, Usage) and floats over any page with Ctrl + R, docking beside it by choice. The separate drawer, home panel, history list and per-page "Ask Rika" buttons are gone.
- **The dither** is the one ornament, from Cram: a strip of grain under the current place and tab, a band on a card that stands for something with a colour, meters, the grain in the ask field. Drawn once at device pixels (`dither.ts`); a theme only colours it.
- **Type:** Inter for everything read; Geist Pixel for a page's one big number; JetBrains Mono only for code and terminals. Sentence case, no tracking, no capitals.
- **Settings** are ten pages: Look, Modules, Notifications, Rika, Accounts, Keys, Devices and apps, Agents, Backup, Advanced. Motion is Off, Calm or Lively (Lively is the Animations download: pages rise into place and the marker of where you are slides; turning pages, tilting widgets and press rings are gone).
- **The Brain** is one view. The 2D map of the sidebar's places is gone (owner, 26 Dec 2026: "get rid of 2D"): it said what the sidebar says.
- **Themes** keep their colours, surfaces, art and corners; they dress the panes, the current place, titles and the frame, and never move the layout by more than their frame.
- **Art behind every page** (owner, 31 Dec 2026, from two design labs; he found the themes "too bland" and c and BloodLuxe "all bad"). These themes are made of real things: CRAM's own sky, the stars over a chosen place at this minute, his wallpaper with his terminal's colours, and the covers of the six albums. Where a page is empty its figure stands and the art behind it is out. In the album themes and Your desktop a class is shown in the theme's colour nearest its own; what is saved stays. A drawn page over a cover is plain black. A theme says `through` and pages give up their ground; words on it get darkness from behind, never a box. In full screen a page stands on plain ground, and the art rests.

## Softer (23 Dec 2026, evening: the owner's feedback on One window; it wins over the section above)
- Owner, looking at the sidebar's next step and current row: "make these parts look less like Cram"; "make the internship applier much more simple"; "the notes section looks bad so fix that, same with the study section".
- **Where you are** is a soft fill in the theme's accent (`.choice`, `--chosen`) in the sidebar, page tabs and lists; the strip of dots is gone. The primary button is the theme's accent, without dots. The dither stays on bands, meters and what is in the calendar.
- **Soft cards, colour from the things.** Things you act on stand on a faint fill without a line (`.slab`, `--r-card`); a class has its colour, a company its letter tile (`ui/Tile.svelte`). Numbers on these pages are Inter, not pixels.
- **Jobs** is one place of three steps: Find (one job beside the list: Apply or Skip), Apply (each job says the one next thing to do), Track (four columns). Your details, form answers, sources and reports are in its ⋯. The table, bulk bar, columns, New / All / Queue / Saved, application list, reminders, email, form lessons, company finder and AI ranking pages are gone; what matters of them is inside the three steps.
- **Notes** is one page: one list of everything written (pages, quick notes, sheets, maps, documents) by when it changed, and what is open beside it. The notebook tree, the five tabs, the quick-note wall, the sheet list and the map and document pickers are gone.
- **Study** is Cram (owner, 26 Dec 2026: "make the study section cram … make it import from cram, get updates when cram does … cram goes to the theme of rika"). It is the Cram on the computer, live, not a copy of its data: a copy would be a second app to keep in step. It fills the pane without a header of rika!'s, since Cram has its own, and wears rika!'s theme through its own variables; a look picked in Cram wins, because that is a choice. The page of classes, tasks, exams and hours it replaces is gone: Cram plans, rika! keeps time. The focus timer stays in the sidebar with its settings, and classes stay as labels, made where they are used.
- **No component library.** The Bracket package's stylesheet and four fonts were loaded at every start only to be overridden. Its one control still in use, the segmented switch, is `ui/Select.svelte`'s own; what the app took from its reset is the `reset` layer in `styles.css`. The 16 colour roles keep their `--br-*` names.
- **A map stands still.** On Aspire a change places what is new and moves nothing that stood; how they are laid out is no longer a setting.
- **Notes: many at once, alone on the screen, one bar less** (owner, 27 Dec 2026: "select many notes at once to delete"; "you can't fullscreen"; "two bars … I want to be able to collapse"). Rows are chosen as in a file manager, and the row's fill says so; the one bar at the list's foot has the number, Delete and x. A delete of any size and any kinds is one change with one Undo and no question, so maps got a Trash too (`schema_trash`). Full screen is one thing everywhere: the panel fills the window and the window the screen, by one button that stands in the same corner to leave. The desktop shell does it on the page's request, because WebKitGTK's own full screen ends at every typed "f". The list folds behind the header's first button and `]` (`usePageList`), which any page with a list beside its content can take.
- **The page alone** (owner, 27 Dec 2026, picked from drawn pages: "the bar has a lot going on"; "two bars … I want to be able to collapse"; "I love how notes and pen taking looks in full screen"). No bar at rest: the page has the window and a short grey line stands at its left edge. The bar comes over the page at that edge, for the pointer, a press on the line or the keyboard, and goes when nothing holds it; never by accident (a held button, the pen near, full screen). `[` stands it beside the page, and then it still steps back by itself for every page with a list of its own, which the page says (`usePageList`). Replaces the bar that was always there, its fold to icons and the Collapse row.
- **One field** (owner, 27 Dec 2026, picked the same way). The bar's first line is the search, with the cat in it: Ctrl K puts the cursor there. What it cannot find goes to Rika, its last row. Before anything is typed it lists what is new, the other open tabs and Settings; a dot in it says something is new. Replaces the search window, the bell and its list, the gear, the count of tabs, the name rika! and the logo as a second way home; the group headings are gone too. The next step is one line: its button does it, its words open what follows. What the timer has to say is a toast.
- **The search in the middle again** (owner, 31 Dec 2026: "revert the search mechanism. I like how it popped up in the middle and had blur in the background"; "put setting logo and thing at the bottom"; of a page's name: "make clicking this on any tab open up the panel"). The search is its own window over the blurred page, with each group's name and what a row is; the bar's first line keeps its look and opens it. It keeps what the field had learned: typing errors, handwriting, news and tabs before anything is typed, Rika as the last row. Settings, with its gear, is a row at the bar's foot. A page's name is a button that brings the bar; Home's is the mode you are in, and Study's is Cram's own on its first page.
- **Everything on the computer** (owner, 31 Dec 2026: "also get everything on my system"). The search finds programs, files and folders by name, under rika!'s own things and before Rika, and opens them. The list is made when the search opens and held in memory only while it is used, so nothing has to be watched or kept up to date. It is for the person at the screen: Rika keeps her own, stricter rules for what she may read.
- **A quick note from anywhere** (owner, 31 Dec 2026: "when i do windows n it open up rika quick note but only quick notes not the rest of the app and it shows up as a side pop up window not full screeen"). One small window, on and off with one key, that opens empty: writing something down is the reason to press it, and the latest notes under it are gone with the first letter, so there is no list, search or button to look past. Its window is hidden, not closed, because one that loads first is too slow for a thought. The app asks the page to close and never closes it itself: the last words are saved first.

## The calendar alone (owner, 27 Dec 2026)
- Owner: "this is ugly", "zoom and the pill", "i love how notes and pen takign looks in fullscreen"; picked from drawings in the design lab. Replaces the calendar's header, its New event dialog, hour lines, event cards, year heat, month of names and the editor beside the page.
- **Only your day.** The page has no header, no lines and no frame: the month's name, the days, 8 to 5 (longer only where something is), and one row at the foot. A thing is a band of dots in its class's colour, solid under black words and thinning out to where it ends; what lasts all day is words. What is over is darker, never so dark that its words stop reading. The page is made for 8 to 5 and opens on it, but every hour is there (owner, 31 Dec 2026: "you cant scroll down on calander to see the rest of the hours past 5pm or scroll up to see 12 am"): up and down belongs to the hours, to the side to the weeks, and nothing jumps under the hand while one looks at others.
- **One line to write in** is the only way in: what it reads stands faintly where it will land, and a word like "week" or "march" goes there. The pill beside it holds the views, the steps, Today and ⋯; the short line under it folds it away.
- **Zoom.** Day, week, month and year are one page at four distances, by pinch, Ctrl + wheel, + and −, or the pill: half a second, slow at both ends. It is drawn as one picture on a canvas, because moving hundreds of elements is not smooth in WebKitGTK; at rest the page is elements.
- **The month** is its weeks made small: every day keeps the shape the week gives it, without names. Pointing at a day says them, a press opens its week. Names in the month, a semester page, a small month at the side and pen marks were drawn and passed over.
- **A thing opens where it stands** and is changed there, on its own colour: name, "Mon Wed Fri, 12:40 to 1:30", place, note; the rest behind one word, More. What it would cover steps back whole. There is no Save: every line is kept as it is left, with Undo, and a repeating one asks once which days are meant. Editing in the line at the foot was drawn and passed over.
- **Four pens, a marker and what lies under them** (owner, 27 Dec 2026, picked in the design lab by writing with his own pen). The pen is Even line (the one it starts with), Fountain pen, Brush or Fresh ink, each with a size of its own; ballpoint, pencil, chalk and dots are passed over, and what was written with the first two is drawn as it was (`ink/inks.ts`). The marker is the pill's highlighter: a band behind the words that pulls itself straight, so white words stay white. Fresh ink is the brightest on the page and settles into grey over a minute; its age is never saved. A page is plain black, which replaces the dot grid of new pages; the only other papers are the engineering pad and slides, and lined, grid, dotted and Cornell stay on the pages that have them. Slides are the pages of a PDF, turned dark by the brightest of red, green and blue, inverted; they are part of the paper, so nothing picks them up. The file is kept and drawn on this computer for exactly the pixels in sight (`core/note_slides.py`), not kept as pictures: 60 slides open at once and are sharp at any zoom. A page opens on what is on it (28 Dec 2026): only ink or slides on the canvas, only words as text, and with both or neither the mode stays as it was, so a drawing never looks like an empty page.
- **What the hand can do** (owner, 27 Dec 2026, picked in the design lab "hand": "i want this to be the best pen compatable note takign ever"; and of the full screen page: "i love how notes and pen takign looks in fullscreen"). Four things that read nothing. A page at rest shows nothing new but one ring in the pill, which records. **Box it:** a box around a formula is an element, in the canvas's lavender because the app made it; the class's sheet is drawn from the boxes and stored nowhere, so there are no two copies to keep in step. A rectangle counts only with the marks of a formula in it: a missed one costs a press on Box it, a wrong one spoils the sheet. Collecting is a step of its own for Undo. **Neater** moves strokes, never redraws them; what is not clearly a line of writing keeps its place. **Play it back** follows the hand over the page and takes at most a minute and a half. **Sound** is tied to strokes by the clock and nothing else, so it can be heard from any page written meanwhile; it follows Voice in Settings, since without that module rika! has no microphone, and it is sent nowhere.
- **What was read shows as little as it can** (owner, 28 Dec 2026, picked in the same lab: finding by hand, a date under a line, and three of the ways to show a reading). The page never says that it reads: no badge, no spinner, no message, and when a reader fails nothing appears. Three things may: a dotted lavender line under a sign two readers saw differently, print over a formula for as long as he points at it, and the last formula as print for half a second when he stops. "Unsure" is two strong models of two families disagreeing at that sign, because a model's own word for how sure it is says little. Reading costs a request, so lines collect until the pen rests, one request is under way at a time, and what was read is asked again only when its ink changed. An entry made from an underline goes with one Undo together with its line. Off by default: it is the only thing on a page that sends his writing anywhere.
- **A class begins and its page is there; his pages along the edge** (owner, 28 Dec 2026, picked in the design lab "class"). The page takes the screen by itself, so it asks for nothing and leaves nothing: it comes once for each class, waits a minute after the last thing he did, is stored with the first stroke only, and stands in a tab of its own, so Back returns to what was there. Last time's page and the slides are there to be seen before the first stroke, and nothing is said when there are none. Slides are laid only when they are surely this lecture's: wrong slides under a page are worse than none. Along the edge one line is one page of the running semester; the list in Notes remains the place for everything older.
- **Asking about a spot** (owner, 28 Dec 2026, picked in the labs "hand" and "pen": loop it and ask, what is this, it draws the curve, a clean copy, in your own hand). A loop asks only when the pen rests at its end around writing that was there; it says so by turning lavender while the pen is still down, so nothing is ever asked by surprise, and going on makes it ink again. The answer is two lines at most, the result first, beside the spot, and leaves with the next stroke; while it is on its way there is one slow dot and nothing else. The curve is worked out on the page from the reading, never by a model and never run as code. His hand is used only with every sign of an answer known from his own pages, each twice alike; no letter is ever borrowed, and none is stored. **What Rika puts on a page is Rika's for good** (`by: "rika"`): lavender, not his writing to any reader, and in nothing that leaves the app, because courses forbid what a machine wrote. The clean copy, for handing in, therefore says exactly what he wrote: nothing corrected, completed or added.
- **The night before an exam** (owner, 29 Dec 2026, picked in the lab "class": one sheet, in four minutes, what you corrected, new numbers). It lives in the exam itself, in the calendar, and nowhere else: four words under its time, each only while something is behind it, nothing on Home and nothing by itself. Passed over: only what is marked, and the empty place. A value alone, "m = 4.2 kg", is no formula and is on the sheet only when it was boxed. His corrections are found by strokes and times and are never judged; a slip of a letter or two is none. A model names the steps of a problem and is not believed: only when SymPy gets his own results from his own numbers does the problem come back, so a wrong one costs a problem and never teaches one.

## One line (owner, 31 Dec 2026)
- Owner, of Home's six cards: "thes e widgets are still horrendoues", "i open it and have no idea what i need to do", "its too hard to understand". Picked from drawn pages in the labs "home" (the page, what it may tell, how to ask Rika) and "home-together" (how that stands). Replaces the question, the field with its menus, the cards and the board with its editing.
- **The line** is the page. One caret, no field, no button; whatever is typed lands in it. It is the calendar's line, the search and Rika's field in one, so what Enter does is decided by one pure function (`home/meaning.ts`) and said in one grey word before it is pressed. A sure question wins over a day in it ("what did we do in math on tuesday"), a day wins over a word that may begin a question ("do laundry tue 9am"). Everything it does can be taken back with Ctrl + Z, which returns the words.
- **One search.** Ctrl + K and the line ask the same module (`finding.svelte.ts`); a second one would soon find other things.
- **What waits stands once.** The line says one thing at a time; the rest stands small at the edges, each kind in its own corner; what the line says is gone from its edge meanwhile, and its place stays empty so that nothing else moves. He took both drawings, and never the same thing twice. Nothing that cannot be taken back hangs on one Enter: on letters it opens them.
- **Quiet.** The caret's fade is CSS. The only clock is the line's six seconds, one timeout at a time, only while the window is in front, and it rests after two rounds. The canvas for the voice is there only while it is used.
- **Rika is the cat.** She sleeps, lifts her head for a question or when something waits for a yes, and moves her tail while she works. She is on Home in every theme, also in one with art of its own for empty pages. Passed over: a field at the foot, words in the middle, and asking only in the search.
- **Modes** keep their names and decide what Home may tell. The cards and places saved for the board stay in the build file untouched.
