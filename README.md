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

<img src="docs/screenshots/readme/home.jpg" width="100%" alt="The rika! home on black: a sidebar of places with the next task at its top; beside it the question 'What do you want to do?' over one large field, and six equal cards for today, to-dos, a quick note, your courses with what each has left today, flashcards and goals.">

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/readme/notes.jpg" width="100%" alt="Notes: one list of pages, a document, a map, a sheet and quick notes on the left; the open page, 'Hash tables and collisions', on the right."><br><b>Write it down.</b> Pages, drawings, mind maps, sheets, documents and quick notes, in one list, newest first.</td>
    <td width="50%" valign="top"><img src="docs/screenshots/readme/study.jpg" width="100%" alt="Study: a course in Cram as a map of topics joined by lines, the learned ones filled in and the next one marked; beside it the tutor asks a question about a graph."><br><b>Learn it unit by unit.</b> Study is <a href="https://github.com/nunera/cram">Cram</a>: a map of the course, a plan up to the exam, reviews and a tutor, in rika!'s colours.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/readme/calendar.jpg" width="100%" alt="The calendar's week view: Day, Week, Month, Agenda, Year and Plan as tabs in one header row with the range and New event; below it a hairline grid of softly tinted events and a line marking the time now."><br><b>Give it a time.</b> A calendar, tasks and goals, with flashcards beside what you're learning.</td>
    <td width="50%" valign="top"><img src="docs/screenshots/readme/brain.jpg" width="100%" alt="The Brain: a glass brain threaded in red, orange, yellow, green and blue, above a legend that counts notes, applications, jobs, calendar, study, sheets and more."><br><b>See all of it at once.</b> Every record and every edit is a point in the Brain, grouped by where it came from.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/readme/rika.jpg" width="100%" alt="Rika's page: Chat, Agents, Memory and Usage as tabs, and a conversation in which three drafted email replies wait for Send."><br><b>Replies, already drafted.</b> Rika writes them and watches your coding agents. No reply is sent until you say so.</td>
    <td width="50%" valign="top"><img src="docs/screenshots/readme/aero.jpg" width="100%" alt="Another home in the Kitty theme, dark with yellow over a blurred film still: the question at the left, and around it two notes, a link, a page of notes, to-dos, your courses and goals, each its own size."><br><b>Make it yours.</b> Drag anything anywhere, any size, and write on it. A home for class, one for work, in any of eighteen themes.</td>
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
3. Open rika! and press **Get started**. You don't need an account.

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

**Catch the thought.** Write in blocks. Link a page with `[[wiki]]` links, or point at one exact passage with `((block))` references. Follow the backlinks, spread an idea across a canvas, or turn it into a mind map. Sheets, documents, PDFs and floating quick notes sit in the same list, so you don't have to know where an idea belongs before you write it down.

**Give it somewhere to go.** Press play on a class and the timer runs. Keep flashcards beside the material you're learning, put the next step on your calendar or task list, set a goal, and see what moves it. The one thing to do next stays at the top of the sidebar, wherever you are.

**Follow the thread.** The Brain is a map of everything you've written, studied and planned. Turn it, zoom in, or open one part on its own.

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

She has a page of her own for everything else: the conversation, the coding agents
working for you (what each is doing, how full its context is, what it has cost), what
she remembers, and what all of it has used.

</details>

<details>
<summary><b>A home for each part of your day.</b> One for class, one for work, and any you make.</summary>

A **mode** is a home: a board with the cards you want on it. rika! starts you with
**Student** and **Work**. **Ctrl + Shift + M** slides through them, and on to ready-made ones
for exams, a job hunt, a focus day or a day off.

Press **Ctrl + Shift + Space** and the board is yours: drag anything anywhere, pull it to any
size, write on it, or type the name of a page to put it there. It stays exactly where you let
go.

</details>

<details>
<summary><b>Themes.</b> Black by default. Seventeen more when you want them.</summary>

rika! opens in **Black**: white type and hairlines. There are seventeen more, from Nord
and Gruvbox to **Kitty**, a record sleeve from about 1999 with a different film still
behind it every time you open it. Choose the ones you like in **Settings › Look**, then
press **Ctrl + Y** to slide through them live; Enter keeps one, Esc puts yours back.

Set **Motion** to Lively and pages rise into place while the marker of where you are glides
over. Everything stops if your system asks for less motion.

<img src="docs/screenshots/readme/themes.jpg" width="100%" alt="The theme carousel: a row of theme cards across the page, which already wears the one in the middle.">

</details>

<details>
<summary><b>Modules.</b> Every part past the core, one switch each.</summary>

<img src="docs/screenshots/readme/modules.jpg" width="100%" alt="Settings, Modules: a switch for each of ApplyAI, Workspace, Math, LearnHarness, Terminal, Voice and Brain, with a few words on what it does.">

| Module | What it brings |
| --- | --- |
| **Core** · always on | Home, Rika, tabs, search, settings and module selection. |
| **Workspace** | Notes, drawings, sheets, mind maps, documents and floating quick notes; flashcards, calendar, tasks and goals. Study shows [Cram](https://github.com/nunera/cram), an app of its own you install once. |
| **Terminal** · download | Your own [herdr](https://github.com/herdrdev/herdr) session in a tab. Open omp, Claude or Codex in labelled agent tabs with live activity. |
| **ApplyAI** · optional | Career: Jobs. It fills forms but **never submits an application** and never invents facts about the applicant. |
| **Resumes** · download | Write resumes from one set of facts, drawn beside your text in ten looks, in rika! or in a window of its own. Rika suggests wordings only after you allow it, and only what your facts support. |
| **Math**, **LearnHarness**, **Voice** · download | Checked math practice, the LearnHarness app, and talking to Rika. Each fetches what it needs when you turn it on. |
| **Brain** · download | Your workspace as a 3D brain, as its own view. |

The installer carries the window, Rika and the core. Everything heavier is a **pack**: it downloads from the release
when you switch its module on, is checked against a signed list, and is removed when you switch it off and say so.
More themes and livelier motion are packs too: ask for them in **Settings › Look**.

Disabled modules disappear from navigation, routes, workers and MCP tools;
**their data stays intact**. Install add-ons from a GitHub release in
**Settings › Modules**, checked against the release's SHA-256.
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

Three steps, three tabs. **Find** a job and say Apply or Skip. Under **Apply**, rika! fills in
the forms of the ones you picked. Then **Track** what you sent, from applied to offer, with
the emails that answer.

<img src="docs/screenshots/readme/jobs.jpg" width="100%" alt="Jobs with the tabs Find, Apply and Track: a short list of new jobs, and the open one with two buttons, Apply and Skip.">

It fills in what it knows, never makes up anything about you, and stops before Submit every time.

</details>

<br>

## Keys worth knowing

| Keys | What they do |
| --- | --- |
| <kbd>Ctrl</kbd> <kbd>K</kbd> | Search pages, notes, jobs and commands |
| <kbd>Ctrl</kbd> <kbd>R</kbd> | Rika over the page; again or Esc closes her |
| <kbd>Ctrl</kbd> <kbd>←</kbd> <kbd>→</kbd> · <kbd>←</kbd> <kbd>→</kbd> | Next place in the sidebar · next tab of the page |
| <kbd>[</kbd> | Fold the sidebar |
| <kbd>Ctrl</kbd> <kbd>N</kbd> · <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>N</kbd> | New note · quick note |
| <kbd>Ctrl</kbd> <kbd>Tab</kbd> · <kbd>Ctrl</kbd> <kbd>T</kbd> · <kbd>Ctrl</kbd> <kbd>W</kbd> · <kbd>Ctrl</kbd> <kbd>O</kbd> | Next tab · new tab · close tab · every open tab |
| <kbd>Ctrl</kbd> <kbd>F</kbd> | Fill the screen with the page |
| <kbd>Ctrl</kbd> <kbd>Y</kbd> | Slide through your themes live |
| <kbd>?</kbd> | Every shortcut |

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
| [Cram](https://github.com/nunera/cram) | Its authors' | The study app that is Study: a program of its own on your computer, shown in the window. Nothing of it ships with rika!. |
| [LearnHarness](https://github.com/amosblomqvist/learnharness) | AGPL-3.0 | The upstream learning app, run as a separate local server in a cross-origin frame. Its licence and corresponding source ship in its pack. |
| [Grinstead and Snell's *Introduction to Probability*](https://math.dartmouth.edu/~doyle/docs/prob/) | GNU FDL | Its exercises, used as a textbook source in Math, ship with their licence and source note in `third_party/grinstead-snell/`. |
| [Tauri](https://tauri.app), [Svelte](https://svelte.dev), [Textual](https://textual.textualize.io), [three.js](https://threejs.org) | MIT (Tauri: MIT or Apache-2.0) | The desktop shell, the interface, the TUI and the Brain. |
| [Lucide](https://lucide.dev), [Geist Pixel](https://vercel.com/font) | ISC, SIL OFL 1.1 | The icons, and the big numbers on Home. Their licences: [Lucide](web/public/licences/lucide-ISC.txt), [Geist](web/public/licences/geist-OFL.txt). |
| [internships](https://github.com/kalebtkim/internships) by Kaleb Kim | MIT | The score and the recruiter view in Resumes, and the reader of postings ([`extract.py`](src/kitty/vendor/internships/SOURCE.txt)) behind the filters in Jobs. Its [licence](web/src/vendor/internships/LICENSE) and what was changed are in [`web/src/vendor/internships`](web/src/vendor/internships/SOURCE.txt). |
| [Typst](https://github.com/typst/typst) | Apache-2.0 | The program that draws the Resumes module's pages, downloaded as a pack at a pinned version. Its licence and notice ship in the pack. |
| Source Sans 3, Source Serif 4, TeX Gyre Termes, Carlito, Caladea | SIL OFL 1.1, GUST, Apache-2.0 | The letters resume pages are set in. Their licences are in `src/kitty/core/resume/assets/fonts/licenses/`. |

</details>
