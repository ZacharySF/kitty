# rika! user and operator guide

The full reference: setup, every page, the desktop app, configuration and the database.
The [README](../README.md) is the short overview.

Two rules the code enforces:

1. rika! never submits an application. It fills forms; you submit.
2. It never invents facts about you. Form answers come from `config/answers.yaml` and
   your saved details. The Resumes page marks every line none of your facts backs, and
   nothing Rika suggests reaches a resume without your yes.

**Contents**

- Start: [Setup](#setup) · [Modules](#modules) · [Website](#local-website) · [Desktop
  app](#desktop-app-linux)
- Around the app: [The window](#the-window) · [Settings](#settings) · [Themes](#themes) ·
  [Builds](#builds) · [Search](#search-and-the-search-index) · [Notifications](#notifications)
- Pages: [Home](#home) · [Calendar](#calendar) · [Goals and Aspire](#goals-and-aspire) ·
  [Study](#study) · [LearnHarness](#learnharness) · [Notes](#notes) · [Flashcards](#flashcards)
  · [Math](#math) · [Jobs](#jobs) · [Resumes](#resumes) · [Rika](#rika) · [Brain](#brain) ·
  [Terminal](#terminal)
- Your data: [Backup and restore](#backup-and-restore) · [Device sync](#device-sync) · [GitHub
  backup](#github-backup) · [Keys](#keys-api-keys) · [Microsoft and
  Slack](#microsoft-outlook-and-slack) · [Phone](#phone-iphone-siri-shortcuts) · [Connected
  apps](#connected-apps-pairing) · [Local API protection](#local-api-protection-the-ui-secret)
- Job search on the command line: [Finding jobs](#finding-jobs) · [Every day](#every-day) ·
  [Finding companies](#finding-companies) · [Applying](#applying) ·
  [Ranking](#triage-optional-paid-ranking) · [Gmail](#replies-from-gmail) ·
  [Reports](#reports-and-export) · [Resume files](#resume-files-and-the-coach) · [Terminal
  UI](#the-terminal-ui)
- For agents: [MCP server](#mcp-server) · [Proposed
  effects](#proposed-effects-and-pending-approvals)
- Reference: [Config](#config) · [Database](#database) · [Tests](#tests)

## Layout

```
config/           yaml you edit; *.example files are committed, the real ones are gitignored
data/             apply.db (real) and demo.db (throwaway), gitignored
resumes/          your resume files, gitignored
src/kitty/        core/ (behaviour), db/ (migrations), cli/, tui/, mcp_server.py, web_server.py
server/           rika-server, the Rust front of the website
web/              the Svelte website; built into web/dist/
desktop/          the Tauri desktop app
tests/            pytest; web/tests/ holds the website's
```

Nothing under `core/` imports Textual or Typer, so the CLI, the terminal UI, the website
and the MCP server call the same functions.

## Setup

```bash
uv sync                         # create .venv and install
uv run kitty init --yes          # new workspaces start with the core only
uv run kitty modules list
uv run kitty modules enable applyai workspace
uv run kitty doctor             # check the enabled modules
source .venv/bin/activate        # then just `kitty ...`
```

`init` never overwrites existing configuration. `kitty init --module applyai --module
workspace` enables modules during setup; `--yes` skips the profile questions. Enabling
ApplyAI installs the missing configuration defaults; your own fields stay blank until you
fill them.

Only generic `config/*.yaml.example` files are shared. Keep your facts, preferences,
answers, watchlists and sources in the ignored `config/*.yaml`. `PRIVATE_CONTEXT.md` is an
optional ignored notebook, not configuration. Never commit it, `.env`, resumes, databases,
exports, cached responses or your job history.

To try it on invented data first:

```bash
uv run kitty --demo demo reset    # ~30 invented jobs, all labelled "(demo)"
uv run kitty --demo tui           # learn the keys without touching real data
uv run kitty-web --demo           # the website, in a disposable workspace
```

`--demo` uses `data/demo.db`, and `demo reset` refuses to write to any other file.

## Modules

| Module | What it adds | Download |
| --- | --- | --- |
| ApplyAI (`applyai`) | Jobs and their commands | JobSpy's job aggregators |
| Resumes (`resume`) | Resumes, in rika! or in a window of its own | Typst, which draws the pages |
| Workspace (`workspace`) | Calendar, Aspire, Study, Notes | none; Study is [Cram](#study), an app you install |
| Flashcards (`flashcards`) | Flashcards | none |
| Math (`math`) | Math | the Math engine (SymPy) |
| LearnHarness (`learnharness`) | The LearnHarness app, found with Ctrl + K | the app and its Node.js runtime |
| Terminal (`terminal`) | herdr and Skills | herdr |
| Voice (`voice`) | Talking to Rika, recording on a drawing page | the speech engine; the Whisper model downloads on first use |
| Brain (`brain`) | The Brain page | its views and three.js |

Home, Goals, Settings and Rika's text chat are always there.

Turn modules on and off in **Settings → Modules**, in the terminal UI (`M` from the job
tracker) or with `kitty modules enable/disable <id>`. **Save** downloads what the
selection lacks, then rika! has to **restart**: a reload does not start or stop a module.
A row whose change is waiting says **After restart**. The next CLI command uses the saved
selection at once.

A module that is off has no pages, commands, shortcuts, workers or MCP tools, and its
routes are refused. Its data, files and configuration stay for when you turn it on again.
What crosses modules, such as job deadlines in the calendar, shows only while both are on.

The selection is the `modules` list of [the build file](#builds). A workspace from before
modules keeps all of them but the Brain; `config/modules.yaml` moves into
`config/build.json` on the first open. A selection saved when resumes were still part of
ApplyAI has them off until you turn them on. Flashcards were part of Workspace: a workspace
that had them keeps them on. A new one starts without Flashcards and Math. The database has one
set of migrations for every module; turning one off never drops tables.

### External modules

Add-ons come from a GitHub repository's latest release ([MODULES.md](MODULES.md) is the
contract and how to publish one). In **Settings → Modules → Add from GitHub**, type
`owner/repo` and press **Add**. rika! downloads the release's `<id>-<version>.tar.gz`,
refuses it unless its SHA-256 matches the checksum the release publishes, unpacks it into
`data/modules/<id>/<version>/` and pins that version. Restart to finish; its page is then a
place in the sidebar. **Check for updates** offers **Update to …**; nothing updates by
itself. **Remove** takes effect at the next start and keeps the add-on's data in
`data/modules-data/<id>/`. Private repositories need the `GITHUB` key
([Keys](#keys-api-keys)). An add-on that fails to load is listed with its error and never
stops rika! from starting. Add only what you trust: an add-on can read your workspace.

A `python` module runs inside rika! and answers `/api/modules/<id>/…`; its page is a script
served from `/modules/<id>/<version>/`. A `process` module is a local web server that
rika! starts when its page opens, on a free loopback port only this run's window may frame.

### Module packs

The desktop installer carries the window, rika-server and the worker for the core and
Workspace. Every other module's large files are a **pack** you download by turning the
module on. Two packs belong to no module: **Themes** (the art of every theme but Black)
and **Animations** (Settings → Look → Motion → Lively).

A row in Settings → Modules shows the size of what it still needs. A pack can be removed
(**Remove download**) once its module is off and saved. A source checkout has the Python
packs, LearnHarness once `desktop/package_learnharness.py` has built it, herdr when
`$KITTY_HERDR` names one, and Typst when `$KITTY_TYPST` names one or `typst` is on `PATH`.

Packs are published with each desktop release on GitHub (`ZacharySF/rika`): an archive per
pack and an index, `packs.json`, signed with the same key as the app's updates. rika!
checks the index's signature, then the archive's size and SHA-256, and installs it in one
step under `$XDG_DATA_HOME/kitty/packs/` (`~/.local/share/kitty/packs/`). A download that
fails or does not match changes nothing. A pack is tied to its build, so the first start
after an app update downloads the packs in use again, then restarts once. Offline, it is
tried again at the next start.

A module that is on without its pack shows "… isn't installed" with **Download**, and its
routes answer 409. Everything else works. Without the Themes pack a theme still changes the
colours; only its art is missing.

## Local website

The website uses the same core and database as the CLI. From the project root, with Node
22+, npm and cargo:

```bash
npm --prefix web ci
npm --prefix web run build
cargo build --release --manifest-path server/Cargo.toml
uv run kitty-web                 # prints http://127.0.0.1:8765/?code=…
```

`kitty-web` runs rika-server ([below](#the-rust-front-rika-server)) with `kitty-web
--worker` behind it; without a built binary it exits and prints the cargo command
(`KITTY_RIKA_SERVER=<path>` uses another build). On NixOS without Node on PATH, prefix npm
with `nix shell nixpkgs#nodejs_22 --command` and run cargo as `nix develop ./desktop -c
cargo …`. `--port`, `--root` and `--static-dir` override the port, the workspace and the
built files.

Open the printed link, `127.0.0.1` and not `localhost`. Its `code` works once, within ten
minutes, and the page trades it for this launch's UI secret. kitty-web prints the next link
after each use: one per browser tab. A tab without a valid code, or left from an earlier
launch, is refused with "rika! did not recognise this window".

The first run asks what you will use rika! for, turns on those modules, and offers a short
tour. **Settings → Accounts → Take the tour** opens it again. Google sign-in is optional; it
does not protect the local API or sync anything. For its setup and privacy see
[Google connection and onboarding setup](GOOGLE_ONBOARDING.md).

`kitty-web --demo` makes a temporary workspace that disappears when it exits. Discovery,
browser filling, Gmail and anything paid are off in it.

For frontend work keep the API at port 8765, run `npm --prefix web run dev` in a second
terminal and open `http://127.0.0.1:5173/?code=<code>` with the code kitty-web printed.
`npm --prefix web run check` checks Svelte and TypeScript.

## Local API protection (the UI secret)

rika!'s server listens on `127.0.0.1`, where every web page you visit (through your
browser) and every program on your machine can reach it. The page guard (exact Host
and Origin, `X-Kitty-Request` and JSON on every write) stops web pages, but a local
program can send those headers too. So every `/api` route, WebSocket upgrade and
terminal token also needs this launch's **UI secret**: a fresh 256-bit value made
at start-up and kept only in memory (never in a log, a URL or `.private/endpoint.json`).

- **Desktop app:** the backend hands the secret to the desktop shell on its private
  pipe; the shell gives it to the main window and every quick-note window before
  their scripts run (only on the main frame and only on rika!'s exact address, so the
  LearnHarness frame never sees it). Nothing to do.
- **`kitty-web` in a browser:** open the link it prints; its one-time code becomes
  the tab's secret (see [Local website](#local-website)).
- A request without the secret gets **401** with one message, "rika! did not
  recognise this window…", whatever was wrong.
- Downloads and PDFs opened in a new window (including the system browser the
  desktop app opens them in) use a single-use link valid for one minute.
- It is a header, not a cookie: browsers send a `127.0.0.1` cookie to every port on
  `127.0.0.1`, so a cookie would reach the LearnHarness server and any other local
  server; `web/tests/uiSecret.browser.test.mjs` shows this in Chromium and WebKit.
- **What it does not cover:** the CLI, TUI and MCP server still open the database
  directly, and a program running as you can still read your workspace files or
  attach a debugger to rika!. Paired programs use their own tokens (below).

## The Rust front (`rika-server`)

`server/` holds `rika-server`, the server every window talks to. It serves the built website,
enforces the rules above, answers most routes itself and forwards the rest, WebSocket upgrades and
paired apps' calls included, to `kitty-web --worker` behind it. The worker binds a port only the
front knows, answers only requests with the front's private secret (sent on its stdin, never in a
URL or the environment) and stops when the front does. Both `kitty-web` and the desktop app start
the backend this way. What is ported and why is in [rust-core-design.md](rust-core-design.md).

## The window

A page has the whole window. The sidebar comes over it when you press the page's name (on Home the mode you are
in, on Study the name on Cram's first page), take the pointer to the left edge (or out of the window there), press
the short grey line, or tab to it, and goes a moment after you leave it; Escape and a press beside it send it off
at once. A pen brings it only by tapping the name or the line. `[` keeps it beside the page. On a page with a list
of its own (Notes, Goals, Find, Resumes, Settings, Study) it steps back by itself and returns when you leave; `[`
there keeps it for that visit.

It is the only navigation. Its places, by group:

| Section | Places and their tabs |
| --- | --- |
| | **Home** · **Calendar** · **Goals** (List, Aspire) |
| Study | **Study** · **Notes** · **Flashcards** · **Math** |
| Career | **Jobs** (Find, Apply, Track) · **Resumes** |
| Rika | **Chat** · **Brain** · **Terminal** (herdr, Skills) |

Above them are the search and the next step, and **Settings** is at the foot. Only places whose module is on show, and an old link to one that is off opens Home; an add-on's page is a place of its own. A dot on a place means
something there waits for you: an approval in Chat, a due reminder in Jobs.

A page's tabs and controls are in its header; the calendar has a pill at its foot instead. The rarer things are in the header's **⋯**
menu; the button after it opens Rika. A dot after the page's name means unsaved work, or a
save that failed.

**The search** (Ctrl + K, or the sidebar's first line) opens in the middle of the window. It finds pages, notes, jobs,
courses, a few actions and everything else in the [search index](#search-and-the-search-index). Its last row sends what
you typed to Rika, and is chosen when nothing was found. Before you type it lists what is new and your other open tabs; a
dot in the sidebar's line means something is new. Delete clears the notice, or closes the tab, that is chosen; **Mark all
read** is found by typing it.

On Linux it also finds what is **on this computer** by name, and opens it: programs, and the files and folders in your home
folder and on mounted disks. Hidden folders (but `~/.config`), programs' own folders, what a project's `.gitignore` leaves
out and second copies of a repository are not listed. Of names that fit equally well your own things come before code, and
the last that changed comes first. The list is made when the search opens and is forgotten a minute after it: nothing of it
is stored or sent anywhere. A script or a program among the files is shown in its folder, never started. Paired devices and
the demo find nothing here.

**The next step** is the one thing to do now, picked in this order: an event that starts
within the hour; tasks and job reminders due today or at most a week late; flashcards due
and the next math lesson or review; older overdue things; what comes in the next seven
days. The round button opens it. Its words, or a right click, list what follows, with a
box to tick tasks and reminders off, and **Start focus**. While the study timer runs, this line is the timer,
and the button pauses it.

**Tabs.** Ctrl + T or a Ctrl-click on a place opens another tab. The search
lists the others, and Ctrl + O lays them all out. A tab in Notes is named after what is open
in it. Closing the last tab opens Home.

**On a phone** there is a bar with Home, Calendar, Study, Chat and **More**, which opens the sidebar.

Links you kept to a page that is now part of another still open the right one: `#inbox`,
`#favorites` and `#triage` open Find, `#applications`, `#reminders` and `#mail` open Track,
`#finder` opens Job sources, `#learning` opens Form answers and `#tern` opens Terminal.

### Keyboard

`?` lists every shortcut of the modules that are on.

| Keys | |
| --- | --- |
| Ctrl + K | Search, or ask Rika |
| Ctrl + R | Rika over the page; again closes her (Ctrl + J does the same). It never reloads |
| / | Ask Rika (in Find it searches the jobs) |
| Ctrl + N · Ctrl + Shift + N | New note page · quick note |
| Ctrl + F | Full screen for the page or panel in use; Escape leaves it |
| [ · ] | The sidebar beside the page or away · the same for the page's list |
| Ctrl + ← / → · ← / → | Next place · next tab of the page |
| Ctrl + Tab · Ctrl + T · Ctrl + W · Ctrl + O | Next tab · new · close · every open tab |
| Ctrl + Y | Leaf through your themes; Enter keeps one, Escape goes back |
| Ctrl + Shift + M | Every mode of Home, and more to add |
| Ctrl + Space | Math from Home; search from anywhere else |

Single letters do nothing while you type or a dialog is open. Input methods such as fcitx5
take Ctrl + Space in text fields, so Ctrl + K always works for search. In a terminal every
key goes to the shell except Ctrl + Shift + F (full screen) and Escape, which leaves it. In
a plain browser the browser itself may take Ctrl + N, Ctrl + T and Ctrl + W; the desktop app
always passes them on.

Full screen takes the whole screen and shows nothing but the page or panel. A browser that
refuses it fills its own window instead.

## Settings

At the foot of the sidebar. Every page has a link, `#settings/<page>`. A page is a list of sentences:
what it is stands in grey, and the underlined word behind it is what you can change. Press it, or walk
to it with the arrows, and write over it; as few letters as make it clear are enough, Tab goes on to the
next one that fits, Enter keeps it, Escape does not. On and off offer each other. What costs money, hands
data to someone or cannot be undone is said on the line while you change it. **Ctrl + Z** takes the last
change back, and everything is saved at once. **more** holds what is rarely needed.

| Page | Link | What is there |
| --- | --- | --- |
| Look | `look` | Theme, letters, motion, drifting petals, theme ornaments |
| Modules | `modules` | [Modules](#modules) and add-ons |
| Notifications | `notifications` | System alerts, quiet hours |
| Rika | `rika` | Model, what she can read, how she answers, voice, email, learned shortcuts |
| Accounts | `accounts` | Google, Microsoft, Slack, the tour, job sites rika! may sign in to |
| Keys | `keys` | [API keys](#keys-api-keys) |
| Devices and apps | `devices` | Device sync, paired apps, phones |
| Agents | `agents` | What coding agents may do with your data |
| Backup | `backup` | Backup, restore, the GitHub copy |
| Advanced | `advanced` | The desktop app's switches, tags, the build file |

### Themes

Settings → Look says which theme you wear; write another's name over it. Under **more** is which of them
Ctrl + Y brings up, one behind the other like records in a crate: Ctrl + Y, the
arrows, the wheel or a drag leaf through them, the page wears the one in front, Enter keeps it and
Escape goes back. On Home you can also say or type a theme's name, with nothing else in the
sentence: "half blood", "put on red". Each of Home's modes keeps the theme you wore in it. **Black** is the default and needs no download;
turning on another downloads the Themes pack once. SPEED is light by day, the rest
dark. A theme changes colours, surfaces, corners and art, never the layout, and its text
stays readable (WCAG AA) over its own backdrop. **Theme ornaments** turns off its marks
but keeps its colours.

Nine themes show behind every page, not only behind Home:

- **CRAM's sky**: the night sky of CRAM, with Saturn turning and a shooting star now and then.
- **The sky outside**: the stars as they stand at this minute, looking north, turning round
  Polaris. **Seen from**, under the themes while this one is worn, takes a city or
  `latitude, longitude`; left empty it is the city your computer's time zone is named after. A
  shared build never carries it.
- **Your desktop**: the colours and the transparency that skwd-theme gives your terminal, the
  moment the terminal has them, over your wallpaper. It is offered only where those files are
  (`~/.local/state/skwd-theme/`).
- **SPEED**, **c**, **red**, **pretti**, **BloodLuxe** and **half blood**: the albums' own covers.
  rika! does not come with them: the first time you turn one on, your computer fetches its cover
  from Apple Music and keeps it in `data/looks/` in your workspace. The first time they stand in the
  crate it fetches small ones too, for their sleeves. Without a connection the theme
  wears its colours alone and says so. SPEED is the album's light sleeve by day and the dark one by
  night, changing over ten minutes at sunrise and sunset where the sky is **seen from**.

In the album themes and in Your desktop a class is shown in the theme's version of its colour. Its
own colour stays as you chose it and is what every other theme shows.

What moves in them stops while the window is hidden, while one thing fills the screen, and with
Motion off.

**Motion** is Off, Calm or Lively. Lively downloads the Animations pack: pages rise into
place and the marker of where you are slides. Off stops every animation, and so does the
system's reduced-motion setting.

On themes with glass surfaces the desktop window lets your wallpaper through. In a browser
tab the background is opaque.

### Builds

`config/build.json` holds your setup: modules, theme, custom CSS and interface
preferences. Every window follows the file live, whoever saves it: Settings, rika!'s build
editor or your own editor. A save with an error changes nothing; the windows show the
line and keep the last good build.

**Settings → Advanced → Build file** exports it, imports one from a file or an `https`
link, and opens the editor (**Edit**), which docks beside the page, marks problems at their
lines and saves valid text by itself. An import first shows what changes: module changes
need a restart, and privacy or cost changes apply only when you tick them. **More** has the
build's name, author and description and earlier builds to **Roll back** to. Preferences
of parts that no longer exist stay in the file and do nothing.

**Safe mode** shows rika! without the build's CSS and theme tokens: Ctrl + Alt + Shift + S
(again to leave), a window opened with `?safe`, or `kitty-web --safe`.

## Home

What there is to do today, as a list, and under it a line that waits. Whatever you type on Home lands in the line, and a grey
word after it says what Enter does:

| You type | Enter |
| --- | --- |
| `gym tue 9am` | puts it into the calendar: an event with a time, a to-do without (`Tue 9 am`) |
| `when do i have physics` | asks Rika; she [shows you](#rika), or her answer stands under the line (`Ask`) |
| `phys test 1` | opens the first thing found; the grey word is gone |
| `focus`, `focus 50`, `study math 152`, `25 min` | starts a focus, on that class if it is one of yours (`25 min`) |
| `water the plants` | stays there as something to do today (`Today`) |

**Tab**, or a press on the word, takes the next meaning; the last one keeps the words as a quick note (`Note`). What the search finds stands under the line, with its day if it has
one; ↓ goes there. Shift + Enter breaks the line. **Escape** empties it, and right after an entry or a note **Ctrl + Z** takes it
back and returns your words. An entry for another day stands there for a moment as it is in the calendar; press it to go there. Press
Rika's answer to go on in **Chat**.

**Today.** The list holds the to-dos and the dates of jobs that are late or due today, and today's appointments and exams, not
your classes: late ones first, then what has a time, then the rest. More than eight are behind **4 more**. Point at one, tap it,
or walk to it with ↑ from the empty line, and its words come: **done**, **focus** (the study timer runs on it), **tomorrow**,
**change**, **delete**, and **open** for a job's date or an appointment. ← → choose a word, Enter does it, Escape or any letter is back in the line. Change, or a press on a
to-do's name, lets you write it anew where it stands; a day in it moves it (`buy paper fri 5pm`). What comes in the next days is
one grey line, **2 by Saturday**: press it, or ↓, to unfold it. **Ctrl + Z** takes the last of these back.

**At the edges.** Job news stands at the bottom left, when a company answered or a job that fits was found in the last three days,
until you open it; beside the cat is how many letters Rika wrote. When nothing waits, nothing stands there.

**Letters.** Press **3 letters to send** and they stand over Home, whom they go to at the left. What they promise in your name is
white: a yes, a day, a time. The rest is grey. Two that promise the same time, or a time your calendar has taken, are joined by
a dotted line. Press a letter to write in it. They go out when you push the page out at the top, with the wheel, two fingers, a
finger or the pen, or with Enter; letting go before half sends nothing, and neither does a wheel that runs on by itself. As long
as Rika holds them, pull the page back down by its last line, or press Ctrl + Z, and they are not sent.

**While you study.** When the [focus timer](#study) runs, Home is black and Rika comes out of the dark: a few of her dots every
second, until she is whole when the time is up. Move the pointer to see the minutes. Tap **Space** to pause and go on;
**Escape** ends it, and for four seconds **Ctrl + Z** goes on where it was. What you type still lands in the line. In the last
minute it gets light in the window, and at the end she lifts her head and looks at you. That is the sign: no sound and no
message, as long as Home is on screen. Any key or press makes it dark again, and she stays awake for the break. A length you
type becomes your setting. Every other page stays as it is, and there the end is told with the sound and the message.

**Speak.** With an empty line hold **Space**: dots gather and move with your voice. Let go, and what you said is written into the
line and sent to Rika. Held for eight seconds it becomes a [brain dump](#voice-and-brain-dumps). This needs the Voice module.

**The cat** is Rika. Press her, or Ctrl + R, and she lifts her head: what you type or say then always goes to her. Escape or
another press, and she sleeps. When something waits for your yes, or while she works for you, her head is up. The stars around
her are the real ones around Felis, the cat that was once a constellation; they stand on a dark look without pictures of its own.

**Modes.** A mode says what Home tells you. Student and Work are there at first, and you can have eight. Ctrl + Shift + M
slides through them and on to ready-made ones (Exams, Job hunt, Focus, Day off) and a new one; Enter picks, the pen beside a
name renames, the bin removes. **+** beside the names opens it at the ones to add. What is due shows in a mode with `todo`
among its `cards` in the build's `ui.home`, new jobs in one with `jobs` or `applications`; Rika's letters and a company's
answer show in all of them. Cards from the board Home once had stay in the build file and are not drawn; notes from it are
in **Notes**.

## Calendar

The page is your days and nothing else: the month's name, 8 to 5 (longer only where something is), and one row at
the foot with a line to write in at the left and a pill at the right. The short line under the pill folds it away.
The other hours are over and under these, 12 am to midnight: scroll, or press `↑` and `↓`. The hours stay where you
left them from one week to the next; **Today** brings the page back as it opens. What you drag to the upper or lower
edge, and hold there, takes them along.

**Adding.** Start typing anywhere, or press an empty time or drag over several, and write a phrase such as
`physics lab wed 8`, `gym tue 6pm 1h` or `lunch with Mira fri 12:30 at Café Rose every week`. It stands faintly
where it will land; Enter puts it there, Escape takes it away. A weekday is the one on the days you look at, or the
next one when today is among them; `next tue` and `tomorrow` always count from today. With a time, `all day` or several days it is an
event, else a task.

A class has the word **Page** beside More: it opens [the page of that class](#the-page-of-a-class).

**Going somewhere.** The same line takes `day`, `week`, `month`, `year`, `agenda`, `plan`, `today`, `next`, `back`, a
month (`march`) or a date (`mar 10`). `←` and `→` step, and so does the wheel to the side; in a month, which has no
hours to go through, also up and down.

**Zoom.** Pinch, turn the wheel with Ctrl, or press `+` and `-`: the year, the month, the week and the day grow out of
each other, towards the day under the pointer. In the month every day keeps the shape its week gives it, without names;
point at a day to read them, press it to open its week. In the year a day that holds something is brighter.

**Changing.** Press an event or a task and it opens where it stands. Write over its name, its days and time
(`Mon Wed Fri, 12:40 to 1:30`, `Jan 28, 2 to 3:15`, or a day alone for all day), its place or its note. **More** has the
rest: repeat, calendar, class and colour, reminder, link, people, files, privacy, time zone. Everything is kept as you
leave it, and **Undo** takes the last change back. Enter, Escape or a press beside it makes it small again. What is not
understood turns grey and changes nothing. A repeating event asks once which days you mean; writing several weekdays
makes an event repeat. Events of read-only calendars (Outlook) open the same way and cannot be changed.

**The night before an exam.** An event that says exam, test, midterm, final or quiz and belongs to a class ("MATH 152 Exam 1")
has up to four words under its time: what your [drawing pages](#drawing) can do for it. They are the pages of that class and its
lab since its last exam, or since the semester began. A word is only there when there is something behind it; Escape or Back
returns to the calendar.
- **One sheet.** Every formula you boxed or wrote, once, in your own ink under your own headings. Press one to see which page it
  is from, press it again to go there. Its ⋯ prints it or saves it as PDF, on letter paper (Ctrl + P prints, too).
- **Replay.** Your pages write themselves again, all of them in four minutes. Press to stop and to go on; pull the line at the foot.
- **Corrected.** What you struck out, scribbled over or erased, beside what you wrote instead, the largest first. Press one to go
  to its page.
- **New numbers.** A problem you solved comes back with other numbers and room to work it. The short line at the right edge, or
  `M`, lays your old page beside it, and the results. **Next** has another. What you write there goes to none of your pages.

What was only written is on the sheet, and New numbers is there, while [Handwriting](#handwriting) is on.

**Moving.** Drag an event or a task to another time or day, with the mouse, a pen or a finger; drag an event's lower
edge to change its length. Dropped over the hours it becomes all-day, and dropped back on an hour it gets a time.

**Ticking off.** Press a task's box and it is done; press again to reopen it. A repeating task then makes its next one,
and reopening takes that one back unless you have changed it.

**Deleting.** Delete or Backspace removes the event or task you clicked or focused; so do its **x** and the **Delete** in
it when it is open. A single one goes at once, with **Undo** for eight seconds and Ctrl + Z after that. A repeating one
asks which of its days go.

**Agenda** lists a month's days one after the other, **Plan** puts a task into the day's next free half hour between 08:00
and 21:00; write their names in the line, or find them in search.

The **⋯** in the pill has search, the side panel (`]`: a small month and the tasks without a time,
to drag onto a time), full screen, **Calendars** (show, add, rename, colour, and the time zone the page
shows), **All tasks** and **Import and sync**.

**Colours.** An event or calendar linked to a class takes the class's colour. Others use
one of the theme's six, so they change with the theme.

**Time zone.** The Personal calendar's time zone is the one Rika reads "6 pm" and
"tomorrow" in. A new workspace starts on UTC, and opening it on a computer set to another
zone gives it that zone. A zone you set yourself is never replaced; change it in ⋯ →
Calendars → Personal → **Edit**.

**Import and sync** reads ICS and CSV files, showing the rows first, and exports ICS. It
also connects **Google Calendar** through an OAuth client of your own (**How to set up**
lists the steps). **From Google** only reads. **Both ways** shows exactly what would be sent,
and whom Google would email, and sends it after you approve that preview. When an event
changed in both places, both versions are shown and you pick one or keep both; keeping
rika!'s waits for the next approved push.

Outlook calendars come from [Settings → Accounts](#microsoft-outlook-and-slack). Deadlines and
follow-ups from Jobs show in the calendar while both modules are on.

## Notifications

Calendar reminders, job reminders, Rika's urgent finds and the end of a study phase can
notify you. In the desktop app they go to your desktop's notification server, so its Do Not
Disturb holds them. In a browser tab, or with **System alerts** off (Settings →
Notifications), they show inside the window.

**In 10 min** (calendar) and **Tomorrow** (jobs) bring one back later. The search
lists what came in until you open or clear it. Clearing a job reminder there marks it done.

**Quiet hours** hold everything but, if you like, calendar events; what waited arrives as
one **Morning digest** when they end.

rika! checks reminders only while it runs. In the desktop app, **Keep running when closed**
(Settings → Advanced) keeps it checking from the system tray. If it was fully closed,
reminders that came due arrive at the next start. What you read and snoozed is remembered
per browser profile.

## Goals and Aspire

**Goals.** A goal has a title and, if you like, a date, a why, measures and links. A measure
is counted by hand or by rika!: applications sent, study minutes, tasks done or math topics
mastered, from the linked items, or from everything since the goal was set when none is
linked. Progress is the average of the measures. Link notes, blocks, tasks, events, jobs,
opportunities, study sessions, math topics and email with **Link item**. **Rika found** lists
what her morning brief matched to the goal: **Link** it, or dismiss it and it never comes
back. ⋯ → **Archived** shows archived goals.

**Aspire** holds what you want to do some day. Type a thought and press Enter; what is not
saved yet survives a reload. Each thought is a block of the **Aspire** note page, so
`[[Page]]`, `#tag` and `((block))` link it like any note. On the map, drag a thought onto any
other point to link them; the link is a line under the thought on that page, so your own
words stay as typed. The list button shows the same as a list, and a thought's panel links it
without a pointer.

Saved opportunities have no page: their deadlines stay in the calendar, goals can link them
and Rika can list them.

## Study

Study is [Cram](https://github.com/nunera/cram), an app of its own that turns your classes into
courses: a map of topics, a plan for each day, reviews and a tutor. rika! shows the Cram on this
computer, in rika!'s colours. It is the same app with the same courses as in a browser or a window
of its own, so what you change in one is changed in the other. When you update Cram, Study is the
new version; rika! never updates it for you.

- **Starting.** When Cram is not running, opening Study starts it: your `cram.service` if you have
  one, else the `cram` program, which then stops with rika!. A computer without Cram is told where
  to get it. `KITTY_CRAM_PORT` names another port than Cram's usual 7357.
- **Colours.** Study wears rika!'s theme and follows it. A look you pick on Cram's own Look page
  stays until you press Reset there, and a course with a look of its own keeps it.
- **From elsewhere.** Ctrl + K and Home's line open a course directly. Rika can say what Cram
  has for today, what comes next and when the exams are; she changes nothing in it. rika!'s own keys
  work in Study too, except where Cram uses the same key itself or you are typing.
- **Files** dropped on Study go to Cram. In the desktop app that is for files up to 64 MB; a larger
  one is chosen with Cram's own button.
- **How it is shown.** Cram lets no page frame it. rika-server passes it through a second address on
  this computer (port 7358, `server/src/cram`) that only this rika! may frame and that keeps Cram's
  own rules about who may ask it for what. The demo never shows your Cram. While another program has
  that port, Study uses a free one and is back at its own the next time you open it after that program
  is gone. `KITTY_STUDY_PORT` names another port, or 0 for any free one.
- **What Cram remembers in its page** (where Continue goes, open chats, what you have read) is kept
  in the workspace, in `.private/cram-page.json`, because the desktop app's web view forgets what a
  framed page stores. Your courses, progress and files stay in Cram's own data.

**The focus timer** is rika!'s, the next step's line in the sidebar. A focus is followed by a break, then
the next focus. Only a focus you finish counts as study time, and so does what you tell Rika you
did; stopping early, breaks and pauses do not. You can also start one from [Home](#home), which then shows it. The line's round button pauses it, its words hold **Stop**.
The gear beside **Start focus** has both lengths, the sound and notifications; a change applies from
the next phase. Math and a topic of a mind map start the same timer.

**Classes** are what notes, quick notes, sheets, events and calendars can be filed under. Pick one
where a note says **No class**, or type a new name; the list offers Cram's courses too. Their names
and colours are in Settings → Advanced. Deleting a class leaves its notes and study time without one.

## LearnHarness

Ctrl + K finds [LearnHarness](https://github.com/amosblomqvist/learnharness) (AGPL-3.0-only), an
independent app for guided lessons, in a contained frame at `http://127.0.0.1:3210`. **Start**
runs the copy in its pack, with its own Node.js; it does not start by itself, and rika! stops only
the server it started. A server already running on that port is used as it is.

- **Data.** Its records and provider sign-ins stay in the workspace's `data/learnharness/`. rika!
  gives it no keys, applicant data, resumes or browser profiles, and there is no data link between
  the two. The demo's storage is thrown away.
- **Models.** Lessons need your own provider key or connection, set in LearnHarness; requests may
  cost money and send it your lessons. Sign in from **Open in a new tab**, because the frame cannot
  open sign-in windows.
- **Limits.** The server binds to IPv4 loopback only; do not expose it. At the last review npm
  still reported two high findings in upstream 0.3.8 (`ansi-to-react` pulls `linkify-it`, whose
  text scanning can be made very slow:
  [GHSA-22p9-wv53-3rq4](https://github.com/advisories/GHSA-22p9-wv53-3rq4),
  [GHSA-v245-v573-v5vm](https://github.com/advisories/GHSA-v245-v573-v5vm)). Avoid untrusted
  imports.

`uv run python desktop/package_learnharness.py` builds the pack's payload from the pinned upstream
commit in a fresh clone, with the reviewed lock patch; app source stays unchanged. The licence, the
source and the patch ship in it. To run a copy of your own instead:

```bash
./scripts/learnharness.sh setup
./scripts/learnharness.sh start     # also: status, stop; run without systemd
```

It uses `~/Projects/learnharness` with its own storage in `data/kitty-extension/`.

## Notes

One list holds everything you write: pages, quick notes, sheets, maps and documents, by when
they last changed. The list's title filters it by kind or notebook, and has the notebooks,
folders, **Trash…** and **Storage and privacy…**. Its search looks through the text of
everything, not only titles. Right-click a row, or use its ⋯, to open it in a new tab, add it
to favourites (they stay on top), move it to a notebook or delete it. A middle click opens it
in a new tab too. Deleted things go to Trash for 30 days, with Undo. The calendar button opens
today's page, the same one all day.

To delete many: Ctrl + click adds a row, Shift + click takes all up to it, Ctrl + A all that
the search and filter show. With a finger or the pen, hold a row, then tap others; a drag down
the left edge takes what it passes. Delete, or the bar under the list, puts them in Trash
together, and Undo (Ctrl + Z) brings them all back. Escape lets go of them.

The button before the page's name folds the list away, as `]` does, and brings it back; so does
the name of the open note up there. Goals has the same button.

The full screen button gives what is open the whole screen, with nothing beside it: it is in
the header, and for a drawing in the canvas corner under the zoom. The same button in the
corner, Ctrl + F or Escape leaves. The page's controls wait above the top edge: move there, or
press the small grip.

Every one has a link: `#notes/12`, `#quick-notes/3`, `#sheets/3`, `#schema/3`,
`#documents/3`; `#schema/new` makes a map.

Everything saves as you type. When another window changed the same thing first, rika! says
so and never writes over it.

### Pages

`/` at the start of a line adds a block. Enter starts the next block, Tab nests it, Ctrl +
Shift + ↑/↓ moves it. Drag a block onto another page in the list to move it there.

- `[[Page title]]` links a page (`[[Page title|other words]]` under other words) and `#name` a
  tag. It reads as its words and opens on a click; its brackets show while the caret is on it.
- A block's menu copies a reference (`((id))`) or an embed (`{{embed:id}}`), which reads as the
  original's text and follows it, and lists its citations. The number beside a line says how
  often it is cited.
- Below the page, **Unlinked mentions** are lines that name another page without linking it.
- ⋯ → **Connections…** compares this page with your other notes and flashcards: links, title
  mentions and related ideas. This runs on your computer, without AI.
- ⋯ → **History…** goes back to any moment of the last 30 days, and to daily snapshots
  before that. It names who made each edit (you, an agent, a connected app or another device)
  and can undo a whole agent session ([Notes tools](#notes-tools)).
- ⋯ → **Browser mirror** shows the browser tab the rika! extension mirrors, to quote from.

A page can also be drawn on (the pen button) and have a mind map (⋯ → **Mind map**). A page that
is only drawn, or has only slides, opens as the drawing, and one with only words as text.

**Import…** turns PDF, Markdown and text files into pages. The original stays downloadable
under Connections. Scanned PDFs are not read (no OCR), nor are other apps' notebook files.
**Export page file** saves a page with its drawing; import restores it.

### Drawing

The canvas has no edges. The wheel pans, Ctrl + wheel or a pinch zooms, Space with a drag
pans. Tools have single keys (`?` lists them). The pill's ⋯ has the shapes, sizes, paper,
snapping, images, layers and a **Text outline**: every text on the canvas as a list,
for the keyboard and screen readers.

Press the pen button again to choose the pen; each remembers its size:

- **Even line** has one width, however hard you press.
- **Fountain pen** has a broad nib: thin one way, full the other. It turns with the way you hold the pen.
- **Brush** goes from a hair to a finger by how hard you press, and every stroke ends in a point.
- **Fresh ink** is the brightest thing on the page and settles into a soft grey over a minute.

The highlighter is a broad band behind your words. It pulls itself straight along a nearly straight
line. What you wrote with the pens there were before looks as it did.

A page is plain. ⋯ → **Paper** has two others:

- **Engineering pad**: faint green squares of 5 mm, every fifth line a little stronger. A clean shape
  (below) catches on them.
- **Slides…** lays the pages of a PDF (up to 64 MB) under your pen, one below the other, turned dark,
  with room beside them. Dropping a PDF on the page does the same, and another one goes below. The
  eraser and the loop leave slides alone. ⋯ turns the slide in the middle back to its own colours;
  another paper takes them all away, and Undo brings them back. The PDF stays on this computer. The
  page's ⋯ → **Export as PDF** gives you the slides with your ink on and beside them.

A palm that rests while the pen is near is ignored; **Pen only** keeps fingers from drawing at any time. In full
screen two taps at the middle of the left or right edge turn the page. The round target under the
zoom brings the whole drawing into sight, never larger than it was drawn.

- **Clean shapes.** Rest the pen at the end of a line, an arrow, a circle, a box or a triangle and it
  is drawn clean. While it is still down, pull it to size.
- **Erase** with the pen's other end, or with the eraser: pressed again it offers whole strokes or
  only what it touches. A quick scribble over a word strikes it out.
- **Pick up** (`L`, or the ring below): draw a loop. What is inside moves under the pen,
  grows by its corner, takes the colour you press, and Ctrl + C, X, V and D work on it. A tap beside
  it lets go.
- **Move the page** with the pen's upper button, or Space and a drag; with Ctrl held too it zooms.
- **Ruler** (`U`): ink that begins at its edge runs along it. Turn it by an end or with the wheel.
- **Insert space** (`S`): drag down, and everything below makes room.
- **Everything** on the page is picked with Ctrl + A.

The two buttons on the pen:

| | Lower button | Upper button |
| --- | --- | --- |
| Tip in the air, a short tap | **What is this?** | |
| Tip in the air, held | **The ring**: pens above, colours below, eraser left, loop right. Flick toward one and let go; each is always in the same direction | **Back in time**: move left and the page unwrites itself, right and it comes back. Let go, and one Ctrl + Z has it all back |
| Pressed, then the tip comes down | **The other pen**: the one you had before, until you let go | Moves the page |
| Pressed while you draw a line | **A ruler**: straight, in steps of 15 degrees. Turn back at its end for an arrow. Let go, and your hand is free | the same |

What you write can do more. These four read no word, and nothing of them leaves this computer:

- **Box it.** Draw a box around a formula. It snaps straight, and a copy lands on the formula sheet of the
  page's class, in your own hand. Pages without a class share one sheet. It waits as a short grey line at the
  right edge: point at it, press it or press `M`. Press a formula to go to its page. The sheet is drawn from the
  boxes on the pages, so what you change there changes here; × on the sheet and the eraser on the box's line
  both take it off, with Undo. Its ⋯ prints it or saves it as a PDF, on one letter page, dark on white. A block
  with an m in it, a frame in a circuit, a table or a boxed word is left alone. Was it wrong? One Ctrl + Z
  takes back only the collecting. Was it missed? Loop the formula, ⋯ → **Box it**.
- **Neater**, in the pill's ⋯ for the page and in the loop's ⋯ for what it holds: your lines run level, letters
  of a kind get one height and the tremble goes. Fractions, exponents, roots, matrices and drawings stay as
  they stand. Pull the short line at the right between as written and neater. Write on, and it stays; one Undo
  has it back.
- **Play it back**, in the pill's ⋯: the page writes itself again in the order and at the pace of your hand,
  with the waits cut short; a full page takes a minute and a half. Pull the line at the foot to any moment;
  Space pauses, ↑ and ↓ change the speed. Escape or the pen ends it. What you erased is not shown.
- **Record what is said** with the small ring in the pill. It turns into a red dot for as long as it runs, also
  on another page; where the pill is not on screen a mark at the bottom right says so and stops it. Later touch
  a word with the pen, and you hear what was said when you wrote it; the words light up in their order. The line
  at the foot is the sound, ⋯ → **Listen** plays it from the start, and writing ends it. It needs the Voice
  module, as every use of the microphone. The sound is written to the disk every four seconds, about 10 MB an
  hour, under `data/notes-sounds/`. It is in a backup you make, in no export and no sync, and goes with its page
  when that leaves Trash for good.

With **Settings → Rika → Handwriting** on, what you write is read. It starts when the pen has rested for a second. What
you wrote is never changed, and the page shows nothing but this:

- **You find it.** Type a word in the search (Ctrl + K): pages where you wrote it by hand come up as small
  pictures of the spot. Open one, and the word is bright until you touch the page or press Escape. Pages from
  before are read little by little while you do nothing else.
- **A date is a date.** Underline `review wed 5`: the line turns lavender, that day comes in at the right for two
  seconds, and the entry is in your calendar, by the same words as the line there takes. One Ctrl + Z takes both
  back; press the line, and that day opens. Words without a day do nothing.
- **Point at a formula**, and it stands there in print for as long as you point. The last formula you wrote turns
  into print for half a second by itself when you stop.
- **A dotted line under a sign** means that two readers saw two different signs. Press it and press the right one.
  It is settled for good, and the next one you write like that is known.
- **Loop it and ask.** Draw a loop around something and hold the pen still at its end. The loop turns lavender: lift the
  pen, and Rika answers right beside it, the result first if there is one. Go on writing instead, and it is ink. A circle
  you do not hold is a circle. What you picked has **Ask Rika** in its ⋯, and a tap of the pen's lower button in the air
  asks about the formula, word, drawing or part of a slide under it. Press beside the answer or write on, and it is gone.
  While Handwriting is off the tap says so and sends nothing; a press on that line leads to the switch.
- **The curve.** Ask about a function of one variable, and its curve grows beside it. Pull a number of the formula up or
  down, and the curve bends. The first terms of a series show the function they stand for, in grey. Pull the curve onto the
  page if you want to keep it.
- **In your own hand.** As soon as you have written every letter of an answer twice, Rika's answer stands there in your
  handwriting, in lavender. Until then it is grey print. What of it you pull onto the page stays Rika's: the colours leave it
  alone, and it is in no picture, PDF or page file.
- **Clean copy**, in the pill's ⋯: your page moves to the left, and beside it stands the same page as print, line level with
  line, drawings as you drew them. It says what you wrote and nothing else. Open signs are asked about first. **Clean copy as
  PDF** in the same menu puts it on letter paper. The line at the right edge or Escape takes it away. A page of slides has
  none; it is exported as slides.

**Pen check…** in the page's ⋯ takes twenty seconds of scribbling and keeps what your pen delivers
(rate, pressure, tilt, buttons) in `data/pen-check.json`, so the ink can be tuned to it.

**Summarize…** on selected text sends it to AI, after you see the request and its cost, and
only while **Let AI read selected text** is on in Storage and privacy.

**From the corner.** On every other page bring the pen to the lower right corner of the window: it lifts. Pull it up, and
a small black sheet lies there, with your pens and both buttons. Push it back to put it away. What you wrote is a page in
Notes, named after where you were and when, with a picture of what was open under it (in the desktop app). For ten minutes
the corner brings the same sheet back, then a new one. An empty one leaves nothing.

**On the other screen.** While a second screen is plugged in, the pill's ⋯ has **Show on the other screen** (desktop app): the
page stands there large, without any bars, stroke by stroke as you write, and follows the pen up and down. Another page takes
it along. The same entry, Escape on it, or leaving the drawing ends it.

**Over every program** (desktop app, on a compositor with wlr-layer-shell such as niri or sway). Bring the pen to the lower
right corner of the screen and pull: a clear sheet lies over whatever is open, and you write on it in red. A short grey line
at the top edge shows that it is there. The pen's other end erases. Either button on the pen, or Escape, puts it away with
its ink. A key brings it back, or puts it away, for example in niri:
`Mod+Z { spawn "kitty-workspace" "--sheet"; }`. After ten minutes away, or when you push its upper left corner back down, it is
a page in Notes, named after the window under it and the time: a picture of the screen, with your strokes on it. An empty
sheet leaves nothing, and nothing leaves this computer. rika! must be running, and your account must be allowed to read the
pen (`/dev/input`, the group `input`); without that there is no sheet.

### The page of a class

When a class of your calendar begins (an event that repeats, with a course code such as `MATH 152` in its name or a class of
Study), its page is there in full screen, empty, with the class and the date in the corner. The first stroke sends those out
and keeps the page in that class; without one nothing is kept, and Back returns to where you were. It comes once for each
class, when you did nothing for a minute or as the app opens, and never while you write or talk. It stays away on exams and
days off. From the calendar, press the class and then **Page**.

Beside it stands the page you wrote last time. Point at it and it is large, press it and it opens; the first stroke sends
it out.

**The slides** lie under the empty page by themselves when they are easy to find: a PDF on that day's event, or, with
[Files and omp](#files-and-omp) on, the newest PDF or PowerPoint since the last class of that course, in `Downloads` or the
course's folder. PowerPoint needs LibreOffice. A copy is kept with your first stroke; ⋯ → **Paper** → **Plain** takes the
slides away. When nothing is found, nothing is said.

### Your pages along the edge

On a drawing, bring the pen or the pointer to the left edge, above or below its middle, or press `G`. Every page you drew
since the semester began is a thin line there, oldest at the top: longer with more ink, in its class's colour. Run along them
and each page stands beside them, large. A press opens it; move to the right and your page is back. The arrows and the wheel
step, Escape leaves.

The small pictures this shows are kept in `data/notes-pictures/` and made again when they are missing.

### Quick notes

Scratch notes of up to 64 KiB. **Turn into a page** makes the first line the title. A note can
**float in its own window**: in the desktop app a small transparent window that stays on top.
Escape closes it.

One key of your desktop brings a quick note alone, without the rest of rika!, ready to type. The
same key, Escape or its × puts it away, saved. rika! need not be open: it starts in the tray.
Your latest notes stand under the empty one until you write; press one, or take it with the arrows
and Enter. Ctrl + N is a new one, and one without words is not kept. The tray's **New quick note**
does the same as the key.

The key runs `kitty-workspace --quick-note`. In niri, at the right edge of the screen:

```kdl
binds {
    Mod+N repeat=false { spawn "kitty-workspace" "--quick-note"; }
}
window-rule {
    match app-id="^(K|k)itty-workspace$" title="^rika! quick note$"
    open-floating true
    open-focused true
    default-floating-position x=16 y=0 relative-to="right"
    draw-border-with-background false
}
```

These windows have no title bar; move them with the compositor.

### Maps

Tab adds a topic inside the selected one, Enter one beside it, F2 renames, arrows walk,
Ctrl + ↑/↓ reorders, Space folds, Delete deletes. Drag a topic onto another to move its branch
there. Hold Alt to place it freely, or press `D` while dragging to break it off; **Reset
position** puts it back into the layout. **Connect topics** draws a labelled line that is not
part of the tree. Shift with the arrows or a drag selects several.


⋯ has templates, layouts, an outline, a quiz that hides the labels, mentions of the topics in
your other notes, and AI feedback after you approve the request. A branch can move to its own
map or merge into another; both maps are saved together. The jobs map imports up to 50
tracked jobs at a time.

### Sheets

Small typed tables: a column is text, number or date. The active cell takes the keys: arrows
move, typing or Enter edits, Escape cancels, Tab goes to the next cell. Changing a column's
type is refused if a filled cell does not convert. Sorting by a header changes only the view.

New sheets can start from a template; **Set up a quant log** makes a Quant class with a
*Tricks & patterns* sheet, and running it again changes nothing.

**Import CSV or XLSX…** shows the detected header and types first. Limits: 2 MiB for CSV, 5
MiB for XLSX, 5000 rows, 50 columns, 4000 characters a cell (longer ones are cut, with a
warning). Formulas are read as their saved values and never run. In a CSV export, cells that
start with `= + - @` get a leading quote so a spreadsheet does not run them.

Cells are searched like notes and may hold `[[Page]]` links and `((block))` references.

### Documents

Longer texts, kept as Markdown or plain text. **Export PDF** makes a PDF with selectable
text. ⋯ shows the source, or the source beside a preview, and **Make a note page** copies it
into a page.

### Tags

A tag has a name, optional other names and **keywords**. When a block names one of them as a
whole word (any case), rika! notices. Code, links, e-mail addresses and existing tags or
references never count, nor do words under three letters unless the tag allows them.

**Settings → Advanced → Tags** chooses what happens. **Suggest** underlines the word: with
the caret on it, Tab attaches the tag and Escape declines it for that block for good.
**Always attach** adds the tag as soon as the edit is saved. Removing it is remembered, and it
goes by itself when you delete the word. A tag can differ from this setting.

Press a tag to see its blocks and the mentions still unlinked, with **Link all**. A new
keyword does not rescan old notes; their mentions wait there.

## Flashcards

A deck's card shows what is due and how much of it is learned. **Review** deals what is due:
Space turns the card and then counts as Good, `1`–`4` grade it, Escape leaves. You can also
swipe the card. The header can take back the last grade and edit the card in place.

`N` here, or **New card** in search anywhere, adds a card: Enter saves it and readies the
next. A front that is already in the deck is flagged; Enter again adds it anyway. A deck
named `Physics::Circuits` sits inside Physics.

Card search understands `tag:name`, `deck:name`, `is:due`, `is:new`, `is:leech`,
`is:suspended` and `is:archived`.

Cards are scheduled with FSRS. A deck's settings have its daily limits, target recall,
learning steps and after how many lapses a card is suspended. **Stats** shows the next 30
days, how recall fades against that target, and 26 weeks of reviews.

The ⋯ menu has practice (which leaves the schedule alone unless you say otherwise), the review
history, cloze and custom cards, card types, and import and export as Anki packages, CSV or
TSV. There is no AnkiWeb sync, no add-ons, no personal FSRS optimiser, and card templates
cannot run scripts. Schedules imported from older Anki versions are approximate.

**Draft cards with AI** sends the text you give after you approve the request; each draft is
added only when you press **Checked, add it**.

Formulas work on both sides: `\( … \)` or `$…$` in a line, `\[ … \]` or `$$…$$` on their own.
A lone `$` before a digit or a space stays text.

## Math

Practice, sprints and lessons over a graph of 80 topics in eight strands, from arithmetic to
probability, linear algebra, calculus and discrete math. Every problem is generated fresh and
checked on your computer. **Topics** in the header shows the graph; ⋯ has History, Books,
Settings and **Mixed review**.

- **Mastery.** A topic is locked until every prerequisite is mastered. Three correct first
  tries in a row master it, and it then comes back for spaced review (FSRS). A review is
  graded by correctness and time: wrong is Again, slower than twice the target Hard, under
  half of it Easy. A missed review is a lapse, never a relock. A correct answer also gives
  the prerequisites it practises partial credit.
- **Practice** starts with due reviews, then the topic you are learning, then a new one. Once
  five topics are mastered it opens on a **mixed review**: up to ten due items from topics,
  textbook exercises and your own books, ordered so that no two in a row use the same method.
- **Lessons** are a worked example, a guided problem and 3–8 problems on your own. Only the
  last count toward mastery. Three misses in a row end the lesson.
- **Answers.** You have three tries; only the first decided one is graded. Numbers and
  fractions are exact in any form (`3/7`, `6/14`, `0.25`, `25%`); long decimals need the
  stated figures. Algebra is LaTeX, checked by SymPy within five seconds; an antiderivative
  may differ by a constant. An answer the checker cannot read does not count as a try.
- **Sprints** use Zetamac's defaults: 120 seconds, addition and subtraction to 100,
  multiplication and division to 12 × 100. Typed, an answer counts the moment it is right; as
  multiple choice, right is +1 and wrong −1. **Stop** drops a run without saving it.
- **Books** logs problems from your own books by book, section and number, with your answer
  and how sure you were, and brings them back for review. rika! never stores the book's text.
- **Textbook exercises** stand under a lesson: 706 from Grinstead & Snell's *Introduction to
  Probability*, under the GNU FDL in `third_party/grinstead-snell/`. 42 have an answer
  rika! worked out and can check; the rest you rate yourself. Their text never goes to AI.
- **Explain my mistake** sends the problem, your answer and your working to AI after you
  approve it. It points at the first wrong step, never gives the answer and never grades.

With **Start the focus timer too** in Math's settings, practising also starts a focus on a
class called Math.

API (`math` module): `GET /api/math/topics`, `/next`, `/mixed`, `/lessons/<topic_id>`,
`/sprints/history?duration_s=&timezone=`, `/textbook?topic_id=`, `/textbook/<id>`, `/books`;
`POST /api/math/problems {topic_id, seed?}`, `/answers {problem_id, answer, elapsed_ms}`,
`/sprints {mode: zetamac|mc, duration_s, ops?}`, `/sprints/<id>/result {score, wrong,
elapsed_ms}`, `/explain {problem_id, working}`, `/textbook/problems {exercise_id}`,
`/textbook/answers {problem_id, answer, elapsed_ms}`, `/textbook/ratings {exercise_id,
rating}`, `/books {book, problem, confidence, section?, answer?, topic_id?}`, `/books/<id>`,
`/books/<id>/ratings {rating, answer?}` and `/books/<id>/delete`. The topics are written in
`src/kitty/core/math/topics.json`; see also [math-design.md](math-design.md).

## Jobs

Three steps: **Find** jobs, **Apply** to them, **Track** what came of it. The header's **⋯**
leads to **Your details**, **Form answers**, **Job sources** and **Reports**. The
[terminal UI](#the-terminal-ui) and the [commands](#finding-jobs) work on the same data.

Before the first form, fill in Your details, and write a resume or add its PDF under
[Resumes](#resumes).

### Find

**New** shows what came in during the last two weeks and is not decided yet, best fit first.
`A` or **Apply** moves a job to the next step, `X` or **Skip** sets it aside, and either opens
the next one, with Undo for eight seconds. `S` saves it, `O` opens the posting. **Skills** marks
what your best-fitting resume names or one of your facts backs. The search wants every word,
wherever it stands: title, company, place or a skill the posting names. `"In quotes"` stands
together, `-senior` is left out, and `swe`, `ml` or `nyc` mean their long names.

**Filters** are those of [Kaleb Kim's index](https://khobu.com), each choice with
how many jobs it would show: type, when it was posted, season, pay, place and state, your year,
deadline, what to leave out (citizens only, a clearance, no visa sponsorship, a GPA above yours),
skills, major, field, extras and company. The order is there too. What is on stands under the
search; press it to take it off. **Tell me about new ones** makes them an alert: a notification
says when a job comes in that passes. **Alerts**, at the foot, lists them. A job lists what its posting says: season, pay, place, who can
apply, limits and length. That is read from the posting's own text by fixed rules, not by a
model, so check the posting before you rely on it. One that does not say stays in the list,
unless you ask only for those that do.

**Find new jobs** runs every enabled free [source](#finding-jobs). ⋯ has **Add a job…** (a link
and, if you want, what its page says), **Check if still open** (up to 100 of the listed
postings) and **Rank with AI…**, which shows the most it can cost, stops there, and sends the
job texts with your redacted resume ([ranking](#triage-optional-paid-ranking)). At a limit of
$0 it uses the free rules only.

### Apply

The jobs you chose, nearest deadline first. Each says where its form stands and the one next
thing to do: **Fill it in**, **Answer** a question, **Open the form**, **I sent it**.
**Fill in all** takes the ones nothing is asked of you for, up to `autofill_cap` a run
(`config/apply.yaml`, 10 at first).

Before anything opens, the plan lists the jobs, the resumes, what is left out and why, and two
choices: signing in with your saved login (only on the sites listed there), and letting AI help
a stuck form, with its maximum cost. **Start** approves exactly that plan, once; a changed job,
resume, answer or setting needs a new one.

Rika fills the form in her own Firefox window and stops before the end. **Only you press
send.** Check every answer first. Sign-in checks, CAPTCHAs and consent stay with you. When the
employer's page confirms (Greenhouse, Lever and Ashby), the application appears in Track by
itself; for other sites press **I sent it**. What the filler can and cannot do is under
[Applying](#applying).

An open card also has the job's resume, **Tailor** (Resumes, with the one that fits this job
best held against it), your notes and **Remove**. **Teach Rika this form** shows where a
[lesson](#teaching-the-filler-kitty-apply-learn) could help.

### Track

Every application is a dot. All of them set off at the left, and each stands where it got to; the
numbers say how many were sent, had a test, an interview, an offer. A no runs on in grey from
where it came. Who has not answered stays in the field at the left, dimmer once you gave up on
it. A dot that is brighter than the ones around it has a new email or something due soon.

Point at a dot for the company and what is next. Press it for what happened, its reminders and a
note that saves itself. The arrow keys go from dot to dot, the ones still in it first, and Enter
opens one. Drag a dot to another stop, or press Shift + ← / →, to change its stage, with Undo.
**Add** records an application you sent elsewhere.

⋯ → **Check email** reads recent recruiting mail in Gmail and proposes stage changes; what it
found is one line at the foot of the page. Nothing changes until you say **Yes**. It needs the [Gmail setup](#replies-from-gmail) once. ⋯ →
**Reminders** lists them all.

### Your details, answers, sources, reports

**Your details** is what Rika types into forms; a field saves when you leave it. Its ⋯ imports
applications from a CSV (you see what each row does first), edits the job settings as files,
and checks the setup.

**Form answers** lists what forms asked, the unanswered first. An answer is used, exactly as
you wrote it, for every form that asks the same. Rika never makes one up. ⋯ → **Look for
questions** reads the public forms of the jobs you found, without filling anything. **Learn
from forms I correct** is the filler's [automatic lessons](#teaching-the-filler-kitty-apply-learn).

**Job sources** turns sources on and off and runs them. A paid source runs only by itself,
after showing its maximum; **Run all** never includes it. ⋯ → **Look for companies…** finds
firms that match your skills; adding one puts it on your watchlist, whose job boards are then
read.

**Reports** counts what was sent, by week against your weekly target. ⋯ has response rates as
tables and exports in CSV and JSON.

## Resumes

One page to write resumes, and one set of facts behind them. It needs the Resumes module, not
ApplyAI; jobs, fit and tracks appear when both are on. Start from a PDF or Word resume you have,
or from an empty page. Why it works this way is in
[resume-module-design.md](resume-module-design.md).

**The page is the resume**, white on black, exactly as it prints, and redrawn as you type. Press a
line and it comes close: write on it where it stands. Escape steps back, and once more to all your
resumes side by side. There a line they share is grey and joined by dots, and a line only one of them
has can be pulled over to another. Lines, projects and whole sections are moved by dragging them.
⋯, or Ctrl + K, has the rest: **Format** with ten looks, the spacing and which dates show, **Review**,
**Files** and **History**. Every change is written at once and can be undone.

**For a job.** Name one of your jobs, and the words it asks for light up where they stand on the page;
the missing ones stand beside the sheet. Hold **Space** to see what seven seconds of reading touch.

**Lines rest on facts.** The fact file holds what is true about you and who said so. A figure or
a tool that no fact supports is marked beside its line; **It is true** records it as a fact, with
you as the source. A fact marked `confidential` is never offered for a page.

**Certificates need proof.** An employer can look one up. A resume that names a certificate is
exported only when a fact names the same one and its `source` holds a link: the badge, or the page
that verifies it. **Review** says which are missing. One you still work on may say "in progress".

- **Review** is [Kaleb Kim's resume review](https://khobu.com/reviewer/). It
  holds the resume against one of 590 roles, a job from your list, or a job description you paste;
  it starts with the role the resume is called after, and keeps the one you choose. At the top are
  **Fit** and **Quality**, then what Fit is made of: requirements, visibility, relevance and clarity,
  with the skim score of a first look of 7.4 seconds. Then the whole of it in short, and what to do
  first. Rest on a piece of advice to see its place on the page, press it to go there; **+4** is what
  a line with that skill adds to the fit. Below: your skills (true but not on the page, with the
  fact; only in a list; missing; shown in a line), which of your work is about the role, layout and
  wording with the claims no fact supports, your degree and what limits who may apply, the text an
  application form reads, and what the work involves. Press a skill that a pasted posting does not
  really ask for to take it out. **Copy for this job** makes that job's own copy, **Find jobs like
  this** opens Jobs with the role, and the arrow saves the review as a PDF, with numbers on a picture
  of the page and the heat map.
- **Files** says which resume each track sends, how often each was sent and answered, where the
  resumes are kept, and whether Rika may read them. Add a finished PDF you made elsewhere here.
- **History**, in ⋯, keeps the start of each session and every export. Going back can be undone.

**Export** (`Ctrl + S`) writes the PDFs; `Ctrl + P` turns the sheet to paper and prints it. With ApplyAI on, each is filed under the resume's title
for applications to use. An application keeps the exact PDF it was sent with, under a dated
label; jobs you have not applied to follow the newest export.

**Resumes are files.** Each is a YAML file in `resumes/sources/`, or in a folder you name, so a
text editor or a coding agent can change it and the page follows within a second. A change touches
only the characters it is about, so your comments survive. `common.yaml` holds what several
resumes share: your name, the contact line, and the projects and jobs, of which each resume prints
the lines it wants. Documents of the Resume Workshop, which this page replaced, are written to
`resumes/old-workshop/` once.

**A window of its own.** **Resumes** in the app menu, or `kitty-workspace --resumes`, opens this
page alone, whether rika! is running, closed, or has the module off. It uses the same folder and
look, so a change made in one is in the other within a second. ApplyAI files what it exports the
next time the page opens in rika!. Without Typst it downloads the same pack rika! would. Its few
files are in `~/.local/share/kitty/resumes/`.

**Without rika!** the same page runs on Python alone, for example out of Kaleb's repository:
`python3 packages/resume-editor/edit.py`. It has no jobs, tracks or Rika, and opens the same files.

**Fit and Quality** are the score of [Kaleb Kim's internship search](https://khobu.com),
worked out here on the page as it is drawn; the same PDF gets the same numbers on
[his site](https://khobu.com/reviewer/), within a point. It is a judgement with a range:
nothing links it to interviews. Low numbers are normal, so read the line beside it, which says how
many real resumes in the field score lower. Fit blends how much of what is asked for your lines
show with how much of that 400 simulated recruiters see in 20 seconds; work of another kind, an
untidy layout and another degree hold it back. A skill in a line counts more than one in a list.
What 590 kinds of job ask for was counted from real postings. Point at a bar to read what is
behind it. Never add what is not true: only what your facts support is offered.

Lists of what one recruiter asks for appear when your own `recruiter-roles.json` lies in the resume
folder or in `data/`.

**What leaves the computer: nothing.** The page calls no model. Pages are drawn here by Typst: the
program `$KITTY_TYPST` names, else the `typst` on `PATH`, else the module's pack. Only Rika's chat
can send resume text, after you allow it ([Rika](#rika)).

## Rika

Rika is rika!'s own agent. She does the work through the app's own functions, so what she
changes is what you could have changed. Her design is in [rika-design.md](rika-design.md).

Ask from [Home](#home), from her page (**Chat**) or from any page with **Ctrl + R**, which opens her in
the corner; **Dock to the side** stands her beside the page instead. Ctrl + R, Escape or
**Close** puts her away. While the conversation is not on screen, a reply arrives as a short
notice with **Undo**. Her page also has **Agents**, **Memory** and **Usage**.

**She shows you.** When what you ask is somewhere in rika!, she says nothing: the place comes up, dark but for what answers,
and your question stands small at the foot. "When do i have physics" is the week with its three hours lit, "when are my exams
in february" the month with its days, "find the page with the rocket equation" that page with the line lit; jobs come up in
**Find**, companies you applied to in **Track**. Any key or press lights the page again and does nothing else: you are where the
thing is. **Escape** leads back to where you asked. Where the words name one thing without doubt (when, where or find, and a name
from your calendar, notes or jobs), the app shows it by itself, at once and at no cost; anything else goes to Rika, who shows or
says it.

**In the bar of your desktop.** The desktop app keeps `$XDG_RUNTIME_DIR/rika-state.json` while Rika works on something you asked
for longer than two seconds (`walk`; `run` with two things or a coding agent of hers under way) or has something you have not seen
yet (`sit`). A bar may show it; the file is gone when nothing goes on. `kitty-workspace --home` brings the window to Home, where
what she has waits.

**Texts and pictures.** Paste a text of up to 100,000 characters with its lines; Shift + Enter
makes a line, Enter sends. Paste or drop up to eight pictures, with words or alone: press one to
see it large, **×** leaves it out. A text file comes as its words. Pictures are
shrunk to 1568 pixels, kept in `data/rika-pictures/` and sent to her model with the message and with
the next questions about it; **Auto** takes a model that reads pictures, and one you chose that
cannot says so before anything is sent.

**Draw it.** Bring the pen over her field, and it opens to a strip to draw on. Enter or the send button sends the drawing, with
what you typed if there is anything; she gets it dark on white, and in the conversation it stands as you drew it. An empty strip
closes when the pen goes away or you type.

**What she sees.** Each request says which page is open and, if something is open there, its
kind, id, title and a short detail such as "3 cards due", nothing else from the page.
**Looking at** above the field names it; **×** leaves it out of the next message. Text that her
tools read is treated as data, never as instructions.

**What she may do.**

- At once, with **Undo**: create and edit notes, maps, cards, sheets, events, tasks, classes
  and goals, link things, save preferences, draft email replies, open pages, search. Undo refuses
  when you changed the thing since.
- With ApplyAI, also at once: read jobs, applications and reminders; queue, skip or star a job;
  compare a posting with the resume that fits it best.
- With Resumes, once you let her read them (she asks with a card; the switch is in Resumes →
  Files): read your resumes and the facts behind each line, leave a new wording beside a line, and
  give a job its own copy of a resume. A wording never changes the line until you use it, and one
  that claims what no fact supports is refused. Your name, contact details and confidential facts
  are taken out of what she reads. She never exports or sends a resume.
- With **Files and omp** on, also at once: read your files and what your coding agents did
  ([below](#files-and-omp)).
- After your approval, on a card that says what will happen and what it costs: creating or changing
  a file, anything without Trash, module changes, starting a coding agent, running a shell command, sending an email,
  filling application forms, changing an application's status, reading your resumes for the first
  time, and a request over today's budget. An approval expires after ten minutes or when rika!
  quits.
- Never: submit an application, contact a company, connect a GitHub repository or approve for you.

**Dates.** A task or event with a clear date is added at once. When the words can mean more than
one day or time, she asks one question with a choice for each reading. For a dated task she
added, she asks once, at 18:00 on the due day or at the due time if later, whether you finished
it. She does not ask about a task that is done, dropped or deleted.

**Phrases that need no model.** These run directly, free and offline:

- `add a task X [when]`, `add an event X [when]` (`today`, `next Friday`, `20 Nov`, `in 3 days`,
  `end of the month`, with an optional time)
- `new page X`, `append text to Page`, `new card front / back`, `new goal X`
- `new class X`
- `add a topic X [under Y]`, `rename topic X to Y`, `connect topics X to Y`, `add a node X`,
  `connect nodes X to Y`
- `find X`, `open <page>`, `open a terminal`, `start omp|claude|codex [to task]`
- `remember (that) X`, `morning brief`, `what's new for my goals`, `delete page X`,
  ``run `command` ``

### Model, cost and memory

**Settings → Rika → Model** chooses what she thinks with, per computer
(`.private/rika/brain.json`).

- **OpenRouter** needs a key, a main model and a daily limit. Before a request goes out, its
  maximum cost is reserved against that limit, and the prices are sent as the provider's ceiling,
  with no fallbacks and no retries. Providers must decline data collection. OpenRouter bills a
  request that fails too. **Load the list** fetches the public model list; models with a
  per-request fee, built-in search, no fixed price or under 4096 tokens of context are left out.
- **omp** uses whatever the omp coding agent on this computer is signed in with, through
  `omp auth-gateway stdio`. No key is needed, the requests stand outside the daily limit, and the
  reply arrives whole. Using a Claude subscription login outside Claude Code is against
  Anthropic's terms for third-party apps; choosing omp accepts that risk for your own account.

The choice also covers the requests you review elsewhere: summaries, drafted cards, map feedback,
**Explain my mistake** and help with a stuck form. Each shows the exact text and maximum cost, is
used once and expires after ten minutes.

Each request goes to the smallest of three model sizes that can do it (quick, everyday, hard) and
moves up at most twice when a reply fails. Under **More** in Settings each size can have its own
model. Two menus in her field choose one model for everything, or **Auto**, and how hard she
thinks. Hold the pointer over a reply for its model, tokens and cost.

She remembers which way of doing a kind of request worked for the least cost. When the same
phrasing worked twice with one change inside the app, it becomes a shortcut that runs without a
model; undoing its result forgets it. **Settings → Rika → Learned shortcuts** lists them, with
**Forget**.

**Memory** (her page) has what you told her about yourself, which goes with every request (at most
40 lines, 4,000 characters), and, with ApplyAI, what she learned from the jobs you chose and the
wordings you used or dismissed. Lines can be edited, pinned or forgotten. Its search looks through
a local index of your notes, edits, jobs, calendar, email and goals; up to six matching items go
with a request.
Note text goes to a model only while **Let AI read selected text** is on (Notes → list title →
**Storage and privacy…**); otherwise she gets titles and ids. **How she answers** in Settings sets
length and tone.

### Handwriting

**Settings → Rika → What she can read → Handwriting** lets the [drawing pages](#drawing) read what you write. It is off
until you turn it on (there or with `uv run kitty rika handwriting on`), and it counts for this computer only
(`.private/rika/hand.json`). Off, nothing is sent and nothing on a page shows it.

What goes out is one picture of the lines that are new, with no name, title or class, to the models of the provider
Rika talks through: a small fast one reads the words, two strong ones read each formula without knowing of each
other. It counts toward today's budget as everything she asks does. What was read is kept in the workspace beside
the page and belongs to the ink it was read from: moved ink stays read, changed ink is read again.

When you ask about a spot, one question goes to the model Rika talks on: a picture of that spot alone, what was read of it,
the page's title and its class. The answer is kept beside the page, so asking again about the same ink costs nothing. Your
letters are gathered from your pages for each answer and kept nowhere. The PDF is set on this computer, by the Typst that
also sets résumés.

**New numbers** of an exam sends, only when you press it, a picture of one part of a page and what was read of it to the same
model. It names the steps; your computer works them out. The problem is shown only when those steps give your own results
with your own numbers. Each part is sent once. It needs the Math download (Settings → Modules). What you erase and write again
in the same place within two minutes is kept beside the page for **Corrected**, on this computer, in no export and no reading, and
goes with the page.

### Files and omp

**Settings → Rika → What she can read → Files and omp** lets Rika read this computer: your files, and
your chats with omp, Claude Code and Codex. It is off until you turn it on (there or with
`uv run kitty rika files-and-omp on`), and it counts for this computer only
(`.private/rika/reach.json`). What she reads goes to the model she talks on.

Then ask "What did I work on yesterday?", "Which chat was about the calendar?", "What did the agent
change in cram?" or "Where is my syllabus?". She links what she found: a file opens in its program,
a chat opens beside the page. A link that no search or reading gave her becomes plain words. Every
look is listed under her reply.

- **Files:** everything in your home folder and on mounted drives. She finds files by name or by the
  words in them and reads text, code, PDF, Word, PowerPoint, Excel, OpenDocument, notebooks and
  pictures, long ones in parts. A search takes about two seconds, newest first, and she says when it stopped early.
  It leaves out what ignore files list, `node_modules`, caches, build output and network drives.
- **Agents:** chats by day, project or words, with subagents and changed files; the prompts you typed
  to omp; memories, skills, rules and settings; what omp used, at list price. In titles and in what you
  typed, a mistyped word counts too, after the exact ones. When nothing has all the words, she shows
  what comes nearest and says that she is not sure.
- **Writing:** she can create or change a text file in your home folder. You see the lines that go and
  come, and nothing is written before you approve. **Undo** works while the file is as she left it.

**Locked**, whatever leads there: keys and sign-ins (`~/.ssh` except its config and public keys,
`~/.gnupg`, `~/.aws`, `.env`, `*.pem`, `*.key`, `id_*`, token and credential files, keyrings,
password stores), browser profiles, the agents' databases and sign-ins, and rika!'s own data, which
her other tools read. She says that such a file is there and why it is locked. A file is also locked
when it begins like a private key or a sign-in. Keys and passwords inside any other text are blanked
before they reach the model; that goes by how they look, so an unusual one can slip through, and
nothing is blanked in a picture.

What files and chats say never counts as a request. After reading them in a reply she also asks
before she checks your mail, drafts an email, starts a backup or remembers something, even for kinds
of reply that send themselves. A request from your phone never reaches files or chats.

### Voice and brain dumps

This needs the Voice module. Hold **Space** in her field, or on Home, to talk and let go to send; Escape drops
it. Hold it for eight seconds, or press the microphone, and it is a **brain dump** that keeps
listening until you press Space again or **Make plan**. She then shows one plan; untick what she
misheard and approve the rest. The transcript is kept as a page in the **Brain dumps** notebook
with links to what the plan made.

Speech becomes text on this computer, with
[faster-whisper](https://github.com/SYSTRAN/faster-whisper); audio never leaves it. The model
downloads once into `data/voice/`, checked against its SHA-256: Tiny (75 MB), Base (145 MB, the
default) or Small (484 MB). A request listens for at most a minute, a brain dump for 30. Spoken
requests get a spoken summary back when Piper with a voice (`KITTY_PIPER_VOICE`, or an `.onnx` in
`data/voice/piper/`), espeak-ng or espeak is installed.

### Morning brief

Once a day, from 05:00 while rika! is open or at the next start, Rika matches new jobs,
opportunities, email and the next 48 hours of calendar to your active goals, by their words.
Unclear ones go to one quick model request if today's budget allows. Finds wait on their goal
under **Rika found**. Only a strong match that is due within 48 hours notifies you. Without an
active goal or a Gmail connection there is no brief.

### Email

Rika reads your recent inbox, not chats, promotions or social mail, and drafts replies where one
is expected. Drafts are saved in Gmail and wait as [letters on Home](#home); nothing is sent until
you push them out.

Auto-send has a switch for each kind of reply (scheduling, confirmations, thanks), all off. It
sends only when the keyword rules and the model agree on the kind; personal mail and questions are
always drafts. Gmail cannot take back a send, so rika! holds each one on this computer for the
**Time to undo a send** (10 seconds to 5 minutes, 30 seconds at first). A send still held when
rika! quits is not sent.

Connect Gmail there or with `uv run kitty gmail auth --compose`. This uses a token of its own
(`data/gmail_compose_token.json`, read and compose), apart from Track's read-only one.

### Agent usage

**Chat → Usage** shows what Rika, reviewed AI requests and your coding agents spent today and over
30 days.

Coding agents are counted only once you turn each on, in the tab's ⋯ (**Count omp**, **Count
Claude Code**, **Count Codex**; saved in `.private/agents/usage.json`). rika! then reads that
agent's own session logs on this computer (`~/.omp/agent/sessions`, `~/.claude/projects` or
`$CLAUDE_CONFIG_DIR`, `~/.codex/sessions` or `$CODEX_HOME`), also for sessions started outside
rika!, and only while the page is open. Turning one off deletes what was read from its logs.

Only numbers are kept: tokens, tool calls, the count of files changed (their paths as hashes),
model names, the session id and the working folder. No prompt, reply or title is stored. (Rika reads
the chats themselves only with [Files and omp](#files-and-omp) on, and stores none of them.) omp's
logs carry their own cost. Claude Code and Codex are estimated at list price
(`src/kitty/core/agent_prices.json`), which is not what you pay on a subscription.

### Rika's API

Header-protected like the rest of the site; none is open to paired apps.

- `POST /api/rika/messages {text, tier?, spoken?}`, `POST /api/rika/dumps {transcript, segments,
  duration}`, `GET /api/rika/history?before=`, `POST /api/rika/seen` (the window is in front). A question the app
  answers itself comes back with `show: {at, lit}`: the page's address and what stays lit on it
- `POST /api/rika/plans/<id> {decision: approve, items, choices?}` or `{decision: dismiss}` (a date
  question or check-in is a plan too), `POST /api/rika/approvals/<id> {decision}`,
  `POST /api/rika/actions/<id>/undo`
- `GET /api/rika/agents`, `POST /api/rika/agents/<id>/open`
- `GET|POST /api/rika/reach {files_and_omp}`, `POST /api/rika/reach/open {link}`,
  `GET /api/rika/reach/chat?id=&subagent=&line=`
- `GET|POST /api/rika/hand {handwriting}`, `POST /api/rika/hand/read {picture, lines, quiet}` (a task),
  `POST /api/rika/hand/ask {page, spot, picture, reading}` (`{answer}`, or a task),
  `POST /api/rika/hand/problem {page, spot, picture, lines, turn}` (a task)
- `GET|POST /api/rika/voice`, `POST /api/rika/voice/model`, `GET /api/rika/speech/<reply id>`
- `GET /api/rika/routes`, `POST /api/rika/routes/forget {signature}`
- `GET /api/rika/memory?q=`, `POST /api/rika/memory/rebuild`, `POST /api/rika/preferences {text}`,
  `/preferences/<id> {text}`, `/preferences/<id>/delete`
- `GET|POST /api/goals`, `GET|POST /api/goals/<id>`, `POST /api/goals/<id>/delete`,
  `/links|unlink {kind, ref}`, `/measures/<measure> {current}`,
  `POST /api/goals/matches/<id> {decision: link|dismiss}`, `GET /api/goals/linkable?q=&kind=`
- `GET /api/rika/brief`, `POST /api/rika/brief/seen`, `/brief/run`, `GET /api/rika/alerts`
- `GET /api/rika/mail`, `POST /api/rika/mail/settings`, `/mail/check`, `/mail/connect`,
  `/mail/drafts/<id>` and its `/send`, `/undo`, `/discard`

Replies stream over the same-origin WebSocket `/api/rika/stream`. The page may send it only voice
input; a transcript is stored only once the page sends its words as a request.

The demo calls no model, Gmail or speech engine; anything but the phrases above gets a scripted
reply.

## Brain

Every record and every edit in the workspace as a point in a brain. Drag turns, the wheel zooms.
Pressing a group, in the brain or the legend, opens it alone; Escape goes back. **View** sets the
layout, grouping, labels, turning and each group's colour. It is drawn with WebGL. The View panel is
kept in the build (`ui.brain`), which can also set the turning `speed`, `point_size`, `lines`,
`scaffold` and `background`.

### Brain data (`/api/brain`)

`GET /api/brain?limit=<n>` (default 20,000, at most 50,000) returns the whole
workspace as one point cloud for the Brain view: every **record** (notebooks,
pages and their blocks, decks and card notes, calendar events and tasks, classes,
study sessions, quick notes, mind maps, documents,
opportunities, jobs, applications and reminders) and every **edit** as a node with
a `parent` link. Edits are the website changes captured in `record_events` plus the
histories the database already keeps (flashcard reviews, application status
changes, study sessions, calendar changes made before capture began and the block
backend's `op_log`). Note pages, documents and quick notes are blocks, so each of
their saves counts once, from `op_log`, whether it came over HTTP or the live
socket; the one-time conversion of older notes into blocks is not an edit.
Labels are titles only, never note bodies, paths or
URLs; a change to something since deleted reads e.g. *Deleted page*. Sections of
disabled modules are left out. When the limit is reached, records are kept and the
newest edits fill the rest (`truncated: true`; `total` counts everything).

## Terminal

### herdr

The Terminal module carries a pinned [herdr](https://github.com/herdrdev/herdr) (v0.9.5,
Apache-2.0; its licence ships in the pack). rika! never uses a herdr it finds on `PATH`. It runs
its own named session, `kitty`, never herdr's `default` one, with its sockets in
`~/.config/herdr/sessions/kitty/`: that folder must be yours alone (0700) and the sockets 0600,
or the session is refused. The colours come from `.private/herdr/config.toml`, so your own herdr
configuration is neither read nor changed.

Nothing starts until you open the page. Closing the window with **Keep running when closed** on
leaves the terminals running, and reopening attaches again. **Quit rika!**, or Ctrl-C on
`kitty-web`, stops the session. With the module off there is no process, socket or route.

Bare keys go to the shell; see [Keyboard](#keyboard) for the two that do not. **Open terminal** in
search opens this page. A shell command Rika runs, once you approved it, gets a herdr tab of its own.

**New agent** starts omp, Claude Code or Codex in a new herdr tab, in this workspace's folder. The
last choice is remembered. rika! does not install agents, set up their accounts, send them work or
bypass their own approval prompts. A start that fails keeps its tab. The agent gets herdr's own
skill (from `herdr --skill`, saved in `.private/herdr/SKILL.md`) for that launch only, and a
`herdr` command on that tab's `PATH`; no global configuration changes.

⋯ → **Attach another agent…** shows the commands with which an agent started elsewhere joins this
session. It should open its own labelled tab and name the pane it talks to, never rely on the
focused one, and never touch the `default` session. Access to the socket is full shell access as
you.

The page talks to herdr over a WebSocket (`/api/terminal/socket`). The upgrade needs the exact
Host and Origin, the UI secret and a single-use token that expires after 30 seconds
(`POST /api/terminal/session`). `KITTY_HERDR=<herdr 0.9.5 binary>` gives a development `kitty-web`
its herdr; `KITTY_HERDR_SESSION` changes the session name.

### Agent skills

**Terminal → Skills** lists each coding agent's skills, tools (MCP) and plugins, by name. Rika's
**Agents** tab has the same list per running agent, where **Use** hands a skill to it. Its design is
in [agent-skills-design.md](agent-skills-design.md).

- **Off until you turn it on**, per agent (**Let rika! read …'s skills**, saved in
  `.private/agents/settings.json`). While it is off, rika! opens nothing under `~/.omp`,
  `~/.claude`, `~/.codex` (nor `~/.claude.json` or `~/.agents`) for that agent. Rika has a switch of
  her own for these folders: [Files and omp](#files-and-omp).
- **Names only.** It reads the name and description of each `SKILL.md` in the agent's own skill
  folders and the project's, and the names of MCP servers and whether they are on. Every other
  value (commands, arguments, `env`, headers, addresses) is dropped as the file is read, and the
  agents' own programs are never run. Credential files are never opened. Nothing is stored in the
  database or synced.
- **What an agent uses now** comes from hooks rika! passes to the agents it starts, on that launch
  only: `--settings` for Claude Code, `-c hooks.PreToolUse=…` for Codex and `--extension` for omp.
  Where there is none, the last 64 KB of the agent's session log is read for the last tool and
  skill name. Codex runs a new hook only after you trust it in its `/hooks` screen.
- **New agent** can leave skills out for one launch. Your own agent configuration is never edited.

### What agents may do

**Settings → Agents** says in words what coding agents may read and change in rika!, and lists the
sessions rika! started, each with a journal of every access. **End** revokes a session's token at
once; **Hold** keeps its journal past the History window. Under **More** are the rules themselves:
**Simulate** replays the journal under your edited rules and lists every decision that would
change, and only what was simulated can be applied. `kitty policy show|simulate|apply` does the
same. How strongly the rules hold depends on this computer's kernel, and the page says so when they
do not hold fully.

## Search and the search index

**Ctrl + K** searches pages, a few actions, Cram's courses and, from the full-text index, everything
you have: note pages, documents, quick notes, sheets, tags, classes, calendar events and tasks,
decks and cards, and jobs. Each word matches the start of a word ("mito" finds
*Mitochondria*); case and accents do not matter ("cafe" finds *Café*); titles rank above body text.
From three characters it also matches inside words and in Chinese, Japanese and Korean text. The
actions are Add job, New card, New mind map, Mental math sprint, Next math lesson, Brain dump,
Morning brief, Open terminal, Change theme and Keyboard shortcuts, each when its module is on.

The index (`search_docs` with two SQLite FTS5 indexes) is written with every block edit; other
records reach it through a queue applied before each search. rika! compares it with a full rebuild
five minutes after start and every six hours, and repairs any difference.

```bash
kitty index check                 # rebuild, compare, repair; exit 1 on any difference
kitty index check --no-repair     # report only
kitty index check --from projection   # rebuild blocks from the projection, not the log
kitty index rebuild               # replace every document from the current data
```

`GET /api/search?q=<text>[&limit=1-200][&kinds=note_page,job,…][&once=1]` returns `{query, hits, total,
truncated}`; each hit has `kind`, `id`, `title`, `title_marks` and `snippet` (`[[text, is_hit], …]`
runs), `view` and `match` (`word` or `substring`). With `once=1`, as the search asks, events of one name are one
hit: the next one; while handwriting is read, `hand` lists the lines written by hand that have the words (`{line, page,
title, text}`). `GET /api/computer?q=<words>` returns `{hits: [{kind, name, place, open}]}`, the programs, files and folders
of this computer (without `q` it only makes its list ready), and `POST /api/computer/open {open}` opens one. `GET
/api/atlas/sections/<notes|study|flashcards|jobs>?search=<text>` returns matching records as graph
nodes with their hubs, titles only.

## Backup and restore

Three different things keep your work safe, and none replaces another:

- **History** brings back an earlier version of a page inside this workspace (History is in a
  page's ⋯ menu, Trash in the menu of the notes list's title), for 30 days. It does not help
  when the workspace or the computer is lost.
- **Backup** is a separate copy that can be restored: one archive file, described here.
- **Sync** (Settings → Devices and apps) copies changes to your paired devices, deletions and
  mistakes included. It is not a backup.

**Settings → Backup** (or `kitty backup create`) writes one archive,
`rika-backup-<date>-<time>.zip` (owner-only), into a folder you choose, by default
`~/rika-backups` outside the workspace. A copy on the same disk does not survive losing
the computer: move the file to another drive or machine. The page shows the last backup.

What the archive holds:

- `workspace.db`: a consistent snapshot of the database taken through SQLite (`VACUUM INTO`)
  while rika! keeps running, never a copy of the live file. It carries notes with their history
  and Trash, quick notes, documents, calendar events and tasks, study, flashcards with their
  review history, goals, opportunities, jobs, applications and resumes, and Rika's
  conversations.
- The files rows point at: note attachments, document originals, resumes and resume
  versions, approved resumes, concept-map exports, build history, add-on modules and
  their data. A file registered from outside the workspace (a resume added in place) is
  included too.
- Settings: `config/build.json` and `config/*.yaml`.
- `manifest.json`: format version, app and database versions, creation time, counts per
  category, every file's size and SHA-256, files a row named that were already missing,
  and everything left out.

Left out, and listed in the manifest: API keys, account passwords and this device's sync
key (they stay in the keyring or `.private/`), sign-in tokens (Google, Gmail, Microsoft,
Slack), `.env`, `config/gmail_client.json` and any other file in `config/` that is not a
settings file, caches, the form filler's browser profile, voice models and module packs.
In the copy, paired devices are removed, paired programs' and phones' tokens are revoked,
pending email-verification handoffs are dropped and the GitHub backup is disconnected.

**Restore…** never writes the open workspace. Enter the backup file and a new or empty
folder, then **Preview**: it lists the counts, warnings (made by another rika! version,
an older database that the restore upgrades, files already missing when the backup was
made, what is not in it) and anything that stops a restore (a newer backup format or
database than this rika! knows, a damaged or missing file, the open workspace or a
folder that is not empty). **Restore** unpacks into a staging folder beside the target,
checks every file's hash, moves file paths in the database to the new folder, upgrades
and checks the database, then renames the folder into place; if any step fails nothing
is left behind.

Switching to the copy is your choice; rika! has no workspace switcher. Open it with
`kitty-workspace --workspace /path/to/copy` (the desktop app; to make it the installed
launcher's workspace, run `scripts/install-desktop.py` again with `--workspace`), or
`KITTY_HOME=/path/to/copy kitty-web` and `KITTY_HOME=/path/to/copy kitty …` for the
website and the CLI. Then add your keys again (Settings → Keys), sign in again and pair
your devices again. The copy keeps this device's identity, so retire the old workspace
rather than running both as two devices.

```bash
kitty backup create [--out FOLDER_OR_NEW_ZIP]     # default ~/rika-backups
kitty backup preview BACKUP.zip [--into FOLDER]   # writes nothing; exit 1 if it cannot restore
kitty backup restore BACKUP.zip --into FOLDER     # a new or empty folder, never this workspace
```

With `--demo` these back up the demo database. Routes (`src/kitty/web_backup.py`, on the
Python worker behind rika-server; the core is `kitty.core.backup`, shared with the CLI):
`GET /api/backup`, `POST /api/backup/create` `{folder}`, `/preview` `{archive, into}`
(`into` may be null) and `/restore` `{archive, into}`.

## Device sync

**Settings → Devices and apps** pairs two of your computers with a 6-character code and keeps
their notes in step, encrypted between the two, over your network or Tailscale (port
8770). Turning **Sync notes** off pauses it. It covers less than the whole workspace:

- **Synced:** block content, that is pages, documents, quick notes and tags.
- **Not synced:** attachment files (an image block arrives without its image),
  notebooks and folders themselves, jobs, applications, calendar, study, settings.
- **Both devices must be on at the same time.** There is no relay or server in between.

Sync is not a backup: a deletion travels like any other change.
Design and limits: `docs/platform-design.md`, "Build step 3".

## GitHub backup

**Settings → Backup → GitHub copy** keeps a copy of your notes in a private GitHub
repository you choose. It is off until you connect one. Unlike device sync, this copy
leaves your devices: it is stored on GitHub, unencrypted, so GitHub can read it.

- **Connect**: paste the repository as `owner/name` or its GitHub address. Create it
  first, as a private and empty repository. rika! asks GitHub's API about it before every
  push and refuses a public one; if the repository is made public later, the backup
  pauses and says so. With a key named `GITHUB` in Settings → Keys the check uses it
  (otherwise GitHub answers "not found" for a private repository, which counts as not
  public).
- **Pushing** uses the `git` on this computer with the sign-in it already has: a
  credential helper over HTTPS, then your SSH key. rika! stores no GitHub password.
- **What is copied**, and nothing else: `pages/<page id>.md` (the page as readable text),
  `pages/<page id>.loro` (its exact snapshot), `build.json` and `rika-sync.json` (format,
  app version, device name, time). Never `.private/`, `.env`, the database, resumes,
  `config/*.yaml`, jobs, applications, mail or tokens. The copy is built in
  `.private/reposync/` with its own Git directory; your workspace's own `.git` is never
  touched.
- **When**: ten minutes after your last change, at the latest an hour after the first
  change that is not backed up, and on **Copy now**. A run that fails waits 5, 10, 20,
  40 and then 60 minutes before the next. Each device pushes its own branch,
  `devices/<device id>`, and only ever fast-forwards it; commit messages name the pages
  ("3 pages: Lecture 7, Groceries, +1").
- **Pause** (⋯) stops the schedule; **Disconnect** also removes the local copy and leaves
  what is on GitHub.
- If GitHub rejects a push (its branch has changes this device lacks), nothing is
  overwritten and the backup stops with that problem; **Copy now** tries again.
  Restoring from this GitHub copy is not built; to recover a whole workspace, use a backup
  file ("Backup and restore" below).

Rika can tell you how the backup is doing and start a run (`sync_status`, `sync_now`),
and mentions it in the morning brief and as an alert only when something is wrong: the
repository became public, a push was rejected, or nothing has worked for three days
while changes wait. Rika never connects a repository and never turns the backup on.

Routes (`src/kitty/web_reposync.py`): `GET /api/reposync`, `POST /api/reposync/repo`
`{repo}`, `/now`, `/pause` `{paused}`, `/disconnect`.

## Keys (API keys)

rika! keeps API keys in one place (`src/kitty/core/keys.py`). Each key has a name:
`OPENROUTER`, `ANTHROPIC`, `USAJOBS`, `BRAVE`, `GITHUB` (a GitHub token, only for installing
[add-ons](#external-modules) from private repositories), or your own (`A-Z`, `0-9`, `_`). A key
is read from, in order:

1. the OS keyring through the freedesktop Secret Service (gnome-keyring, KeePassXC),
   when one answers on the session bus;
2. an owner-only file under `.private/` (`.private/openrouter-key` for OpenRouter, as
   before; `.private/keys/<NAME>` for the others). Files must be mode 600 and not
   symbolic links;
3. the environment, so `OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `USAJOBS_API_KEY`,
   `BRAVE_SEARCH_API_KEY`, `GITHUB_TOKEN` (or a custom `NAME`) in `.env` keep working.

New keys go to the keyring when there is one, otherwise to the owner-only file.
**Settings → Keys** shows each key as set or unset and where it is stored, never its
value; it can set, replace and remove keys, and **Move to keyring** moves a file copy
(such as an existing `.private/openrouter-key`) into the keyring. Without a keyring it
warns that keys are stored in an owner-only file. The demo uses only its own
throwaway files.

```bash
kitty keys list                       # names, set/unset and where; never values
kitty keys set OPENROUTER             # typed without echo, or piped on stdin
kitty keys remove BRAVE               # keyring and file copy (.env is yours to edit)
kitty keys move OPENROUTER            # file copy -> OS keyring
kitty keys run +OPENROUTER -- apply-ai --help
```

`kitty keys run` gives keys to another program (apply-ai or any AI tool) without
exporting them in your shell: it starts the command with the named keys in its
environment only (`OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `USAJOBS_API_KEY`,
`BRAVE_SEARCH_API_KEY`, or a custom key under its own name), removes kitty's other
keys from that environment, and is replaced by the command, so the exit code is the
command's. Keys are never written into exports, builds, logs or error messages.

`KITTY_KEYRING=none` turns the keyring off for one process (the test suite does this).
On macOS, automic-vault deliberately never returns a secret to an app, so it is not a
storage backend: use it as a launch wrapper around kitty, and the variables it injects
arrive as environment variables (source 3).

## Microsoft (Outlook) and Slack

**Settings → Accounts** has a **Microsoft** and a **Slack** row under Google.
Both are read-only: rika! sends no mail, changes no calendar and posts nothing to
Slack. Each uses an app that you create yourself, as a public client: rika! needs
the app's **client ID** and never a client secret. Sign-in opens in your browser
and finishes on a listener on this computer (authorization code with PKCE). The
tokens are kept in owner-only files, `.private/microsoft_token.json` and
`.private/slack_token.json`, like the Google Calendar token; **Disconnect** deletes
them. Connections are off in the demo. A connected account syncs when it connects,
on **Sync now**, and every five minutes while rika! runs.

**Microsoft: what you get.** Every Outlook calendar appears in Calendar as
"<name> (Outlook)" with the events from 30 days back to 180 days ahead (repeating
events as their single occurrences). These calendars are read-only: an edit is
refused, and each sync adds, updates and removes events to match Outlook. Inbox
mail of the last three days joins Rika's mail (the brief, "what needs a reply",
Rika's memory search). Rika does not draft replies to Outlook mail yet.
Disconnecting removes the Outlook calendars from rika!; mail Rika already read stays.

**Create the Microsoft app registration** (once, free, any Microsoft account):

1. Open <https://entra.microsoft.com> → **Applications → App registrations → New
   registration** (a personal account without a directory can use
   <https://portal.azure.com> → **App registrations**).
2. Name it (for example "rika"). Under **Supported account types** choose
   **Accounts in any organizational directory and personal Microsoft accounts**.
3. Under **Redirect URI** choose the platform **Public client/native (mobile &
   desktop)** and enter `http://localhost`. Press **Register**.
4. Open **Authentication** and set **Allow public client flows** to **Yes**; save.
5. Open **API permissions → Add a permission → Microsoft Graph → Delegated
   permissions** and add `Calendars.Read`, `Mail.Read`, `offline_access` and
   `User.Read`. None needs admin consent. Do not create a client secret.
6. On **Overview**, copy **Application (client) ID**, paste it into **Settings → Accounts →
   Microsoft → Set up → Client ID**, press **Save**, then **Connect** and **Open sign-in**.

A work or school tenant can forbid its users from consenting to apps; then an
administrator has to approve the app, or you register it inside that tenant. If
rika! was closed for about 90 days the sign-in expires and the row asks you to connect again.

**Slack: what you get.** Add the chosen reaction (📌 `pushpin` unless you change **Task emoji**)
to any message, and at the next sync it becomes a task in the calendar: the title is the
message's first line, the description is the link back to the message, the tag is `slack`. Each
message makes one task, once. rika! keeps only the link and the first 200 characters, and asks
Slack for one permission, `reactions:read` (your own reactions). Reactions that were already
there when you connected, or when you changed the reaction, make no task.

**Create the Slack app** (once per Slack workspace; you need permission to install
apps there):

1. In **Settings → Accounts → Slack → Set up** press **Copy the manifest**.
2. Open <https://api.slack.com/apps> → **Create New App → From a manifest**, pick
   your workspace, choose the JSON tab, paste the manifest and press **Create**.
   The manifest turns on PKCE and token rotation, asks for the user scope
   `reactions:read`, adds no bot, and registers the redirect
   `http://localhost:47813/slack/callback`.
3. On the app's **Basic Information** page copy **Client ID** (not the client
   secret), paste it into **Client ID** and **Save**.
4. Press **Connect**, then **Open sign-in**, and allow the app. Slack sends
   the browser back to port 47813 on this computer, so that port must be free
   while you sign in.

Because the app is your workspace's own, it keeps Slack's normal rate limits. A
workspace that requires approved apps needs its admin to approve it first. If
rika! was closed for 30 days the Slack sign-in expires; connect again.

Routes: `GET /api/connect`, and `POST /api/connect/{microsoft|slack}/{config,
start, poll, cancel, sync, disconnect}` (`src/kitty/web_connect.py`; the clients
are in `src/kitty/core/connect/`).

## Phone (iPhone, Siri Shortcuts)

An iPhone can add to rika! and ask Rika without an app, through Apple's Shortcuts.
rika! opens a second, separate listener for phones, off until you turn it on in
**Settings → Devices and apps → Phone**:

- **Off**, **This Wi-Fi** (this computer's address on your network) or **Tailscale**
  (its tailnet address, which also works away from home). It listens on port 8771;
  allow that port in the firewall (on NixOS:
  `networking.firewall.allowedTCPPorts = [ 8771 ];`). On plain Wi-Fi a phone's token
  travels unencrypted, so prefer Tailscale.
- **Add a phone**: name it and choose what it may do: **Add to the Inbox**, **Also ask Rika** or
  **Also show today**. rika! shows a short address (for five minutes) to open in Safari on the
  phone. That page shows the phone's address and token once, to copy into the shortcut.
  **Remove** ends a phone's token at once.

The listener answers only these, to a phone's own token (`Authorization: Bearer …`),
and 404 for everything else; web pages are refused:

| Route | Needs | Does |
| --- | --- | --- |
| `POST /phone/v1/capture` `{text}` or `{url, title?}` | Add to the Inbox | A line in the Inbox page; answers `{"say": "Added to your Inbox"}` |
| `POST /phone/v1/rika` `{text}` | Ask Rika | One Rika request, without your files and agent chats; `say` is Rika's reply, or "Rika is on it" after 8 seconds (the reply is then in rika!) |
| `GET /phone/v1/today` | Show today | The next events and open tasks, for a widget |

Each phone may make 30 requests a minute; five wrong tokens from one address make it
wait a minute. Tokens and bodies are never logged.

**The "Add to Rika" shortcut** (build it once in the Shortcuts app):

1. *Dictate Text* (or *Ask for Input*); to use it from the Share Sheet too, turn on
   **Show in Share Sheet** and use *Shortcut Input* when there is one.
2. *Get Contents of URL*: URL `http://<address>:8771/phone/v1/capture` (or
   `/phone/v1/rika` to ask Rika), Method **POST**, Headers `Authorization` =
   `Bearer <token>`, Request Body **JSON** with `text` = the dictated text.
3. *Get Dictionary Value* `say`, then *Speak Text*.

Name it "Add to Rika" and say "Hey Siri, add to Rika". The shortcut also runs from
the Home Screen, the Lock Screen, Control Center and the Action button.

**A "today" widget** with the free Scriptable app: a script that requests
`/phone/v1/today` with the same header and lists `events` and `tasks` shows the day
on the Home Screen (the phone needs the "also show today" choice).

## Connected apps (pairing)

Outside programs, today the browser extension, reach rika! only after you approve them. They
never use the page API, which needs the UI secret only rika!'s own windows hold (see above).

1. While rika! runs (desktop app or `kitty-web`), it writes its current address to
   the owner-only `.private/endpoint.json` (0600, in a 0700 `.private`), e.g.
   `{"origin": "http://127.0.0.1:41234", "pairing": "/api/ingress/pair"}`. It never
   holds a token, and it is removed when rika! stops.
2. The app sends `POST /api/ingress/pair` with JSON
   `{"name", "kind": "browser-extension", "scopes": ["capture", "read"]}`
   and shows the returned `code` (e.g. `CWQ-7QT`). rika! shows the request in a
   bar above the page and in **Settings → Devices and apps**; approve only when both
   codes match. Requests expire after five minutes; at most three wait at once and
   ten are accepted per ten minutes (429 with `Retry-After`).
3. The app polls `POST /api/ingress/pair/status` with `{"request": <secret>}` until it
   gets `approved` with its token (handed out once), `denied` or `expired`.
4. Every later call sends `Authorization: Bearer <token>`:
   - `capture`: `POST /api/ingress/notes` `{text, tint?}` (a quick note),
     `POST /api/ingress/inbox` `{blocks: [{type?, text}]}` (appended to the **Inbox**
     page in the Inbox notebook, created on first use), and `POST /api/ingress/mirror`
     `{url, title, text?, selection?}` (a snapshot of the page you are reading:
     a linked callout with the selection quoted and the readable text in a collapsed
     toggle);
   - `read`: `GET /api/ingress/recent?limit=1-50` (recent page titles, open task titles
     and the Inbox page number);
   - any scope: `GET /api/ingress/client` (the client's own name and scopes).

   A token reaches nothing else: other API routes refuse any `Authorization` header.
   Captures are block transactions, so they enter the version history and appear at
   once in open windows. **Revoke** there ends a token immediately. An app of a kind rika! no longer
   pairs stays listed until you revoke it, but its token opens nothing.

A browser extension pairs and calls from its own extension origin
(`chrome-extension://<id>` or `moz-extension://<uuid>`); its token then works only
from that origin, and CORS (including preflight) answers only origins of live paired
extensions. Make these calls from the extension's side panel, popup or background
page; content scripts run in the web page and are not supported (Chrome's Local
Network Access rules). Web page origins are always refused.

## Desktop app (Linux)

### Download, install, and launch

Open the **[latest desktop release](https://github.com/ZacharySF/rika/releases/latest)**.
Downloads are published in a separate public, releases-only repository; the source is this
repository, [ZacharySF/kitty](https://github.com/ZacharySF/kitty) (MIT). The supported
downloadable platform is **Linux x86_64**, built on Ubuntu 22.04 (glibc 2.35); older
distributions, ARM, Windows and macOS are not supported by these installers.

- **Ubuntu 22.04+ / compatible Debian-based desktops:** download the `.deb`,
  open it with your graphical software/package installer, and approve installation.
  The package installs its GTK/WebKit, tray and GStreamer dependencies and a
  **rika!** application-menu entry. Launch it from that menu, not from a terminal.
- **Other compatible Linux desktops:** download the `.AppImage`, move it to a
  permanent writable folder such as `~/Applications`, enable **Allow executing
  file as program** in the file's Properties, and double-click it. Your desktop
  needs AppImage/FUSE support (on Ubuntu 22.04, package `libfuse2`) and compatible
  audio support. A desktop AppImage integrator can add it to your application menu.
  Do not run it as root or keep it in a read-only/system-owned directory.
- **NixOS:** the `.deb` is not a NixOS package. Install the published AppImage
  through `appimage-run` (an FHS runtime that keeps signed self-updates working):
  ```bash
  nix build nixpkgs#appimage-run --out-link ~/.local/share/kitty/appimage-run
  python3 scripts/install-desktop.py --appimage ~/Downloads/kitty_<version>_amd64.AppImage \
    --appimage-runner ~/.local/share/kitty/appimage-run/bin/appimage-run
  ```
  The out-link is a garbage-collection root. Then launch **rika!** from the menu.

The Linux installer is named **rika! Workspace** and its Debian package is
`rika-workspace` (it replaces the pre-rename `kitty-workspace` package on update),
distinct from the unrelated `kitty` terminal package.

No Python, Node, Rust, repository checkout, or build shell is needed to run the
downloadable app. The app starts and stops its own backend on a random loopback
port. Its default workspace is `~/.local/share/kitty/workspace` (or the native
XDG data directory); configuration, databases, resumes and other workspace files
live **outside the application**, are reused in place, and are not overwritten by
application updates. Back up that workspace as you would other personal data.
Replacing/uninstalling the application does not require deleting it.

### Signed in-app updates

In **Settings → Advanced → Desktop app → Updates**, choose **Check for updates** (also in the
system-tray menu), then **Download update** and **Install and restart**. No manual
download, quit, replacement or relaunch is needed for routine signed updates.
The native updater checks the public release feed over HTTPS and verifies the
installer and announced version against the signing key embedded in the app.
The website receives no updater permissions. Downloading leaves your workspace
available; installation waits for accepted work, saves, and restarts automatically.

A copy built from source (`scripts/build-desktop.sh`, installed with
`scripts/install-desktop.py`) is not a signed package and is usually newer than the
public release, so it never offers the downloads page. **Check for updates** names the
commit it was built from, asks GitHub how many commits `main` has gained since, and
offers **See what's new** (GitHub's comparison page); it updates by being rebuilt and
reinstalled from the checkout. Offline, or for a commit never pushed, it says it could
not compare.

Debian-package updates require administrator authentication through your desktop's
PolicyKit authentication agent, and the new package's dependencies must already be
satisfiable. If package installation reports missing dependencies, open the new
`.deb` from the release page in your graphical package manager.

AppImage updates require a writable installation directory and space for both the
replacement and one prior image. After signature verification, the app stages the
replacement beside the installed image, syncs and closes it, then renames it into
place. This avoids cross-mount rename failures inside NixOS `appimage-run`. The
previous executable remains beside it as `kitty.AppImage.previous` (or the original
AppImage name plus `.previous`). Failed staging/replacement leaves the installed
image unchanged. To recover an older application, quit rika! and restore that
previous image to the original filename; do not delete or replace the workspace.
A network/signature/install failure is not a completed update.

Only packaged `.deb` and AppImage installations support native self-installation.
Loose source-binary installations use the public downloads link instead; rebuild
and rerun the local installer to replace those binaries. Installing a published
AppImage with the launcher below retains AppImage self-update support.

Run `scripts/install-desktop.py` with rika! closed. It retains the generated launcher's working
runtime environment, configured `appimage-run` link and selected workspace, even when invoked
from a different development dependency shell. Explicit `--workspace` or `--appimage-runner`
options change those selections; ambient `KITTY_HOME` and `KITTY_DB` never select the installed
workspace. Future updates reuse that launcher automatically. Custom launchers are not silently
rewritten.

### Build and install a local launcher (including NixOS)

For development/build machines, the existing packaging script builds the locked
website, builds LearnHarness and stages the pinned herdr and Typst releases
(`desktop/fetch_herdr.py` and `desktop/fetch_typst.py` download them and refuse any file
whose SHA-256 differs from its pin; `--from <downloaded asset>` verifies an already downloaded
file instead), turns every module pack into an archive with `scripts/build-packs.py`
(`desktop/.build/packs/`), freezes the rest of the locked Python backend into a
relocatable `kitty-web` directory (`desktop/binaries/kitty-web/`, a PyInstaller onedir,
without the packs' libraries), builds the Rust front (`server/`) as the `rika-server` sidecar, then
builds the Tauri app. It requires Python 3.12, uv, Node/npm, Rust,
GTK3/WebKitGTK 4.1 development libraries, tray/media libraries and packaging tools.
The frontend CLI comes from `web/package-lock.json`; no global CLI is needed.

The backend ships unpacked, so each launch starts it in place instead of
extracting ~400 MB to a temporary folder first. The `.deb`
and the AppImage install it at `/usr/libexec/kitty-workspace/kitty-web/`
(`files` in `desktop/tauri.conf.json`); its bundled data (website, examples,
textbook) is in its `_internal/` folder. The desktop
binary never starts the backend directly: it starts the `rika-server` beside itself
(`/usr/bin/rika-server`) with `--desktop`, which serves the bundled website, prints the
shell's readiness line with its own origin and UI secret, starts the backend at
`../libexec/kitty-workspace/kitty-web/kitty-web` relative to the desktop binary's
folder behind itself, and relays the owner pipe (desktop commands, `quit`) both ways.
Both are taken only from the installed bundle (debug builds fall back to
`desktop/binaries/`), never from PATH. The backend sits outside `usr/lib`, so the
AppImage tool leaves its libraries untouched; the release guard checks the deb's and
the AppImage's copies are identical and that both carry `rika-server`.

```bash
# NixOS: reuse the installed cargo/rustc with pinned GTK/WebKit dependencies.
nix develop 'path:./desktop#host-toolchain' --offline --max-jobs 0 --command bash scripts/build-desktop.sh
# Install under the same dependency environment, once (no shell needed at launch).
nix develop 'path:./desktop#host-toolchain' --offline --command \
  uv run --locked python scripts/install-desktop.py
# To keep using an existing workspace, add: --workspace /absolute/path/to/workspace
```

The installer copies the built app and its `rika-server` sidecar to
`$XDG_DATA_HOME/kitty/application/bin` (default `~/.local/share/kitty/application`)
and the backend directory to `application/libexec/kitty-workspace/kitty-web`, the
same layout as the `.deb`; a reinstall keeps the replaced backend beside it as
`kitty-web.previous` and removes the flat files and the `kitty-workshop` engine of earlier
installations. The web
packs' files (the Brain, Themes, Animations) go back into the installed website from
this build's own archives in `desktop/.build/packs`: a pack downloaded from the
release names that release's hashed chunks, which a source build of the same
version does not import, so the Brain would otherwise show "Brain isn't installed".
A missing archive stops the install before anything is replaced. It
installs the icons and the **rika!** and **Resumes** application-menu entries, and creates
`$XDG_BIN_HOME/kitty-workspace` (default `~/.local/bin/kitty-workspace`).
It captures only runtime library/schema/media settings from the build environment,
not secrets, and does not depend on the repository at launch. Keep those Nix
runtime store paths available. The launcher does not run `nix develop` or need an
open terminal. The installer never copies over or deletes workspace files.
`--binary`, `--backend` (the backend directory), `--server`, `--packs`
(the pack archives and their `packs.json`) and `--icon` can select explicit build artifacts.
Alternatively, `--appimage /absolute/path/to/downloaded.AppImage` installs a
published AppImage rather than loose binaries. Its writable installed location
remains fixed across signed replacements, with an adjacent `.previous` recovery
copy. Reinstalling an AppImage preserves the original generated launcher's runtime
settings instead of capturing a different build shell's library paths.
The AppImage launcher sets `APPIMAGE_EXTRACT_AND_RUN=1` to avoid requiring FUSE and
waits for the app; an update restart returns through the original runner with its
original environment. NixOS AppImages use `--appimage-runner` for their FHS runtime;
loose source binaries still need the captured dependency-shell libraries.
Neither a checkout nor a dependency shell is needed for subsequent launches.

NixOS defaults to a `.deb` build artifact because Tauri's AppImage assembly expects
GTK in a single library directory, unlike the Nix store. The official downloadable
AppImage is built on Ubuntu CI. On other build hosts, `KITTY_BUNDLES=deb` or
`KITTY_BUNDLES=appimage,deb` explicitly selects bundles.
`bash scripts/build-desktop.sh --prepare-only` prepares website/backend artifacts
for the official Tauri release action without running a second native build.
AppImage builds (the script and the release workflow) set `PATCHELF` to
`desktop/appimage_patchelf.py`: the AppImage tool adds a library path to every
bundled executable, which crashes the static herdr binary, so the wrapper leaves
executables without a dynamic loader byte-identical to the pinned release.

The dependency environment exposes matching GStreamer base/good plugins for WebKit
timer audio. Sound also needs an available output device and a Start/Enable sound
gesture while rika! is open.

Rika's voice input uses the webview's microphone. WebKitGTK refuses `getUserMedia`
unless the app answers its permission request, so the main window allows microphone
requests (`on_permission_request` in `desktop/src/main.rs`; camera, location and
the rest keep WebKit's default refusal). rika!'s loopback origin counts as secure,
and WebKitGTK 2.52 has media streams on by default. Capture goes through WebKit's
GStreamer and needs both **gst-plugins-base** and **gst-plugins-good**: with base
alone the microphone fails to start. The `.deb` depends on them, and the AppImage
bundles the build host's GStreamer plugins (`bundleMediaFramework`), because
NixOS's `appimage-run` provides only base and ugly. The backend freezes
faster-whisper with its native CTranslate2, PyAV and tokenizers libraries
(`desktop/package_backend.py`); the Whisper model itself is downloaded on first use.

### Publish a desktop release (maintainers)

The private source repository's **Desktop release (Linux x86_64)** workflow runs
on a `v*` tag or manual dispatch. The application version in
`desktop/tauri.conf.json` must match the tag exactly (for example, `v0.1.1`).
Manual dispatch uses that configuration's version. Commit the version and lockfiles
first, then push the matching tag, or dispatch the workflow on that commit.

Configure repository secrets `TAURI_SIGNING_PRIVATE_KEY`,
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (empty when the key is unencrypted), and
`RELEASE_TOKEN`. The latter must grant release/contents write access **only** to
`ZacharySF/rika`; the source workflow itself has read-only contents
permissions. Keep a secure backup of the signing key: replacing it breaks trust
for already-installed applications. Never commit the private key or password.

CI uses Ubuntu 22.04, Python 3.12 with `uv --locked`, npm's lockfile and locked Rust
dependencies. It checks the frontend, isolated backend/runtime regressions and native Rust tests
before the official [Tauri release action](https://github.com/tauri-apps/tauri-action) signs and
uploads the `.deb`, `.AppImage`, their `.sig` files and `latest.json` to a **draft** in the
public releases repository. A guard downloads the actual uploaded files and validates the
version/tag, nonempty complete assets, signatures and installer-specific `linux-x86_64-deb` /
`linux-x86_64-appimage` metadata, that the herdr and Typst packs carry the pinned programs
and the installers neither, and that both installers carry the same unpacked backend (which must start),
before publishing as latest. A failed guard leaves a draft, not a new public updater feed. No
rika! source archive, checkout, private workspace or applicant data is uploaded by the workflow.
The LearnHarness pack includes LearnHarness's public corresponding source and licenses; GitHub's
automatic source archives cover only the releases repository.

The signed updater feed is
[`latest.json`](https://github.com/ZacharySF/rika/releases/latest/download/latest.json).
Metadata generation is owned by the official action, not a separate custom feed
generator; the executable guard is covered by `tests/test_release_packaging.py`.
For local verification of release/install tooling:

```bash
uv run --locked pytest -q tests/test_release_packaging.py tests/test_desktop_install.py
```

On Wayland the app runs natively, so text and graphs stay sharp on fractional-scale (e.g. 125%)
screens; it does not go through XWayland. Wayland gives GTK no DPI setting, and WebKitGTK turns
that into a negative device-pixel ratio (a blank, compressed page), so the app sets a neutral 96
DPI when none is present; a DPI you set yourself is kept. An explicit `GDK_BACKEND` is
respected. GTK passes on only the newest mouse move and only at frames of its own, which made
drags stutter and cut the corners of ink, so the app has it pass on every one. The window has no
native menu strip. **Settings → Advanced → Desktop app** has **Keep
running when closed**, **Start at login**, **Check for updates** and **Quit rika!** (which saves
and stops workers). The system-tray menu has **Show rika!**, **New quick note**, the same
switch, updates and quit. Without a system tray, keeping the app running is unavailable. **Start
at login** writes a systemd user unit (`~/.config/systemd/user/rika.service`, wanted by
`graphical-session.target`) that opens rika! with its window hidden in the tray
(`--background`), and turns Keep running when closed on, so reminders and notifications arrive
with the window closed; switching it off removes the unit. It needs a system tray and a systemd
session. In a plain browser these controls do not show. The page uses the protected backend API
and a fixed command allowlist over the shell's private owner pipe; it receives no Tauri IPC
permissions.

The main window and quick-note windows are transparent: the theme's backdrop is drawn
translucent, so the desktop shows through around the surfaces, and through them on themes with
glass surfaces. Browser tabs keep an opaque background. All typefaces are SIL OFL fonts bundled
with the app, so no font is fetched from the network.

## Finding jobs

The screens with an F key in these sections are the [terminal UI](#the-terminal-ui)'s. The
website's pages are under [Jobs](#jobs) and [Resumes](#resumes).

```bash
uv run kitty discover                       # every enabled source
uv run kitty discover -s greenhouse -s nuft2027   # just these
uv run kitty discover -s employers -s workable    # direct engineering/employer boards
uv run kitty discover -s research -s yc_internships -s websearch
uv run kitty discover -s local_employers -s starbucks # configured nearby part-time employers
uv run kitty discover --quick -s kaleb_index      # what is new this hour
```

`kaleb_index` is the list behind [khobu.com](https://khobu.com): about 33,000 US internships from
employers' own boards, republished every few minutes. Its owner gives out the address. Your
tracks decide which of them become jobs, as with every other source. The list gives facts and a
link, not the posting's text, so `kitty refresh --missing-text` reads the text from the
employer's page afterwards. If the list changes its layout or comes back far too short, Sources
shows an error and no job closes. To switch it on, copy `kaleb_index` from
`config/sources.yaml.example`, set `enabled: true` and `options: {address: "https://…"}`, and add
it to the `sources` of your tracks.

A posting on two lists is one job with two sources: when both name the same address (with or
without a language, a form or tracking in it), or the same company, title and term and share a
city. A job known from Indeed so learns the employer's own link once another list has it. Two
postings on one list are one job only when title and place read the same.

`discover` also pulls the Simplify, NUFT, vansh (`vanshb03/Summer2027-Internships`
listings.json; postings older than 180 days skipped), speedyapply (the USA
internship tables in the READMEs of `speedyapply/2027-SWE-College-Jobs` and
`2027-AI-College-Jobs`; fragile, a changed layout shows as partial/error) and derec4
(every listing in `DereC4/internships-and-newgrad`: README.md internships, NEWGRAD.md
new grad and go/UNFILTERED.md, deduplicated by URL, including URLs with parentheses;
🛂/🇺🇸/🎓 markers become eligibility notes and 🔒 closes a posting. Missing files,
changed tables or malformed rows report partial/error rather than a complete
snapshot) repos,
hiring.cafe (see below), every watchlist board on Greenhouse, Lever, Ashby,
SmartRecruiters, Workday and Workable (public widget API, one request per board),
Indeed (via JobSpy),
the monthly Hacker News "Who is hiring" thread, and USAJOBS student/intern
announcements (off until the `USAJOBS` key and `USAJOBS_EMAIL` in `.env` are set).
It keeps internship/co-op/student titles, routes each posting by title and additional
description evidence, runs the rules-only eligibility filter, and stores it. Previously
seen postings can gain newly matched tracks without resetting hand decisions. It prints
new jobs by source, track and eligibility,
the top filtered-out reasons with an example each, and every `[F]` company with
an open posting.

Additional channels:

- `employers`: Texas Instruments and Dell (Oracle), AMD and Schneider Electric
  (Jibe), Lockheed Martin, Northrop Grumman and Eaton (Eightfold), and Siemens'
  public careers pages. The verified portal URLs and request limits live under
  `sources.yaml` → `employers.options.boards`; these do not require new watchlist
  ATS kinds. A blocked or truncated board remains partial/error, not a clean zero.
- Workday searches `intern`, `co-op`, and `student`, paging past unrelated results.
  `max_results_per_query` caps each board/query. JobSpy searches every configured
  internship term when `max_terms_per_track: 0`; result caps, lookback windows and
  locations are configured locally.
- `research`: a separate, rules-only track for verified paid program applications,
  not fabricated individual lab vacancies or employment claims. TAMU S-REU and DOE
  SULI require a published open application window and funding evidence. GPA, credits
  and other unverified prerequisites keep the record **ambiguous**. Each program
  cycle has its own identity and expires against its current published source deadline,
  not a personal reminder date. NASA deadlines and NSF directory responses alone are
  not proof of an open paid opportunity.
- `yc_internships`: public YC directory candidates checked against their actual
  detail pages for US location, internship type, application availability and expired
  cycles. Old activity is filtered; an absent activity date is an explicit uncertainty,
  not proof of closure. Published minimum school standing reaches the eligibility rules.
- `websearch`: configured public `seed_urls` can be fetched without a search key.
  Only fetched JSON-LD `JobPosting` records enter discovery—not search
  snippets or program landing pages. Employer identity, qualifications, deadlines
  and query/page provenance are retained. Shared URLs and sources still deduplicate.
- `hiringcafe`: page 1 only of hiring.cafe's public `/jobs/<topic>` landing pages,
  one per track search term (`software engineer intern` → `/jobs/software-engineer-intern`),
  at most `max_topics` (40) per run, 5+ seconds apart. robots.txt disallows the
  `?page=`/`?searchState=` URLs and the terms forbid republishing, so nothing past
  page 1 is read and postings stay in the local database. The site sits behind
  Cloudflare's bot check, so pages load in headless Firefox through rika!'s own driver
  with a separate profile (`data/hiringcafe-firefox`, never the form filler's
  `data/firefox` or your everyday profile). No user-agent or fingerprint changes and no
  captcha solving: a check that does not clear within 30 seconds stops the run with an
  error (429/1015: `rate_limited`), never a silent zero. Each posting links to the
  employer's own page and is deduplicated by that URL and hiring.cafe's cluster id;
  graduate-only degree requirements are dropped like Simplify's, and a stated security
  clearance becomes an eligibility note. Malformed postings make a source partial
  (or failed if none are usable), not a healthy empty result.
- `linkedin` (**off by default**): LinkedIn's signed-out job search, newest first.
  LinkedIn's robots.txt disallows all automated access and its user agreement forbids
  scraping, so this is an explicit, owner-approved exception to rika!'s robots rule:
  enable it in `sources.yaml` (or run it once with `kitty discover --source linkedin`)
  and add `linkedin` to a track's `sources`. Each search is a track term in each of
  `options.locations` (default `United States`; a track's `near` rule searches its city
  within the radius), at most `max_searches` (6, up to 40) per run, round-robin across
  tracks. `posted_within_seconds` is LinkedIn's `f_TPR=r<seconds>` freshness filter:
  `3600` = the last hour, `86400` = the last day (default `10800`, three hours). Results
  come newest first, `max_pages` pages of 10 each (3, up to 10), then up to
  `max_details` posting pages (20, up to 100) for the description, employment type,
  seniority and whether LinkedIn sends applicants off-site. Every page load is at least
  `min_interval_seconds` (8, never under 5) after the last. Pages load in headless
  Firefox with its own profile (`data/linkedin-firefox`), never signed in and never the
  form filler's or your everyday profile. Plain HTTP gets LinkedIn's 429 cookie check;
  the browser clears it by itself or the run stops (`rate_limited`), and a redirect to a
  sign-in wall stops it as an error. No challenge is solved and nothing is retried.
  Postings link to `linkedin.com/jobs/view/<id>`; signed-out pages hide the employer's
  own apply link, so `apply_url` stays empty. LinkedIn matches keywords loosely, so an
  internship term keeps only internship titles. Search pages are samples: a posting
  missing from one never closes a job, and a run whose last page was full reports
  `capped`. A page with text but no job cards (a layout change) fails that search.
- `instagram_stories` (**off by default**): the live stories of the Instagram accounts in
  `options.accounts` (e.g. `zero2sudo`), for creators who post openings to stories first.
  Stories exist only for signed-in viewers and Instagram's terms forbid automated collection, so
  this is an explicit, owner-approved exception: it signs in as a **burner** account, never
  yours, and Instagram may ban it. Make the burner on Instagram, run `instaloader --login
  BURNER` once (it asks for the password and any two-factor code, then writes
  `~/.config/instaloader/session-BURNER`), and set `options.session_user: BURNER` (and
  `session_file` if you moved the file; a relative path is under `data/`). kitty reads that
  file, never a password; when Instagram signs the session out, the run stops with the command
  to run again. Requests use Instagram's app API, at least `min_interval_seconds` (2) apart;
  stories are not marked seen. Claude reads each story frame once (a video's cover image) and
  lists the openings it announces: company, role, location, season, any printed URL; frames
  about anything else give nothing. It goes through `options.provider` (`anthropic` or
  `openrouter` with that provider's key, or `omp`: OMP's auth gateway with omp's sign-in, no
  key; default: `triage.yaml`'s, so with triage on omp the stories follow) and `options.model`
  (default `claude-haiku-5-5`, or `anthropic/claude-haiku-5.5` on OpenRouter; well under a cent
  a frame), at most `max_reads` (40) frames a run; the rest wait for the next run. A link
  sticker is the application URL; without one the posting links to the story. What each story
  held is kept in `data/instagram-stories.json` until the story expires, so later runs cost
  nothing for it. Stories last 24 hours: run it at least daily, from the schedule, `kitty
  discover --source instagram_stories`, or its **Run** button in Jobs → ⋯ → Job sources, which
  first shows the run's most it can cost (every `max_reads` frame read in full at the model's
  list price; nothing on omp, which reads on your Claude sign-in) for you to approve; **Run
  all** never includes it. Add `instagram_stories` to a track's `sources`. A story missing from
  a run never closes a job.

Brave search is **off even if a key is present**. To opt in, set the `BRAVE` key
(`kitty keys set BRAVE`, or `BRAVE_SEARCH_API_KEY` in the gitignored `.env`) and set
`websearch.options.enable_search: true`. Defaults cap a run at four API queries,
five results/query and twenty fetched posting pages; changing these may change
provider charges. No key is needed for seed-only runs. Public fetching respects
robots, redirects, response-size limits and rate limits; private-network URLs and
credential forwarding are rejected. Robots delays are per host; waits over 60 seconds
are deferred and reported rather than blocking the entire run.

Some sources require credentials or interactive access. USAJOBS needs its own API
key/email; authenticated campus portals and robots-disallowed directories are not
bypassed or counted as imported jobs. Source-run evidence distinguishes future,
closed, unknown and blocked program states from open opportunities.

Location and pay rules are user configuration, not repository-wide preferences.
Tracks can limit cities, allow specific city/employer combinations, impose minimum
hourly pay, and rank preferred locations or remote work. JobSpy can search nearby
locations through `also_near`; the `starbucks` source can fetch store jobs and pay
ranges from its public careers search. Track-specific application cities come from
`profile.yaml` (`city_by_track`); answer scopes use `tracks` / `exclude_tracks`.

`local_employers` is a separately selectable, robots-aware direct source using
configured Jibe/Oracle boards, including supported grocery and pet-retail portals.
It restricts cities before fetching details, retains store addresses and
published pay, excludes explicitly full-time-only records, and labels unknown hours
and continuous-acceptance listings rather than promising immediate vacancies.
Jibe's structured US hourly salary ranges are retained. Set a board's
`part_time_only: true` to exclude records without explicit part-time title/schedule
evidence. The pay filter compares the highest stated hourly rate; a passing range
does not guarantee that starting wage. Review tip-dependent pay and schedule
uncertainties before applying.
Configure `options.boards` and `options.allow_cities` in `sources.yaml`; the shipped
example is disabled and has no personal geography. City allowlists and search miles
are commute proxies, not measured drive times. Existing active jobs gain newly
matching tracks on discovery; widening geography alone never reopens a closed job.

In the terminal UI, **Jobs (`F4`)**, saved view **6 — Nearby part-time - all posting dates** shows
active, not-filtered, unapplied local jobs in `new`/`queued` state without the default
14-day cutoff. Older but still-open store listings otherwise disappear from the
recent view. `c` still narrows the current saved view; clear another track selection
if necessary. In Inbox, `w` shows older new jobs.

To keep finding jobs without you, run discovery on a timer:

```bash
uv run kitty schedule print                  # home-manager block (NixOS), 07:00 and 17:00
uv run kitty schedule print --format systemd # or plain systemd user units / --format cron
uv run kitty schedule print --hourly         # and a small job each hour for kaleb_index
uv run kitty schedule print --with-triage    # opt into capped paid triage with the configured provider
```

The generated schedule runs every enabled discovery source, including DereC4 and
hiring.cafe when enabled in `config/sources.yaml`; it never installs itself. Each run then
reads up to 100 missing posting texts. With `--hourly` a second, small job looks at `kaleb_index`
only (`--quick`: it only adds and updates; closing what is gone stays with the full run). Running
discovery does not get in the way of using rika!: it saves for about a second at a time.
Without `--with-triage`, newly generated schedules omit paid Jev/OpenRouter and
Anthropic requests. Discovery itself needs no paid inference; an existing schedule
that explicitly opts into capped triage remains a separate authorized step.

It is slow on purpose: at least 2 s between requests to any host (5 s for the
repos), and raw responses are cached under `.cache/http/` for each source's TTL.
Cache hits avoid repeated page requests; failed requests are not cached as successes.
A 429 stops requests to the affected host; retained successes are reported as partial.

Filtered-out jobs are kept (queue state `not_eligible`, visible in "All jobs"); everything else
lands in the website's Jobs → Find and the terminal UI's Inbox (`F2`). The Sources screen (`F6`)
shows each adapter's last run and error, and `enter` runs one source. `partial` is a problem,
not a healthy empty result: Today, push notifications, Doctor and Sources show it with targeted
recovery guidance. DNS failures call for resolver/provider investigation; robots restrictions
stay restricted; capped queries need narrower coverage; rate limits need cooldown, not a full
rerun.

A job closes (leaves the queues, stays in "All jobs") when Simplify marks it
inactive, or when every source that listed it has answered cleanly
`close_after_missed_runs` runs in a row (`config/sources.yaml`, default 3)
without it. A board that errored, was rate limited or suddenly returned 0 does
not count as a miss. Bounded searches (Workday, JobSpy and the new channels) set
`complete_snapshot: false`: absence from a search never closes a posting. Explicit
source closure/expiry and published research-program deadlines still close records.

### Refresh the shortlist, not the source count

```bash
uv run kitty refresh --limit 10 --dry-run  # inspect favorites-first selection
uv run kitty refresh --limit 10           # bounded authoritative detail checks
uv run kitty refresh --job <ID> --limit 1  # use a local stored job ID; repeat --job
uv run kitty refresh --missing-text --limit 100  # postings a list gave without their text
```

`--missing-text` takes the newest postings that have no text and looks at each once. Sites
that showed postings before go first. A site that shows none in three looks is left alone.

Selection prefers favorites, then missing/stale descriptions within best-first
ranking; `--track` narrows it. Checks use single-posting ATS details or an exact
public JobPosting record, with robots restrictions, pacing and caching. Workday
CXS and native Oracle Candidate Experience details must identify the exact
tenant, site and posting. Unknown vanity-domain mappings, empty details and failed
sources remain uncertain, not closed. No paid services or submissions.

Inbox, Jobs and Job Detail distinguish **verified**, **stale**, **unverified**
and **closed**. Successful live evidence expires after seven days; a discovery
sighting or failed check does not renew it. A generic HTTP error, absent search
hit or different posting is not evidence of closure.

Source facts retain source, URL, observation time and authority. Newer
same-authority evidence can replace old qualifications; weaker or empty evidence
cannot erase them. Manual queue decisions, notes, favorites, tiers, resumes and
reminder dates remain separate. Changed descriptions invalidate old model tiers;
late batch answers with changed inputs are cached but not applied.

The Inbox's "opens soon" line lists watchlist companies with no open posting
whose opening is within 30 days either side of today: from
`expected_open_months` in `watchlist.yaml` when set, otherwise from the day
their first posting appeared last cycle (cycles start July 1). It needs a year
of history, so until then only the overrides produce anything.

## Every day

```bash
uv run kitty today           # due/overdue reminders, deadlines this week, new A/B per track,
                               # weekly progress + streak, failing sources, quiet applications
uv run kitty today --notify  # also push it (ntfy or Telegram, set in .env; off by default)
```

The TUI opens on **Today** (`F1`), the same digest with every line a link.
**Apply** (`F3`) is the apply session: one job at a time from the queue, A tier
first, then B, on one track (`t`) or all. It shows the posting, the resume to
send, the edit notes, your saved answers, preparation state and freshness. `f` fills the
form, you check it and click submit, then `a` records the application (resume,
time) and creates follow-up reminders at +7 / +14 / +21 days (`config/apply.yaml`).
`s` skips, `l` puts it off, `x` marks it not eligible by hand (discover never
undoes that), `q` logs a screening question you could not answer. On the Profile
tab (`F8`) `w` answers a logged question once; the answer goes into `answers.yaml`
exactly as you type it. `kitty status <id> applied` also creates the follow-ups.

**Inbox company search:** press **Ctrl+F**, type a company name or part of one,
then **Enter**. Matching is case-insensitive and company-only, not title/location
search. It preserves the selected track, favorites filter and 14-day/all window;
the counts line shows the active company query. **Escape** clears only that search.
Hidden marked rows are cleared when the results narrow, so batch actions cannot
silently affect a company outside the displayed results.

## Finding companies

```bash
uv run kitty finder          # propose up to 15 firms that match config/skills.yaml
uv run kitty finder --list   # what is waiting for a decision
```

Sources: the YC companies list (hiring), HN "Who is hiring" posters, sponsor lists in
`config/conferences.yaml`, GitHub organisations in your skill areas, and small firms with
SBIR/STTR awards since three years ago (the bulk CSV without abstracts, ~85 MB, downloaded once
and cached 30 days; the awards API answers 403). Each firm is scored against the keywords of
each area in `skills.yaml` (at least two must match), with a one-line reason quoting what
matched; each area stops at its `per_run_quota` and a run never proposes more than 15. For each
one it checks Greenhouse / Lever / Ashby / SmartRecruiters for a board. On the **Finder** tab
(`F9`) `a` approves (the firm joins `watchlist.yaml`, so discover polls it) and `r` rejects
(never proposed again). The website has the same list in Jobs → ⋯ → Job sources → ⋯ → **Look for
companies…**. SBIR only has award titles, so few SBIR firms reach two keywords.

## Applying

```bash
uv run kitty apply 1 2                       # these job ids
uv run kitty apply --top 10 --track embedded # the 10 best new jobs in a track
uv run kitty apply --queued                  # everything in the apply queue
uv run kitty autofill                        # your favorites, best first
```

rika! opens each form in its own Firefox window (a separate profile in `data/firefox/`, so logins
stick and your everyday Firefox is not touched), attaches the track's resume, fills contact and
education fields from `profile.yaml` and screening questions from `answers.yaml`, and stops.
**It never submits.** Check each tab, fill what is left and press submit yourself.

A filled Greenhouse, Lever or Ashby form stands on black. Lit are only what rika! wrote and every required
question that is still empty; an answer it worked out has dots under it. **Tab** goes from one to the next and
ends on Submit. **Escape**, or pressing Submit, brings the company's own page back; Escape again makes it dark.
Every other site, and a page rika! is not sure about, looks as the company made it. `dark: false` in
`config/apply.yaml` turns this off.

### The browser window

It is your system's Firefox (`$KITTY_FIREFOX`, or `firefox` on `PATH`) with remote control on
`127.0.0.1:9333` (`KITTY_BROWSER_PORT`). While it runs, any program on this computer can drive it,
so keep only job-site logins in it. It is a program of its own: closing the terminal leaves it
open. Location requests are blocked in that profile. Keep application tabs open: signing in again
does not bring back an unsent form.

Firefox allows one remote-control session at a time, so stop one worker before starting another.
If the connection breaks while filling, rika! restarts its Firefox and fills that job again, but
only when no tab is waiting for you. Otherwise the job asks for a restart: finish or discard the
waiting tabs, then press **Restart Firefox** in Jobs → Apply, or run `kitty apply restart-firefox`.

### The submit guard

While rika! fills a tab, a guard in it blocks everything that could send the application: clicks on
a submit or final button, Enter, Space on a button and form submits, whoever causes them. If you
click or type in that tab meanwhile, rika! stops filling it and says so ("press Submit again"). The
guard is lifted before the tab is reported ready, and other tabs are never affected.

It also holds every request the tab sends and lets through only what the site's profile allows. A
blocked one stops the fill (`network:` note) and keeps the tab for you. Reports to a third-party
error collector (Cloudflare, Datadog) are dropped without stopping.

After the guard is lifted, rika! keeps reading the tab's address and text (`watch_hours` in
`config/apply.yaml`, 4 at first; `--no-watch` skips it). It never clicks. When Greenhouse, Lever or
Ashby shows its confirmation page, the application is recorded with its resume and follow-ups.
Mark other sites by hand.

### What it fills

- **Facts are never guessed.** An unanswered question stays blank and goes to the list of
  unanswered ones, so you answer it once. Your explicit answers come before anything inferred.
  Enrolment does not establish age, one citizenship does not rule out another, an employer missing
  from the resume does not prove you never worked there, and a current degree is not an earned one.
- **Matching.** `match:` phrases apply an answer to differently worded questions; `choices:` holds
  your wording for lists without a plain "Yes"; `companies:` and `exclude_companies:` limit an
  answer. "U.S.", "USA" and "United States" count as the same words.
- **Work permission** answers apply only to the country they name. A question that does not say
  which country needs a job location that settles it; otherwise it stays blank.
- **Lists.** A choice counts only when the page keeps it after the field is left. A similar name is
  not a match. `answer: "Job Board > LinkedIn"` follows a list with categories. For "How did you
  hear about us?" your saved source comes first, then a plain website or online source; referral
  and "Other" are never picked. A graduation list of terms gets the term of your month (Jan–May
  Spring, Jun–Aug Summer, Sep–Dec Fall).
- **Resume.** It goes into an empty resume field first. What the employer's parser then changes is
  put back, or the page stops for you.
- **Traps.** Hidden fields and honeypots are never written; a required one is reported.
- **Workday** pages are followed through Apply and Next up to Review. Nothing final is pressed. A
  page rika! does not recognize stays yours.

A tab that already holds a form is resumed without replacing what you typed or attached, and only
when it is provably the same posting.

**States** are unattempted, attempted, partial, blocked and ready. Ready means every required field
and upload was verified on a recognized review page, not that the form was sent.

An explicit job id does not skip the eligibility and availability checks. `--include-ineligible`
only studies such a form; it cannot sign in, become ready or be watched.

**When a form gets stuck**, a bounded local helper may wait for loading, retry a blank field it
supports, or write a saved answer again. It never repeats a sign-in, an upload or a submit
(`recovery` in `config/apply.yaml.example`). With your approval for that run, a model can choose
among the same steps; it sees only the structure of the page, no text, labels, answers, addresses or
credentials. What was tried is kept in `application_recovery_events` and in
`data/application-recovery/PROTOCOL_FEEDBACK.md`. The rules are in
[AUTONOMY_PROTOCOL.md](AUTONOMY_PROTOCOL.md).

### Signing in to employers

The website authorizes one reviewed run at a time. For the command line and the terminal UI,
sign-in is off until you put the account in `.private/application-credentials.env`
(`APPLICATION_ACCOUNT_EMAIL=...`, `APPLICATION_ACCOUNT_PASSWORD=...`, `chmod 600`) and list each
site's exact HTTPS origin in `config/apply.yaml`:

```yaml
authentication:
  enabled: true
  allow_account_creation: false   # true also lets it fill Create account / Sign up forms
  allow_account_terms: false      # true authorizes required routine terms/privacy during sign-in too
  account_mode: recognized        # login or create explicitly chooses an account action
  approved_origins:
    - https://example.wd5.myworkdayjobs.com
  existing_account_origins: []    # never create another account on these origins
  manual_account_origins: []      # no automatic credential writes on these origins
```

A refused password is never retried, and a sent form is not proof that an account exists; the next
page is checked. Security questions, SMS, CAPTCHAs, MFA, unusual consent and marketing boxes stay
with you. Credentials are never shown and are removed from reports, notes and errors.

**Grants for a whole family of sites.** Settings → Accounts → **Job sites rika! may sign in
to**, or `kitty apply accounts grant workday` (`revoke` undoes it), approves one family once:
Workday, Oracle, Eightfold or iCIMS. rika! then makes an account on each employer's site with a
password of its own (Keys `APPLY_PW_…`, in the system keyring or the owner-only file), opens the
emailed activation link and signs in. `kitty apply accounts` lists the accounts, without
passwords. A reset link is opened only when it belongs to that employer, passes DKIM and DMARC
in Gmail, matches the recipient and is unused. Limits: 3 new accounts a day, 3 sign-in tries and
2 resets per employer a day. `plus_alias_families: [workday]` gives each employer a
`base+tenant@` address. A locked keyring stops before any browser opens.

**Email verification** uses Gmail in rika!'s own Firefox profile, so sign in to Gmail there
once. Only the approved sender, the exact recipient and a fresh message are read.

**Google sign-in.** Sign in by hand once in the Firefox window rika! opens; its profile keeps the
session. rika! can pick one account that is already signed in on Google's chooser. It never types a
Google password, adds an account or accepts permissions.

What each provider asks for and what remains by hand is recorded in
[APPLICATION_AUTONOMY_RESEARCH.md](APPLICATION_AUTONOMY_RESEARCH.md). Not every site works
unattended.

### Collecting questions first

`kitty questions collect` reads the forms of the queue's jobs without a browser (active, `new`
and `queued`, tiers A and B; `--states`, `--tiers`, `--limit`): Greenhouse from its public API,
Lever from the job's `/apply` page. Ashby, Workday and other sites are skipped with the reason.
One request a second per host, cached for a week. `kitty questions list` prints what is still
unanswered, most shared first, with the choices (`--include-essays`, `--include-demographic`,
`--all`, `--min-jobs N`, `--json`).

### Apply attempts and health

Every browser attempt appends one `apply_attempts` row (the run, of kind `apply` in
`runs`; the ATS family and tenant origin; start, end and duration; how far it got:
live-check, entry, account, verify, page N with its name, or review; the outcome,
`ready`, `needs_owner`, `unsupported`, `failed` or `closed`; a typed cause from a
closed vocabulary, `kitty.core.apply.attempts.CAUSES`, mapped from the blocker
text; the labels of the fields that stopped it; how many owner inputs it relied
on; and whether automation was hidden). `jobs.fill_*` stays the latest snapshot.
A closed job selected for preparation is recorded as a live-check attempt.
Compatibility research is not recorded.

Each field the filler writes records where its value came from: `profile`,
`saved_answer:<question>`, `account` (and, as later steps add them,
`confirmed_rule:<id>`, `resume_derived`, `ai_draft`, `consent_ruling`). **No field
value is stored.** At ready, rika! keeps a salted SHA-256 of each written field's
value (the salt stays in memory). While the watcher waits for your Submit, each
poll re-reads those fields in rika!'s private sandbox and stores the latest hashes.
A passive listener on your Submit click (it never blocks or changes anything)
keeps one final snapshot, even when the page replaces the form with its
confirmation. When the confirmation shows, a changed hash is an owner edit, so it
counts as a rika! error for that field's provenance class. Only fields still on the
ready page are compared.

`kitty apply report [--json]` (and `GET /api/apply/health`) reports the unattended ready rate
(URR) per ATS family. The unit is the job: a job is ready if any attempt reached ready, and a
job with a closed attempt and no ready one is removed. The report also gives URR with no owner
input, Wilson 95% intervals, the top causes for live jobs that were never ready, and per-class
correctness (fields you kept unchanged ÷ fields compared). Fewer than 20 jobs or fields show as
insufficient data.

The `answered` flags of the unanswered-questions queue are re-checked after every
attempt and whenever `answers.yaml` or `profile.yaml` changed since the last
check (readers compare a digest first), so hand edits no longer leave stale rows.

### Reaching the form: liveness, redirects and entry

Before preparing, rika! checks that each posting is still open and finds where its
form really lives (`kitty.core.apply.resolve`). `kitty apply` runs this live check
right before each batch, and `kitty apply resolve` runs it over the queue on its own:

```
kitty apply resolve --dry-run          # every new/queued job: report what would change
kitty apply resolve 12 34              # just these jobs, and write the changes
kitty apply resolve --queued --top 50  # also --track T and --json
```

- **Employer site down.** A posting page whose own HTTP status is 500 or higher
  (for example Workday behind Cloudflare answering 521 "Web server is down") stops
  at once with a `site_error:` note (cause `site_error`, outcome failed). It is
  never marked closed and never counted as an unsupported page; the job is simply
  tried again on a later run. Only the top document's status counts; error wording
  on a page that loaded normally is not a site error.
- **Closed postings** are marked closed with the usual posting-verification fields,
  so they leave the queues (a later open observation reopens them). The markers: the
  posting answers HTTP 404 or 410; its title, heading or alert says it is closed ("no
  longer accepting applications", "this job has been filled", "page not found"…);
  Greenhouse's public `?questions=true` detail answers 404; Workday's public cxs detail
  answers 403 with error `S22` **and** the posting page is an empty `og:title` shell;
  a zapply link that now lands on zapply's generic `/jobs/` listing. Anything else
  (robots.txt, a 403 wall, a timeout) is "unknown" and changes nothing.
- **Opaque redirects** resolve to the employer's posting, stored as the job's apply
  URL without tracking parameters (`utm_*`, `_ccid`, …): zapply and recruitics by
  their HTTP redirects; appcast by the target of its JavaScript redirect (or, when
  only the browser can follow it, from the page the browser landed on); Litos by the
  employer board in its page's `company-logo?board=` parameter and a search of that
  board (Workday, Greenhouse, Lever) for exactly the job's title, broken by its city.
  Under a reviewed web plan the URL is never rewritten, since the plan approved it.
- **Entry routing.** `detect_ats` also recognizes iCIMS, Eightfold (also its
  `/careers/job/<id>` pages on company domains), Phenom, Avature and Oracle Recruiting
  Cloud on company domains (`/en/sites/CX_<n>/job/<id>`). Eightfold Apply links keep
  working when they carry the posting's tracking parameters. On an unrecognized
  employer page, one visible, exact "Apply" link to a recognized family's posting
  (e.g. a Jibe front's link to iCIMS) is followed by navigating to it, never by a
  click; the destination becomes the apply URL.
- **Explicit exclusions** are typed handoffs, `unsupported_flow: <kind>: …`, never
  attempted and counted (with zero credit) in apply health: Indeed's own apply form
  (`indeed_apply`), Tesla's bot wall (`bot_wall`), employer-own login portals
  (TikTok/ByteDance, Amazon, Meta: `employer_portal`), Paradox chats
  (`conversational`), Litos jobs with no unique posting on the employer board
  (`third_party_account`) and malformed appcast targets (`broken_redirect`).

Every request is a public GET (Workday's board search is its one POST), checked
against robots.txt at every redirect hop, at most one per second per host, cached
for an hour. Nothing is clicked, signed in or submitted.

### Favorites and autofill

- Star jobs you like: `*` in the Inbox, Jobs, Apply and Job Detail screens (★ marks them), or
  `kitty fav <ids...>` / `kitty unfav <ids...>`. `kitty favorites` lists them best first. The
  star is the same as **Save** in the website's Find; `kitty list --favorites --best` works too.
  `v` in Inbox / Jobs / Apply shows favorites only.
- More like these: best-first ordering (Inbox, Jobs, Apply, `kitty list --best`,
  MCP list_jobs) ranks jobs that look like your favorites (title, company, tracks,
  description words) above ones that look like jobs you skipped or marked not eligible
  by hand. It comes after eligibility, tier and watchlist priority and before place
  and age, so it never overrides a rule. With no favorites it changes nothing. Job
  Detail and Apply show "like your favorites (+0.45): fpga, track cpu, ...".
- `kitty autofill [--limit N] [--track T] [--no-watch] [--detach] [--dry-run]` (or `F`
  on the Apply tab, `f` on a ★ job there, or `f` on Inbox / Jobs with nothing marked)
  fills your favorites' forms in the rika! Firefox, only those in the
  track the screen is filtered on (`c` on Inbox / Jobs / Apply; `--track`),
  best first, at most `autofill_cap` per run (config/apply.yaml, default 10), waiting
  `autofill_pause_seconds` (default 15) between jobs. **It never submits.** It skips
  closed, applied, skipped / not eligible and verified ready-for-review favorites,
  and says why. Partial/blocked attempts can resume; Workday is inspected rather than
  skipped by hostname. `--detach` keeps it running after the terminal
  closes (own systemd scope; output in data/autofill.log). With ntfy or Telegram set
  up in .env it pushes the summary. Afterwards it watches the tabs like
  `kitty apply` and records each confirmation page as applied.
  Filling temporarily selects each employer tab so Firefox delivers real dropdown
  input. The previous tab is restored only when it remains in the same browser
  window and the user has not selected another tab during preparation.

### Filling in your own browser (shared mode)

By default rika! fills in its own Firefox. With `browser: {mode: shared}` in
`config/apply.yaml`, it fills in your running Firefox or Zen instead, in your own signed-in
profile, through [foxpaw](https://github.com/nunera/foxpaw)'s broker: the browser allows
one remote-control session, and the broker gives every client (each kitty process, an agent's
browser tool) a session of its own. Start the browser with
`--remote-debugging-port=9222` (`browser.port`) and have `foxpaw` on PATH (`browser.foxpaw`);
`foxpaw ensure` starts the broker when it isn't running.

- Each job fills in a window of its own, so several fills run side by side. A tab alone in
  its window is never activated: activating would focus that window and blur the other
  fills' pages, and a dropdown that closes on blur would lose its pick.
- A request held by one fill's submit guard goes only to that fill; when a client leaves,
  its held requests fail rather than go out.
- Pages see your real profile and cookies: that is the point, and the risk. kitty never starts,
  kills or restarts this browser; `kitty apply restart-firefox` refuses in shared mode.

### Terms of service

With `accept_application_terms: true` in `config/apply.yaml`, the filler ticks the
application's own required terms-of-service/use and privacy-policy checkboxes for you (a single
required box naming the terms or privacy policy). Each tick is recorded with the attempt
(provenance `consent_ruling:terms`). A box that also certifies your answers, signs, authorizes a
background, credit or drug check, opts you in to marketing, texts or a talent pool, keeps your data
for future roles, or waives a right is never ticked: it stays a `consent:` handoff. Model
recovery never touches consent.

### Teaching the filler (`kitty apply learn`)

```bash
uv run kitty apply learn 1 2 3 --agents 3   # these jobs, three at a time (shared mode)
uv run kitty apply learn --top 5            # the five best new jobs
```

A developer tool, run from a git checkout of kitty with no uncommitted code. Each job fills in
a fresh process; when it stops, an agent (`learn.teacher` in `config/apply.yaml`, `omp -p` with
Claude by default) reads the evidence (the report, a trace of every page check, the live page)
and teaches the filler: the narrowest fix, with a test, committed in a git worktree of its own
(`data/learn/worktrees/<job>`, branch `learn/<job>`). Lessons reach your branch one at a time,
rebased, through the full test suite, then fast-forwarded; a conflict or a failure drops just
that lesson. Then the job is filled again, up to `--max-lessons` times.

- A stop on a site fewer than `learn.reach_to_teach` open jobs use (its ATS family's, or its
  own domain's when kitty doesn't know the family) isn't worth code: the agent fills that page
  by hand from your profile and answers, presses nothing that navigates or submits, and the job
  ends there. Missing facts are always taught, since an answer helps every job.
- Facts only you have are asked in the terminal, one at a time, labeled with the job.
- Stops only you can handle (a CAPTCHA, a closed posting, your own clicks, account decisions) end
  the job without a lesson. Ctrl-C stops every job at its next step.
- kitty's own Firefox allows one session, so jobs run one at a time there; shared mode fills
  several at once. Evidence and lessons: `data/learn/<job>/<run>/`. Nothing is ever submitted.

On the website, **Teach Rika this form** on a card in Jobs → Apply starts a lesson for that job,
after asking. **Learn from forms I correct** in Form answers is on at first (`learn.auto` in
`config/apply.yaml`): after a run, the stops a lesson can fix are taught without asking, at once
in shared mode, else when the run and its watching end. The page asks you the teacher's
questions; one without an answer within 30 minutes is skipped. It also says why it cannot learn,
for example when the teacher command is missing or the checkout has uncommitted code. The
desktop app has no checkout, so it does not learn.

What only you can do is never taught: sign-in, consent, CAPTCHAs, email verification, hidden trap
fields, and stops that a plain retry fixes. The demo never teaches.

## Triage: optional paid ranking

```bash
uv run kitty triage                 # what a run would send and cost; changes nothing
uv run kitty triage --now --limit 5 # small run now, one request at a time
uv run kitty triage --batch         # everything, as one Message Batch (half price, < 24 h)
uv run kitty triage --collect       # apply finished batches
```

Needs the `ANTHROPIC` key (`kitty keys set ANTHROPIC`, or `ANTHROPIC_API_KEY` in `.env`). Model,
effort, prices and the hard per-run cost cap (`max_cost_usd_per_run`, default $5) are in
`config/triage.yaml`. Every paid run prints the job count, estimated tokens and dollars first
and asks to confirm (`--yes` skips it, for the schedule). A run stops before it could pass the
cap, and a batch is trimmed to fit; the run's cost and cap hits are in `runs`.

Anthropic remains the default (`provider: anthropic`). For OpenRouter Jev, set
the following in `config/triage.yaml`:

```yaml
provider: openrouter
model: typesafe/jev-router
openrouter_max_input_price: 2.0   # USD per million input tokens
openrouter_max_output_price: 10.0 # USD per million output tokens
max_cost_usd_per_run: 1.0
openrouter_daily_budget_usd: 1.0  # optional shared UTC-day reservation ceiling
```

Needs the `OPENROUTER` key ([Keys](#keys-api-keys)).
Jev is a model router, not a job-fetching service: the deterministic DereC4
importer still fetches and parses the repository, then Jev tiers eligible
uncached jobs. No applications are submitted. OpenRouter supports `--now` only;
`--batch` and `--collect` require Anthropic. A flagless preview sends nothing.
Dynamic router prices are bounded by the configured input/output ceilings and
token limits, with worst-case reservations against the per-run cap (including
failed requests); a cheaper response does not authorize extra requests beyond
that reserved budget. Requests require supported parameters and deny provider
data collection; providers that cannot honor the restrictions are not a fallback.
Redacted resume and posting text still leave the machine when paid triage runs.
When a daily ceiling is set, reservations survive failures, process restarts and
overlapping runs; they are not recycled after cheaper responses. The day boundary
is UTC, independent of the scheduler's local-time trigger.

Each paid run requires approval unless `--yes` is explicitly supplied.
`schedule print --with-triage` is a separate unattended-spending opt-in: it emits
`triage --now --yes` for OpenRouter, or collect/batch commands for Anthropic,
and never installs anything. Without that flag scheduling stays free.
The generators accept a single time (for example `times=("07:00",)`) for daily
discovery, optional triage and the digest; the CLI default remains twice daily.

For each job the model returns, as schema-checked JSON: a tier (A careful review,
B fast queue, C kept with a reason), one registered resume with a one-sentence
reason, and up to three edit notes. A note is kept only if its JD phrase is
really in the posting and its resume line is really in that resume; notes say
what to check, never resume text to paste. Answers are cached per (job, model,
prompt), so rerunning costs nothing until a posting, your profile or your
preferences change. A resume you edit or export does not rank ranked jobs again;
the next new job is read against it. Jobs never ranked always go first.

Free, no model call: every discover gives each kept job a rules tier straight
away (A open to underclassmen, B eligible or no bar found, C filtered out with
the reason), so the tier column is never empty; `kitty triage --rules` does the
same on demand. Part-time jobs (triage_depth `rules`) keep that tier; on other
tracks `triage` replaces it with the model's. A tier you set by hand is never
overwritten. Your name, email, phone and profile links are removed from resume
text before it is sent.

**Through OMP** (`provider: omp`): the Claude requests go through OMP's auth gateway
(`omp auth-gateway stdio`) with your Claude subscription login, so kitty holds no key. `--now`
only, sharing Anthropic's cached answers. Using a subscription login outside Claude Code is
against Anthropic's terms for third-party apps: it is off by default, at your own account's risk.
The Instagram story reader follows this provider unless its own `options.provider` says
otherwise. `kitty doctor` checks what the configured provider needs: the `ANTHROPIC` or
`OPENROUTER` key, or for omp that `omp` (or `$KITTY_OMP`) is installed and lists Claude
models (`omp models --json`; no model request is sent).

**Two passes** (`first_pass` in `config/triage.yaml`): a cheaper model ranks every waiting job,
`jobs_per_request` at a time (each answer carries its job id and must pass the same check as a
single answer; a missing one leaves the job waiting). Then the shortlist (jobs it put in tier A,
and tier B at companies of priority `shortlist_priority` or more) gets its full descriptions
fetched and is re-ranked by `model` one by one. Both passes share `max_cost_usd_per_run`.

**Your preferences** (`guidance` in `config/triage.yaml`): plain words added after the ranking
rules ("Rank hardware and robotics above web work"). They are part of every request's cache
key, so editing them re-ranks jobs on the next run.

**Seasons** (`seasons` in a track's `eligibility_rules`, e.g. `[Summer 2027]`): a posting for
another term is not eligible: its parsed season, or a title naming another term ("Winter
2027", "Spring Co-Op", for summer also "Jan - June"). An undated co-op is judged by its
description; "Spring Boot" is not a term.

## Replies from Gmail

Read-only: the only scope the job-status check asks for is `gmail.readonly`.
Rika's email (drafts and sends, see [Email](#email)) uses its own opt-in token,
`data/gmail_compose_token.json`, made by `uv run kitty gmail auth --compose`
(scopes `gmail.readonly` and `gmail.compose`); `gmail check` never uses it. One-time
setup:

1. Open https://console.cloud.google.com/ and create a project (e.g. "kitty").
2. APIs & Services > Library: search "Gmail API" and click Enable.
3. APIs & Services > OAuth consent screen: choose External, fill in the app name
   and your email, then under Audience > Test users add your own Gmail address.
   Leave the app in Testing.
4. APIs & Services > Credentials > Create credentials > OAuth client ID, type
   "Desktop app". Download the JSON and save it as `config/gmail_client.json`
   (gitignored).
5. `uv run kitty gmail auth`: a browser opens; allow read-only access. The token
   goes to `data/gmail_token.json` (gitignored). While the app is in Testing,
   Google expires it after 7 days; run `gmail auth` again when a check says so.

```bash
uv run kitty gmail status            # set up? last check, proposals waiting
uv run kitty gmail check --days 30   # read recent recruiting mail, propose status changes
uv run kitty proposals               # what is waiting for you
uv run kitty proposals confirm 12    # or: proposals reject 12
```

Rules only, no model: a message is classified as rejection, offer, interview or OA from explicit
phrases ("unfortunately", "online assessment", "pleased to offer"...; phrases inside "if ..."
sentences don't count, so "we received your application" is ignored), and matched to one open
application by company name. An assessment, interview or offer that fits several of your
applications at one employer waits on the newest one sent before the email, and says so. Anything
else ambiguous is skipped and counted. Each message is looked at once (`gmail_messages` table). A
proposal changes nothing until you confirm it. On the website that is Jobs → Track; in the
terminal UI, on the **Pipeline** tab `v` lists proposals (`y` confirm, `n` decline) and `G`
checks Gmail in the background.

When Google ends the access, Track says "Rika couldn't read your email"; **Connect Gmail again**
is behind it. To check every morning, add this as the first line of the discovery service; the
`-` lets the rest of the run go on when the check fails:

```ini
ExecStart=-/path/to/uv run kitty gmail check --days 14
```

## Reports and export

```bash
uv run kitty report                  # response rate by resume, track, source and tier
uv run kitty export                  # data/export/<date>/{jobs,applications,status_events}.csv
uv run kitty export -f json          # data/export/kitty-<date>.json
```

"Heard back" = OA, interview, offer or rejection; "OA+" = OA or further. The
**Reports** tab (`F10`) shows the same tables; `e` / `j` write the CSV / JSON
export. CSV cells that start with `= + - @` get a leading `'`, so a spreadsheet
never runs them as formulas.

## MCP server

`uv run kitty mcp` serves the core over stdio (`--demo mcp` uses the demo DB).
Register it in an MCP client:

```json
{
  "mcpServers": {
    "kitty": {
      "command": "uv",
      "args": ["run", "--project", "/path/to/kitty!", "kitty", "mcp"]
    }
  }
}
```

Job-search tools (the applyai module): `today`, `list_jobs`, `get_job`,
`preparation_plan`, `weekly_progress`, `list_questions`, `finder_candidates`,
`list_proposals`, `list_resume_versions`, `get_resume_version`, `mark_applied`,
`set_status`, `skip_job`, `mark_not_eligible`, `confirm_proposal`, `reject_proposal`,
`run_discover`. None submits anything, writes or suggests screening answers, or writes
resume text; `mark_applied` only records an application you already submitted. Finder
approvals stay in the TUI. Each call opens and closes its own database connection. A
module that is off has no tools here: with neither applyai nor workspace on, the server
lists none.

`preparation_plan(track?, limit?)` lets an agent inspect the same favorites-first,
track-scoped batch as local autofill, with the configured hard cap and reasons for
leaving jobs out. `list_jobs`, `get_job` and selected plan jobs expose stored
preparation states, attempt/readiness timestamps and blockers, not browser-control
identifiers. This is a local snapshot, not a live browser check or a reservation:
ready means verified at the last attempt, not submitted. Planning does not open
Firefox, contact employers, fill forms or change applications/statuses; normal
workspace initialization may still migrate SQLite and sync local configuration.

### Notes tools

These need the Workspace module.

The same server reads and writes your notes as blocks (`kitty.core.block_api`):

| Tool | What it does |
|---|---|
| `list_pages(query?, kind?, limit?)` | note pages, documents, quick notes and sheets, newest edit first |
| `get_page(page)` | one page as a block tree: `id`, `type`, `text`, `props`, `tags`, `order`, `children`, `cite` |
| `search_blocks(query, limit?)` | full-text index (as Ctrl + K), one hit per block, matches in `**bold**` |
| `get_backlinks(target)` | `((references))`, `[[links]]`, unlinked title mentions, tagged blocks |
| `list_tags()` | every tag with its keywords, aliases and count |
| `create_page(title, notebook?, blocks?)` | a note page, optionally with blocks |
| `append_blocks(page, blocks, parent?, revision?)` | blocks at the end of a page or block |
| `insert_blocks(blocks, after? / before? / parent?, revision?)` | blocks next to a sibling |
| `update_block(block, text?, type?, props?, revision?)` | new text, type or `checked`/`collapsed`/`language`; on a page's own block, a new title |
| `move_block(block, after? / before? / parent? / page?, revision?)` | within a page or to another note page |
| `delete_block(block, revision?)` | to Trash |
| `add_to_inbox(blocks)` | blocks at the end of the Inbox page |
| `quick_note(text)` | a new quick note |
| `tag_block(block, tag, create?)` | attach a tag by ID or name |

A page is its block ID or a note page number; `blocks` is a list of strings (text
blocks) or `{type?, text?, props?, children?}`. Every read reports the op-log sequence
`seq` it reflects and cites each block as `((id@seq))`, the block as it was at that
moment (History shows it again). A `((id@seq))` pasted into a note is a block reference
like `((id))`: Notes previews it and it counts in backlinks. Every write is one block
transaction, exactly like typing in the editor: it is in History and Trash, appears
live in every open rika! window, and attaches *always* tags and updates the search
index. Writes return `seq` and the page's `revision`; pass the `revision` from your last
read and a page edited since is refused (409) instead of overwritten. Only note pages
are written, only with text blocks: documents keep their Markdown editor, quick notes
their own (`quick_note` only creates one), sheets their grid (read here, rows as `sheet_row`
blocks) and canvas elements the canvas. The tools read
and write blocks only, never jobs, applications, the profile, answers or resumes.

The same functions are on the command line and over HTTP:

```bash
kitty notes ls [TITLE] [--kind page|document|quick_note|sheet] [--json]
kitty notes show <PAGE> [--json]           # outline; --json is get_page
kitty notes search "<text>" [--json]
kitty notes new "<title>" [TEXT...] [--notebook <title>] [--json]
kitty notes append <PAGE> TEXT... [--type to_do] [--parent <block>] [--revision N] [--json]
kitty notes inbox TEXT... [--json]
kitty notes quick "<text>" [--json]        # '-' as a TEXT reads it from stdin
kitty notes sessions [--kind agent|client|user|system|peer|all] [--json]
kitty notes undo-session <SESSION> [--dry-run] [--json]
kitty notes citations "((id@seq))"... [--json]   # changed since? with a word diff
```

**Who made each edit.** History records, besides the device, who made each
transaction: you (windows and the editor), an agent (`kitty mcp`: one session per server
process, named by the MCP client; `kitty notes`: one per command, or
`KITTY_AGENT_SESSION`, named by `KITTY_AGENT_NAME`; rika!'s assistant: one per
conversation), a connected app (by its pairing name), rika! itself (migrations,
compaction) or a paired device (with the actors whose changes it carried). A page's
**History** names the actor of every session, each kind (you, an agent, with Claude,
Codex, omp and rika! told apart, a connected app, rika! itself, a paired device) with its
own icon and theme colour, and filters by it. **Undo this agent session…** (in History,
`undo_agent_session` over MCP, or `kitty notes undo-session`) first shows what it will do:
each block's text now, struck through, and the text it goes back to. Then it reverts
everything that session wrote on every page as one new step: anything someone else
changed since is kept and listed, never overwritten. A block written with a pinned
citation `((id@seq))` is underlined in the warning colour when the cited block changed after
that moment; clicking it shows the change word by word.

`kitty notes` belongs to the workspace module. Over HTTP (UI secret required, like
every route): `GET /api/blocks/pages`, `/api/blocks/search?q=`, `/api/blocks/backlinks?id=`
and the existing `/api/blocks/page`; `POST /api/blocks/pages/create`, `/insert`,
`/update`, `/move`, `/delete`, `/inbox` (see `src/kitty/web_blocks.py`). The MCP server and
the CLI still open the database directly; a window sees their writes through the live
channel, which follows the log.

## Proposed effects and pending approvals

An agent can ask instead of acting (`kitty.core.effects`, the effects kernel). Each request is
an *effect*: a kind, an exact payload, the *preconditions* it was proposed against (for a block
deletion: the block and everything under it) and who proposed it. It waits in rika!'s **pending
approvals**, a non-blocking prompt above every page showing what would happen, the agent, and
the values that are checked again before it runs. **Approve** binds to that exact proposal (its
SHA-256 digest); the approval is single-use, lasts two minutes and belongs to this rika! window
session. Before it runs, every precondition is read again: if the block was edited, gained a
child or vanished, the effect is **refused** and the agent has to propose it again. Proposals
expire (a block deletion after an hour). Agents can propose, never approve: approving and
executing exist only behind the UI secret.

| Tool / command | What it proposes |
|---|---|
| `propose_delete_block(block, reason?)` / `kitty effects propose-delete <BLOCK> [--reason]` | move a block and its children to Trash |
| `propose_submit_application(job_id, reason?)` / `kitty effects propose-submit <JOB>` | that **you** submit an application |
| `get_effect(effect_id)`, `get_application_proposal(effect_id)` / `kitty effects show <ID>`, `kitty effects list` | a proposal's state and transitions |

`submit_application` has no executor and none can be registered: it shows exactly what
would be submitted (posting, application URL, the resume that would be attached and
the preparation state), and **Approve (I'll submit it myself)** only records your
decision and tells you to submit it in your browser. Mark the job applied afterwards.
Over HTTP (UI secret; answered by rika-server): `GET /api/effects`; `POST
/api/effects/approve`, `/execute` (`submit_application` answers 400: it has no executor)
and `/deny`.

In a rika! Agent tab (`KITTY_AGENT_TOKEN`) `propose_delete_block` and `get_effect`
go through rika!'s mediator like the notes tools: `kitty mcp`, `kitty effects
propose-delete` / `show` and `POST /api/ingress/agent/call` propose as the tab's
session, the proposal is journaled (a write of that block, so the agent policy can
refuse it), and `get_effect` shows only that session's proposals. `propose-submit` and
`list` do not run in a tab. The token never approves: the approval routes take only
the UI secret of rika!'s own window.

The views that already asked before acting use the same kernel for their own Approve:
an AI request's preview and run, application preparation's plan and start, and Google
Calendar's push preview and sync / exact resource operations. Their flows are
unchanged; a change between preview and approval refuses the run. Each route approves
only its own kind of effect: an effect ID from another view is refused (403).

## Resume files and the coach

Resumes live in `resumes/` (gitignored) and are registered by label; each track
sends its `default_resume`. Add one from the Profile screen (`F8`, `n`) or with
`kitty resumes add <file> --label <label>`.
Choose labels and track mappings for your own files in local configuration.
Resume sources, generated documents and any rendering scripts containing personal
content must remain in the ignored `resumes/` directory.

**Resume (`F7`) opens the resume library:** all active registered files, including
variants that are not a track default. Select a row to see its full local path and
description; `Enter` or `o` opens that PDF in the local viewer. The table shows
effective default-track assignments and missing files. `r` refreshes the library;
browsing or opening a PDF never changes a default or an application attachment.

The **Posting evidence** tab within Resume (`F7`, or `kitty coach [--track T]`)
counts, per track, how often postings mention each term in
`config/resume_terms.yaml`, with resume-line and job-description evidence.
Counts are vocabulary measurements, not an ATS score or proof of experience.
`t` / `T` changes the coach/candidate track, not the all-resumes library.
The coach remains read-only; candidate generation is separate.

### Local deterministic editing

```bash
uv run kitty resumes improve --track <TRACK> --source resumes/source.html
uv run kitty resumes versions --track <TRACK>
uv run kitty resumes review <VERSION> --open
uv run kitty resumes promote <VERSION>
uv run kitty resumes reject <VERSION>
uv run kitty resumes rollback --track <TRACK>
```

`improve` creates a candidate HTML/PDF and an audit manifest, not a new default.
`--source` can be omitted only when the source is unambiguous; `--min-postings`
sets the minimum cohort size (default 5). Review includes exact patches and diff,
existing-fact anchors, quoted JD evidence, cohort/source coverage, measurements,
warnings, missing-fact review items and PDF/layout validation. Open the PDF and
inspect it before approving.

On **Resume (`F7`)**, `g` generates a candidate, `v` opens version history/review,
and `b` requests rollback. The exact review screen uses `o` to open the local PDF,
`p` to explicitly approve/promote, and `x` to reject. Promotion and rollback require
confirmation. Rejection retains the audit artifacts.

The editor is local and deterministic: **no hosted AI, no uploads and no paid AI
calls**. It supports narrowly audited wording substitutions and evidence-ranked
ordering of already-supported skills/bullets within their semantic sections.
It does not write arbitrary new prose or add a skill because employers mention it.
Contact, education, dates, metrics and project status remain protected; unsupported
facts become review items. Source/artifact hashes and validation guard promotion.
Originals and immutable version artifacts are retained.

Promotion changes only the default for **future unchosen jobs**. Existing job
choices, open application attachments and historical application resume associations
are not rewritten. Rollback restores the prior default, not historical rows.

The [resume improver research](RESUME_IMPROVER_RESEARCH.md) retains primary-source comparisons
of Jobscan, Teal, Rezi, Resume Worded, Reactive Resume and Google Docs. Open-ended rewriting
stays outside this bounded improver; the [Resumes page](#resumes) is where you write.

## The terminal UI

```bash
uv run kitty add https://jobs.example.com/postings/123 --track quant
uv run kitty add <url> --fetch                 # fetch the page title to prefill, still editable
uv run kitty status 12 oa --when 2026-10-01    # or press s in the TUI
uv run kitty list --track quant
uv run kitty resumes add resumes/quant.pdf     # stores path + hash + your description
uv run kitty import csv old-applications.csv   # preview, confirm, then write
uv run kitty tui
```

### Its screens

The tabs at the top of every screen follow a job's life, left to right, and can be clicked:
**Today** `F1` (what is due, what is new) → **Inbox** `F2` (decide on new postings) → **Apply**
`F3` (the apply session) → **Jobs** `F4` (everything kept) → **Pipeline** `F5` (applications by
stage) → **Sources** `F6` (where postings come from), then **Resume** `F7` (resume library and
posting evidence), **Profile** `F8` (facts, resumes, preferences, answers), **Finder** `F9`
(companies to watch) and **Reports** `F10` (who hears back, export). The line under the tabs
says what the current screen is for. On Today every line that needs action is a link to the
screen that handles it.

Colours keep one meaning everywhere: ember = keys and things you can act on, green = good,
gold = look closer, red = problem, grey = done or unimportant. 

### Its keys

| key | does |
| --- | --- |
| `?` | help overlay, built from the current screen's real bindings |
| `ctrl+p` | command palette: screens, actions, and jobs by company/title |
| `F1`-`F10` | Today, Inbox, Apply, Jobs, Pipeline, Sources, Resume, Profile, Finder, Reports (or click the tabs) |
| `v` `G` | Pipeline: review Gmail proposals (`y` confirm, `n` decline), check Gmail now |
| `a` `r` `R` | Finder: approve into the watchlist, reject for good, run the finder |
| `e` `j` | Reports: export CSV / JSON to data/export/ |
| `a` `s` `l` `x` `q` | Apply session: applied (after you submit), skip, later, not eligible, log a question |
| `w` | Profile: answer a logged screening question (saved to answers.yaml) |
| `f` | fill & open the application form(s): marked Inbox rows, or the selected job. On Inbox / Jobs with nothing marked, and on Apply when the job shown is ★ (or `v` is on), every waiting favorite in the current track instead (like `F`). On Apply a plain fill moves to the next job; filled jobs wait at the end of the queue |
| `*` `v` | Inbox / Jobs / Apply / Job Detail: star or unstar (marked rows or the selected job); show favorites only |
| `F` | Apply: autofill the current track's favorites, temporarily selecting each employer tab (never submits) |
| `c` | Inbox / Jobs / Apply: choose one track (quant, parttime, ...) or every track; Escape keeps the current selection. On Jobs it narrows the saved view; on Apply it also scopes favorite filling |
| `esc` | back from Job Detail |
| `space` | Inbox: mark a row; `t` tier, `g` add track, `x` skip act on every marked row |
| `w` | Inbox: last 14 days / all new jobs |
| `1`-`9` | switch saved view (titles are on the views line) |
| `/` | filter bar; `escape` clears it |
| `a` | add a job by pasting a URL |
| `enter` | open Job Detail |
| `s` | change status (records the application if there is none yet) |
| `u` | undo the last status change (status changes only) |
| `n` `d` | next action date+note, deadline |
| `k` `t` `R` `e` | queue state, tier, resume pick, your notes |
| `t` `T` | Resume screen: next / previous coach and candidate track; the library still lists every resume |
| `g` `v` `b` | Resume screen: generate local candidate, versions/exact review, rollback default |
| `enter` `o` | Resume library: open the selected local PDF without changing its default or attachments |
| `o` `p` `x` | Resume review: open PDF, explicitly approve/promote, reject |
| `e` `n` | Profile screen: edit a config file in `$EDITOR`, add a resume |
| `o` | open the posting in your normal browser |
| `left` `right` | move between pipeline columns |
| `ctrl+r` | reload the yaml config and sync it |
| `q` | quit |

## Config

| file | committed? | what it is |
| --- | --- | --- |
| `profile.yaml` | example only | applicant facts; nothing is invented. `discipline` fills Major / Discipline / Field of study; `discipline_by_track` supplies track-specific values |
| `tracks.yaml` | example only | tracks: search terms, sources, location and eligibility rules, default resume, triage depth, weekly target |
| `sources.yaml` | example only | discovery adapters, rate limits, cache TTLs |
| `watchlist.yaml` | example only | company boards (`workday`: `tenant/wdN/site`; `workable`: account slug); `ats: none` keeps unpollable companies with reasons in `notes`; optional tags describe programs or locations |
| `answers.yaml` | example only | user-authored screening answers; optional `match`, `choices`, company and track scopes |
| `resume_terms.yaml` | example only | terms counted by the resume coach |
| `triage.yaml` | example only | triage model, effort, prices and per-run cost cap |
| `apply.yaml` | example only | follow-up reminder days, archive suggestions, deadline window |
| `skills.yaml` | example only | focus areas and per-run quotas for the company finder |
| `conferences.yaml` | example only | exhibitor/sponsor lists for the company finder |
| `gmail_client.json` | no | the Desktop OAuth client for Gmail, downloaded from Google Cloud |
| `views.yaml` | example only | saved views for the list screens |

The table names runtime files under `config/`; Git contains only their
`.yaml.example` counterparts. Example applicant details are fictional and must be
replaced locally before filling real forms.

Every file is validated on load, and errors point at the line:

```
config/tracks.yaml:6  tracks.1.weekly_targt: Extra inputs are not permitted
    fix: unknown key - remove it or check the spelling
```

## Database

SQLite at `data/apply.db` is the single source of truth. Schema changes are
numbered `.sql` files under `src/kitty/db/migrations/`, applied in order and
recorded in `schema_version`; `kitty init` migrates in place.

Worth knowing:

* `status_events` is **append-only**. Undo appends a reverting row that points at
  the row it undoes, so the history shows both steps. Gmail writes rows
  with `state='proposed'`, which change nothing until you confirm them.
* `jobs.queue_state` (new / queued / later / skipped / not_eligible / applied) is
  separate from `applications.status`. Skipping a job never creates an
  application row.
* `record_events` is **append-only** too: every successful content change made in
  the website (saving a page, creating a quick note or calendar event, editing a
  deck…) appends one row with only its section, entity, entity id, action and
  route, never a title or body. Settings, previews, timer and practice controls,
  background imports and changes already logged elsewhere (`flash_reviews`,
  `status_events`, `study_sessions`) are not captured; the route lists live in
  `kitty.core.record_events`.
* `apply_attempts` is **append-only** (an update trigger refuses changes): one row per
  preparation attempt, never a field value. `jobs.fill_*` keeps only the latest
  state. See "Apply attempts and health" above.

## Tests

```bash
uv run pytest                                            # the core, the CLI, the TUI and the web API
npm --prefix web run check                               # Svelte and TypeScript
cd web && node --experimental-strip-types --test tests/places.test.mjs   # one website test
```

The TUI tests drive the real app, so a broken key binding fails there. Website tests named
`*.browser.test.mjs` need Playwright's browsers and run against a disposable workspace.
