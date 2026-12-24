<!-- The banner and buttons are drawn by art/ in github.com/ZacharySF/ZacharySF. -->
<p align="center">
  <picture><source media="(max-width: 600px)" srcset="docs/assets/banner-phone.svg"><img src="docs/assets/banner.svg" width="100%" alt="rika!: a home for your beautifully tangled mind. The rika! cat looks out of its box beside the name. On the right is the Brain view, a brain made of thousands of glowing threads in coral, apricot and sky, one point for everything you've written, studied and planned."></picture>
</p>

<p align="center">
  Your notes, documents, studying and plans, in one desktop app.<br>
  They're kept on your own computer, and your notes can link to each other, down to a paragraph.<br>
  Rika, its optional AI assistant, reads what changed and drafts your replies. You press Send.
</p>

<p align="center">
  <a href="#download"><b>Download</b></a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#a-look-around">A look around</a> ·
  <a href="#keys-worth-knowing">Keys</a> ·
  <a href="#run-it">Run it</a> ·
  <a href="#under-the-hood">Under the hood</a> ·
  <a href="#reference">Reference</a>
</p>

## What rika! is

The thing you're looking for is always in the other app. The note is in one place, the reading is in another, and the deadline they both belong to is on a calendar that has never heard of either.

In rika!, a paragraph can belong to a project, a question and next Tuesday's study session all at once. You don't have to file it right the first time. Write it down, link it when you know where it goes, and **home shows you what's next**:

<img src="docs/screenshots/readme/home.jpg" width="100%" alt="The rika! home dashboard on black: the Rika panel on the left with three drafted replies waiting for Send; today's schedule, a quick note and a focus timer in the middle; up next and an agent session on the right.">

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/readme/brain.jpg" width="100%" alt="The Brain view: a glowing neural-network brain threaded in red, orange, yellow, green and blue, above a legend counting calendar, applications, jobs, reminders and flashcards."><br><b>See all of it at once.</b> Every record and every edit is a point in the Brain, and a flat map shows how the sections connect.</td>
    <td width="50%" valign="top"><img src="docs/screenshots/readme/calendar.jpg" width="100%" alt="The calendar's week view: one row of controls, a hairline grid of grey events and today's date in a filled circle, with a small month and the selected day's agenda on the right."><br><b>Give it a time.</b> A calendar, tasks and goals, with flashcards beside what you're learning.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/readme/rika.jpg" width="100%" alt="Rika's page: the conversation with three drafted email replies on the left, and on the right four coding agents with their task, context, tokens, cost and state."><br><b>Replies, already drafted.</b> Rika writes them and watches your coding agents. No reply is sent until you say so.</td>
    <td width="50%" valign="top"><img src="docs/screenshots/readme/edit.jpg" width="100%" alt="Edit mode on the Find jobs page: a clock and a quick note dragged onto the page, a dashed outline with a grip around the quick note, and a small bar at the bottom with Widgets, Parent, Remove widget, Reset page and Done."><br><b>Move anything.</b> Drag a block, stretch it, drop in a clock or a quick note, on any page.</td>
  </tr>
</table>

<p align="center"><sub>These show a demo workspace with made-up data.</sub></p>

## Download

<p>
  <a href="https://github.com/ZacharySF/rika/releases/latest"><picture><source media="(max-width: 600px)" srcset="docs/assets/download-linux-phone.svg"><img src="docs/assets/download-linux.svg" width="512" alt="Download for Linux: AppImage or .deb, for Ubuntu 22.04 and newer"></picture></a>
  <a href="https://github.com/ZacharySF/rika#which-file"><img src="docs/assets/download-nixos.svg" width="158" alt="NixOS: run the AppImage with appimage-run"></a>
  <a href="#run-it"><img src="docs/assets/run-source.svg" width="158" alt="Source: run it yourself"></a>
</p>

1. Get the latest release above.
2. Install the `.deb` with your software installer, or run the AppImage.
3. Open rika! and choose **Start locally**. You don't need an account.

<details>
<summary><b>Updating, backing up, and other computers</b></summary>

| If… | Then… |
| --- | --- |
| you want the newest version | Use **Check for updates** in the app. Updates are signed, and your workspace stays where it is. |
| you want a backup | **Settings › Backup** saves the whole workspace to one file and restores it into a new folder. [How it works](docs/GUIDE.md#backup-and-restore) |
| you use two computers | [Device sync](docs/GUIDE.md#device-sync) carries your notes. It doesn't carry attachments, calendar, study, jobs or settings. |
| you want your notes on GitHub | [GitHub backup](docs/GUIDE.md#github-backup) copies them there. It can't restore them. |
| you're on Windows, macOS or ARM | There's no build for those yet. It's Linux x86_64 only: Ubuntu 22.04 or newer, or glibc 2.35 or newer for the AppImage. |

</details>

<br>

## How it works

**Catch the thought.** Write in blocks. Link a page with `[[wiki]]` links, or point at one exact passage with `((block))` references. Follow the backlinks, spread an idea across a canvas, or turn it into a mind map. Documents, PDFs and floating quick notes live in the same workspace.

**Give it somewhere to go.** Keep flashcards beside the material you're learning. Put the next step on your calendar or task list, set a goal, and see what moves it.

**Follow the thread.** The Brain is a map of everything you've written, studied and planned. If you'd rather have flat ground, the 2D map shows your sections and how they connect.

**Hand off the loose ends.** Rika reads what changed overnight and tells you in a few lines. She drafts the replies and you send them. Type to her, or talk if you turn Voice on, and press **Ctrl + R** to bring her up over whatever page you're on. She thinks with a cloud model on your own key, so what she reads to answer you leaves your computer. Without a key she only runs simple commands.

**Keep the parts you use.** Everything past the core is a switch. Turn a part off and it leaves the menus, but its data stays. The heavy ones download only when you ask for them.

<br>

## A look around

What's in it, one line each. Open any of them to read more.

<details>
<summary><b>Rika.</b> She reads, drafts and keeps an eye on your agents.</summary>

Rika thinks with a cloud model through [OpenRouter](https://openrouter.ai), on your
own key, so what you ask her and what she reads to answer goes there. It's optional:
without a key she still runs simple commands, and notes, plans and study don't need one.

She has a page of her own for everything else: the coding agents working for
you (what each is doing, how full its context is, what it has cost), the skills
you can drag onto one, what she remembers, and what all of it has used.

</details>

<details>
<summary><b>A home you arrange.</b> Start from a ready-made layout, then rearrange any page.</summary>

Press **Ctrl + Shift + Space** on any page. Drag a block where you want it, pull
an edge to resize it, and open **Widgets** to drag in a clock, a quick note or
your goals. Press Done and the page stays that way.

Home goes further: forty-one templates to start from (six open on one question to Rika,
like "What do you want to learn?"), widgets in the order you like, Rika on the left, in the
middle or on the right, and six quiet tones to tell them apart. That's the source as it
is now. The v0.3.44 download has eighteen, and none of the question ones.

</details>

<details>
<summary><b>Themes.</b> Black by default. Seventeen more when you want them.</summary>

rika! opens in **Black**: white type, hairlines, nothing glowing. Turn Themes on
for seventeen more, from Nord and Gruvbox to **Kitty**, a record sleeve from
about 1999 with one of three film stills behind it, framed afresh each time you open it.
Press **Ctrl + Y** to slide through them live; Enter keeps one, Esc puts yours back.

Turn **Animations** on and pages turn instead of blinking: they slide in the
order of the bar, grow out of what you pressed, and the marker of where you are
glides over. Everything stops if your system asks for less motion.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/readme/kitty.jpg" width="100%" alt="The Kitty theme: the same home in heavy capitals and tube yellow over a green, grainy film still of a corridor, with the page's name running down the edge."><br><b>Kitty.</b> The same home on a different night.</td>
    <td width="50%" valign="top"><img src="docs/screenshots/readme/themes.jpg" width="100%" alt="The theme carousel: five theme cards in a row over a blurred, blossom-pink preview of the page, with Blossom raised in the middle and the hint 'Ctrl + Y next, Enter keep, Esc undo' beneath."><br><b>Ctrl + Y.</b> Sliding through them, with Blossom up next.</td>
  </tr>
</table>

</details>

<details>
<summary><b>Modules.</b> Every part past the core, one switch each.</summary>

<img src="docs/screenshots/readme/modules.jpg" width="72%" alt="Settings, Modules: switches for ApplyAI, Workspace, Math, LearnHarness, Terminal, Voice, Brain, Themes, Animations and Icons, each with one line saying what it does.">

| Module | What it brings |
| --- | --- |
| **Core** · always on | Home, Rika, tabs, search, settings and module selection. |
| **Workspace** | Notes and block references, documents and PDFs, canvas, mind maps, flashcards, study, calendar, tasks, goals and floating quick notes. |
| **Terminal** · download | Your own [herdr](https://github.com/herdrdev/herdr) session in a tab. Open omp, Claude or Codex in labelled agent tabs with live activity. |
| **ApplyAI** · optional | Career: Find, Saved and Track in one bar. It fills forms but **never submits an application** and never invents facts about the applicant. |
| **Math**, **LearnHarness**, **Voice** · download | Checked math practice, the LearnHarness app inside Study, and talking to Rika. Each fetches what it needs when you turn it on. |
| **Brain** · download | Your workspace as a 3D brain or a 2D map, as its own view. |
| **Themes**, **Animations** · download | Seventeen more looks, and motion for pages, widgets and menus. Off until you ask. |
| **Icons** | An icon beside every name, if you like them there. |

The installer carries the window, Rika and the core. Everything heavier is a **pack**: it downloads from the release
when you switch its module on, is checked against a signed list, and is removed when you switch it off and say so.

Disabled modules disappear from navigation, routes, workers and MCP tools;
**their data stays intact**. Install add-ons from a GitHub release in
**Settings → Modules**, checked against the release's SHA-256.
The [module guide](docs/MODULES.md) explains the format and how to publish one.

</details>

<details>
<summary><b>A terminal in a tab.</b> Your own terminal sessions, with each coding agent in a tab of its own.</summary>

The Terminal module streams herdr into the window over a same-origin WebSocket.
Open the full herdr view in a tab, with coding agents in their own tabs.

If you separately install [Stencil Tern](https://stencil.so/tern), rika! can
also drive its own Tern session: list live and exited panes, run a command,
focus a pane, or capture one to a quick note.

</details>

<details>
<summary><b>Looking for work.</b> It finds jobs and fills in the forms. It never presses Submit.</summary>

**Career** keeps the search in one place: **Find** what's open, keep what you
like in **Saved**, and follow what you sent in **Track**, with Rika in a column
beside it. **Ready to apply** narrows Find to the jobs you can fill in now.

<img src="docs/screenshots/readme/jobs.jpg" width="100%" alt="Career's Find jobs page: Find, Saved and Track across the top, a list of ranked jobs with two ticked, and a small bar at the bottom offering Save, Change, Check and Fill in 2 forms.">

Tick the jobs and press Fill. rika! fills in what it knows, never makes up anything about you, and stops before Submit every time.

</details>

<br>

## Keys worth knowing

| Keys | What they do |
| --- | --- |
| <kbd>Ctrl</kbd> <kbd>Space</kbd> or <kbd>Ctrl</kbd> <kbd>K</kbd> | Search commands, sections and jobs. From Home with Math on, use <kbd>Ctrl</kbd> <kbd>K</kbd> |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Space</kbd> | Edit the page you're on |
| <kbd>Ctrl</kbd> <kbd>R</kbd> | Rika over the page; again or Esc to close |
| <kbd>Ctrl</kbd> <kbd>J</kbd> | Ask Rika from anywhere but a terminal |
| <kbd>Ctrl</kbd> <kbd>O</kbd> | Every open tab as a card: arrows or 1–9, Enter to open |
| <kbd>Ctrl</kbd> <kbd>Tab</kbd> · <kbd>Ctrl</kbd> <kbd>T</kbd> · <kbd>Ctrl</kbd> <kbd>W</kbd> | Next tab · new tab · close tab |
| <kbd>Ctrl</kbd> <kbd>Y</kbd> | Slide through your themes live |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>F</kbd> | Fill the window with the focused panel |
| <kbd>?</kbd> | Every shortcut for the screen you're on |

<br>

## Run it

You need Git, Python 3.12 with [uv](https://docs.astral.sh/uv/), Node 22 or newer, and Rust. This opens a throwaway workspace full of made-up data:

```bash
git clone https://github.com/ZacharySF/kitty.git
cd kitty
uv sync
npm --prefix web ci
npm --prefix web run build
cargo build --release --manifest-path server/Cargo.toml   # rika-server, the local front
uv run kitty-web --demo
```

Open the `http://127.0.0.1:…` address it prints. `localhost` won't work, because the server checks the exact host. When you want a workspace of your own:

```bash
uv run kitty init
uv run kitty-web
```

The project used to be called `kitty`, so the repository and the command still are. It has nothing to do with the `kitty` terminal. The [full guide](docs/GUIDE.md) covers modules, the desktop build, configuration and every command.

<br>

## Under the hood

Nothing in the core knows about a screen, so the app, the command line, the terminal interface and the MCP server all work on the same database. It began in Python and is moving to Rust one route at a time. A route moves only with a test that it answers exactly as the Python did ([how, and what stays](docs/rust-core-design.md)).

<details>
<summary><b>How the pieces connect</b></summary>

```mermaid
flowchart LR
  subgraph Desktop["Tauri shell (Rust)"]
    Updater["Signed updates"]
  end
  UI["Svelte 5 + TypeScript UI"]
  Front["rika-server (Rust)<br/>loopback HTTP + WebSocket,<br/>the routes already moved"]
  Worker["Python worker<br/>the routes still to move"]
  CLI["CLI (Typer)"]
  TUI["TUI (Textual)"]
  MCP["MCP server"]
  Core["Python core<br/>(no UI imports)"]
  DB[("SQLite<br/>numbered migrations")]
  Herdr["herdr sidecar"]
  Packs["Signed module packs<br/>(release downloads)"]

  Desktop --> UI
  Desktop --> Front
  UI --> Front
  Front --> DB
  Front -->|"everything else"| Worker
  Front -.->|"on request"| Packs
  Worker --> Core
  CLI --> Core
  TUI --> Core
  MCP --> Core
  Core --> DB
  Worker -->|"terminal socket"| Herdr
```

</details>

<details>
<summary><b>Your data.</b> Edits are never silently lost.</summary>

- **Edits are never silently lost.** Pages, folders and block outlines carry a revision;
  a save against a stale revision is rejected, and a second window editing the
  same note offers *Load latest* or *Keep mine* instead of overwriting.
- **References point at rows, not copies.** Block references resolve the
  authoritative block at read time, with parent-cycle checks and bounded
  expansion.
- **History is append-only where it matters.** Application status changes are
  events; undo appends a reverting event instead of rewriting history.

</details>

<details>
<summary><b>Security.</b> The local server isn't an open door.</summary>

- **The local server is not an open door.** It binds to loopback, checks the
  exact Host and Origin, requires a custom header on every mutation, and requires
  a per-launch secret only rika!'s own windows hold on every API call and
  WebSocket, so a local program that forges the headers still gets nothing.
- **Downloads are checked twice.** A pack is fetched only from the release of the
  running version, against a list signed with the updater key, then against its
  size and SHA-256; a failed download changes nothing.
- **It ships.** Tauri builds signed Linux installers in CI and the app updates
  itself, including through an `appimage-run` launcher on NixOS.

</details>

<details>
<summary><b>Rust and Python.</b> Rust where it pays, Python where its libraries matter.</summary>

- **Rust where it pays.** Calendar, search, goals, study, flashcards, mind maps,
  backlinks, opportunities and settings are answered by rika-server; the
  flashcard scheduler is an exact port, checked against the Python one card by
  card. What leans on Python's own libraries (math checking, job scraping, form
  filling) stays there.
- **Browser automation without a framework.** ApplyAI drives Firefox through its
  own WebDriver BiDi client and stops at every human boundary: sign-in
  challenges, consent, unknown answers and the final submit.

</details>

<br>

## Reference

Svelte 5 and TypeScript in front, Python and Rust behind, SQLite underneath, in a [Tauri](https://tauri.app) window. [MIT licensed](LICENSE); bundled third-party components keep their own licences.

<details>
<summary><b>Where to read more</b></summary>

| Looking for… | Start here |
| --- | --- |
| Setup, configuration and everyday use | [Full guide](docs/GUIDE.md) |
| Exact behaviour and contracts | [Behaviour spec](docs/SPEC.md) |
| Building and publishing an add-on | [Module guide](docs/MODULES.md) |
| The move to Rust: rules, what is built, what stays | [Rust core design](docs/rust-core-design.md) |
| Rika: how she is put together | [Rika design](docs/rika-design.md) |
| Why the interface looks the way it does | [Design decisions](docs/design-decisions.md) |
| Linux installers and release notes | [Desktop releases](https://github.com/ZacharySF/rika/releases/latest) |

</details>

<details>
<summary><b>Develop</b></summary>

```bash
uv run pytest -n auto                           # Python core, web adapter, TUI
cargo test --manifest-path server/Cargo.toml    # rika-server
cargo test --manifest-path desktop/Cargo.toml   # the desktop shell
npm --prefix web run check                      # svelte-check / TypeScript
```

The browser tests in `web/tests/*.browser.test.mjs` drive a real Chromium against
the demo; run them one file at a time. CI runs the Python tests, the frontend
check and the web unit tests on every pull request. The README's screenshots come
from the demo through [`scripts/screens/`](scripts/screens/README.md).

</details>

<details>
<summary><b>Built on</b></summary>

rika! integrates these projects rather than reimplementing them; credit for
their features belongs to their authors.

| Project | Licence | What it does here |
| --- | --- | --- |
| [herdr](https://github.com/herdrdev/herdr) | Apache-2.0 | The terminal multiplexer behind the Terminal module, downloaded as a pack at a pinned version. |
| [LearnHarness](https://github.com/amosblomqvist/learnharness) | AGPL-3.0 | The upstream learning app opened from Study, run as a separate local server in a cross-origin frame. Its licence and corresponding source ship in its pack. |
| [Grinstead and Snell's *Introduction to Probability*](https://math.dartmouth.edu/~doyle/docs/prob/) | GNU FDL | Its exercises, used as a textbook source in Math, ship with their licence and source note in `third_party/grinstead-snell/`. |
| [Tauri](https://tauri.app), [Svelte](https://svelte.dev), [Textual](https://textual.textualize.io), [3d-force-graph](https://github.com/vasturiano/3d-force-graph) | MIT (Tauri: MIT or Apache-2.0) | The desktop shell, the interface, the TUI and the 3D graph views. |

</details>
