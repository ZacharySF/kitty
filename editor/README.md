# Resume editor

Write your resumes with the reviewer's score beside them. The page, the heatmap and the missing skills update as you type.

```sh
python3 packages/resume-editor/edit.py             # your resumes, in ~/Documents/Resumes
python3 packages/resume-editor/edit.py ~/cv        # the ones in another folder
python3 packages/resume-editor/edit.py --sample    # an invented person's, to look around
```

Needs Python 3.12 or newer on Linux or macOS (tried on Linux). It opens in your browser and runs on your own computer: nothing is
uploaded. The first start fetches four Python packages and [Typst](https://typst.app), which draws the pages, into this folder and
checks each file against a pinned checksum.

## What it does

- **Start** from a PDF, a Word file or text you have, or from an empty page.
- **Lines**: one set of projects and jobs, and each resume prints the lines it wants. Click the page to write on it. Every change can
  be undone.
- **Review**: everything the reviewer says, for one of its 590 roles or a job description you paste: Fit and its parts, the skim score,
  what to do first, which of your jobs count, and what the work involves. Resting on a piece of advice shows its place on the page,
  and a press opens it. A posting is read here, by fixed rules, not by a model.
- **Recruiter view**: the heatmap on your page, for any time from 3 to 60 seconds, or one simulated reader in real time.
- **Export** writes the PDFs. They are tagged, so forms and screen readers can follow them.

With a facts file (what is true about you, and where it is written down), the review also says which missing skill you can already prove,
and marks numbers and tools on the page that nothing supports. The sample has one.

## Where things are

| | |
|---|---|
| Your resumes | one YAML file each in the folder you name; a text editor can change them too, and the page follows |
| The score | `site/reviewer/` in this repository, read as it is now (`score.js`), so there is one copy of the rules |
| The heatmap | the simulation of `packages/resume-heatmap`, built into the page |
| `engine/`, `page/` | made by [rika!](https://github.com/ZacharySF/kitty); `SOURCE.txt` names the version |

To update `engine/` and `page/`, run `scripts/export_resume_editor.py` in rika!. `node tests/test_resume_editor.mjs` says when a
name the editor needs from `site/reviewer/` is gone.
