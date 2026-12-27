# The Resumes module

One page to write résumés and one set of facts behind them. It replaces the Resume Workshop (a
source editor for LaTeX, Typst and HTML with its own Rust engine) and the "My resumes" page. The
owner asked for it on 2026-12-23: "make this into a module for rika … i want this to replace or you
can add any good features from the current rika resume workshop into this".

## Terms

- **résumé**: one version, one YAML file (`Software_Engineering.yaml`). Avoid: master, variant, document.
- **shared block**: a project or job in `common.yaml` that several résumés print, each choosing its lines.
- **line**: one bullet, with the facts it rests on (`from:`).
- **facts**: the file a résumé names under `bank:`, what is true about the person and who said so.
- **export**: write the PDFs people receive, and hand them to ApplyAI.

## Decisions

1. **A module of its own** (`resume`, "Resumes"), switched in Settings → Modules, beside ApplyAI. The
   editor works without ApplyAI; jobs, fit and tracks appear when both are on. The page keeps the id
   `workshop`, so links keep working; `#resumes` opens it too.
2. **Files, not rows.** Résumés are YAML files in a folder, so coding agents and any text editor can
   change them and rika! shows it within a second. The folder is `resumes/sources/` in the workspace, or
   one the person names. A change touches only the characters it is about; comments survive.
3. **The page is drawn by Typst**, one template with ten looks, fonts included. The program is a
   pack (`typst`), else `$KITTY_TYPST`, else the one on `PATH`. No LaTeX, no browser, no sandbox: the
   template is ours and the person's text reaches it as data.
4. **Typing never waits for the drawing.** A change is written and answered at once; the page is a
   separate read, drawn outside every lock, and only the newest is drawn.
5. **Claims rest on facts.** A figure or tool that no fact supports is flagged beside its line. "It is
   true" records it, with the person as the source. Rika's wordings go through the same check first.
6. **Export serves ApplyAI.** Each exported PDF is registered under the résumé's title. Bytes that
   an application or job already uses stay as they were, under a dated label; the title always names the newest.
7. **Fit names the best résumé.** A posting's skills are held against every résumé; the count is the
   best one's, and it is the one Tailor opens.
8. **Rika reads résumés only after the opt-in**, never sees contact details, and can only leave a
   wording beside a line for the person to use or dismiss. No separate model calls, prices or previews.
9. **A posting is read for what it asks.** Its pay, perks, law and headings name hundreds of capitalised
   words; one the vocabulary lacks counts only in a line that asks for something. Measured on 250 saved
   postings, that took names that were no skill from about 2,300 to about 100.

10. **One page, two doors.** "get the app running outside of a module for rika too just so i can have it on
    rika or off" (2026-12-23). `kitty-workspace --resumes` (`desktop/src/resumes.rs`) opens `#resume-window`, the
    same page without the rest of the app. It runs the same program with this one module in a workspace of its
    own, because a second process on rika!'s database would run her syncing and reminders twice. The résumés are
    files, so both doors lead to the same ones: it reads which folder and look rika! uses, and changes neither.
    A PDF exported there, or by an agent, is filed in ApplyAI the next time the page opens in rika!.

11. **One score, with its limits** (2026-12-27: the owner and Kaleb Kim put their two resume tools together). Fit and
    Quality are the score of kalebtkim/internships, copied at a pinned commit (`web/src/vendor/internships`,
    `scripts/vendor-resume-score.mjs`) and run in the page on the words of its own drawing, so no PDF is read twice and
    nothing is sent anywhere. Until then the page gave no percentage. The number always stands with its range and with
    what real resumes score. It never picks which resume is sent: measured on eight real ones, it put the wrong one first
    for three kinds of job. rika!'s facts decide what is offered: a skill that no fact supports is only named as missing.

12. **One review, and it is his** (2026-12-27: "this should be a complete merge of both of our things"). Match and Checks were
    two tabs with our own words for his findings, and what he shows first (visibility, relevance, the skim score) stood in
    tooltips. They are one tab, **Review**, in his order and with his names, and it never opens empty. What is ours stays in
    it: the facts decide what is advised, a press leads to the line, a job gets its copy. His portfolio and GitHub reviews
    stay on his site; they judge other things than a résumé.

13. **The editor runs without rika! too** (2026-12-27, for kalebtkim/internships, where he wanted it as a package).
    `editor/` is a small server on Python's own library, `web/src/editor` the same page with the default look, and
    `core/resume/requests.py` answers for both, so neither can drift. `scripts/export_resume_editor.py` writes them into his
    repository. There the score is not a copy: the page reads his `site/reviewer` as it is.

## What came along from the Workshop, and what did not

| Kept | How it works now |
|---|---|
| Import a PDF or Word résumé | becomes sections, jobs and lines to edit, not a text blob |
| Tailor from a job | opens the best-fitting résumé against that posting; one press makes a copy for it |
| The ATS check | Review → the text an application form sees, from the finished PDF |
| Revisions | History: the start of each session and every export, restored as one undoable step |
| Rika's proposals | suggestions beside the line, checked against the facts |
| Posting evidence (the coach) | Review → what the postings of 590 roles ask for |
| Observed outcomes | Files → "sent 4, answered 1" beside each résumé |

Left out: LaTeX, HTML and Typst source editing, batches of up to 50 paid tailorings, company research
snapshots, per-request prices and previews, the vocabulary-swap improver on the web page. Documents
edited in the old Workshop are written to `resumes/old-workshop/` once, so nothing is lost; their tables stay.

## Not in the public repository

The owner's résumés, facts and exported PDFs; and one recruiter's lists, both the owner's file (`recruiter-roles.json`,
read when it lies in the résumé folder or `data/`) and the ones in kalebtkim/internships, of which only the names of the
roles are copied.
