<h1 align="center">Paper Revise</h1>

<p align="center"><strong>Revise academic English in Codex. Review each change and save it back to Word.</strong></p>

<p align="center"><a href="README.md">简体中文</a> · <strong>English</strong></p>

<p align="center">
  <a href="https://github.com/zhengqiuyang/paper-revise/releases/latest">Download</a> ·
  <a href="#installation">Install</a> ·
  <a href="#using-codex">Tutorial</a> ·
  <a href="#visual-review">Visual review</a> ·
  <a href="#local-tools">CLI</a> ·
  <a href="LICENSE">MIT</a>
</p>

Start with a formatted manuscript and get **a revised DOCX and an editable comparison page**. Read the original beside the revision, restore a sentence, or make your own edits and save them to Word. If you already have two drafts, the local tools work independently of Codex.

![Word-level comparison of the original abstract in orange and the revised abstract in green](docs/review-en.png)

*In this fictional study, the abstract goes from 35 words to 23. The revision keeps the 24 plots, noon measurements and six-week observation period.*

## Choose a starting point

| What you have | Where to start | What you get |
| --- | --- | --- |
| One manuscript, optionally with reports or reviewer comments | [Install the skill](#installation) and specify the scope in Codex | A revision, plus a review page by default for a full Word manuscript |
| Two versions of a DOCX | [Run the local tools](#local-tools) without Codex | A standalone HTML editor with Word export |
| No manuscript yet | [Try the demo](#try-the-demo) | Seven changes to explore, including a protected equation |

### Try the demo

Extract the [latest release](https://github.com/zhengqiuyang/paper-revise/releases/latest). Open a terminal in the folder containing `skills` and `tests`. Use Python 3.10 or later. Your Python command may be `python3` on macOS or Linux, or `py` on Windows.

```sh
python tests/make_demo.py
```

Open `private/demo/review.html` in desktop Edge or Chrome. Select **English** or **中文** in the top right. Click **Show differences** to compare the abstracts. Go to change 4, edit the words around the equation, then click **Download Word**. Check that ΔT appears in the exported document. To repeat the demo, choose a new directory such as `python tests/make_demo.py private/demo-2`.

## What the skill does

- **Preserves the author's voice.** For dense passages, the skill can restate the research conditions in Chinese before rewriting in plain English. It aims to preserve length, opens abstracts with a statement and leaves clear sentences alone.
- **Matches feedback to the right draft.** It locates passages by context across successive reports, distinguishes similarity matches from AI writing indicators and gives priority to later author edits.
- **Flags changes worth checking.** The comparison script highlights changes in numbers, common units, bracketed citations, equations and tables. Check the comparison group, direction of change and limits of each claim.
- **Keeps edits in the Word document.** The browser uses the revised DOCX as its base. It supports word-level highlighting, search across changes, review filters, undo and one-way saving to a local file.

## Installation

**Manual install.** Extract the [release ZIP](https://github.com/zhengqiuyang/paper-revise/releases/latest). Copy the entire `skills/paper-revise` folder into `~/.codex/skills/` or, if set, `$CODEX_HOME/skills/`. Include the `agents`, `assets` and `scripts` subfolders.

**Command line.** To use the current GitHub version, clone the repository and choose your platform below. If you already extracted the ZIP, run the platform commands from its project root.

```sh
git clone https://github.com/zhengqiuyang/paper-revise.git
cd paper-revise
```

<details>
<summary><strong>Windows · PowerShell</strong></summary>

```powershell
$skills = if ($env:CODEX_HOME) { Join-Path $env:CODEX_HOME 'skills' } else { Join-Path $HOME '.codex/skills' }
$target = Join-Path $skills 'paper-revise'
if (Test-Path -LiteralPath $target) { throw 'paper-revise already exists' }
New-Item -ItemType Directory -Force -Path $skills | Out-Null
Copy-Item -LiteralPath './skills/paper-revise' -Destination $target -Recurse
```

</details>

<details>
<summary><strong>macOS / Linux · Bash</strong></summary>

```bash
skills="${CODEX_HOME:-$HOME/.codex}/skills"
mkdir -p "$skills" && (
  if [ -e "$skills/paper-revise" ]; then
    echo "paper-revise already exists"
  else
    cp -R ./skills/paper-revise "$skills/"
  fi
)
```

</details>

Both commands leave an existing installation untouched. To upgrade, back it up outside your skills directory before copying the new version. Verify that `skills/paper-revise/SKILL.md` exists under your Codex home directory. Start a **new Codex conversation** and invoke `$paper-revise`.

## Using Codex

### 1. Choose your draft and scope

Attach the DOCX and any relevant feedback. Adapt one of these prompts to your files.

**Revise a full manuscript**

> $paper-revise Revise the attached Word manuscript in plain English. Preserve its length, layout, data, equations, citations and figures. Return the revised DOCX and an editable comparison page with brief reasons for each change in English.

**Apply feedback from different rounds**

> $paper-revise Use final.docx as the base. Compare both reports and revise only the Introduction and Discussion. Keep my later edits. List any comments you cannot match to the current draft.

**Compare two existing drafts**

> $paper-revise Compare original.docx with revised.docx. Create an interactive review page and a static checklist. Leave both files unchanged.

### 2. Open the results

| Example file | What to do with it |
| --- | --- |
| `revised.docx` | Check the layout, figures, page breaks and equations in Word |
| `review.html` | Review, edit and save passages in a local browser |
| `changes.md` | Optionally check numbers and references in a read-only list |

## Visual review

**Switch languages.** The page initially uses Chinese if your browser's preferred language is Chinese, and English otherwise. Choose **中文 / English** in the header or sync dialog. The browser remembers your preference when local storage is available. Switching preserves the manuscript and your review progress without writing to Word.

Older HTML pages are self-contained. Save pending edits first, then generate a new bilingual page from the original and the saved revision.

### 3. Review and edit a passage

The sidebar groups changes by section. Search the changed passages or filter for pending and edited items. Choose **Show differences** to see removed text in orange and added text in green. Select **Back to editing** or click the highlighted right panel to edit it.

![Editing a formula-bearing paragraph on the right. The first three entries in the sidebar are marked as reviewed.](docs/edit-en.png)

| Button | What happens |
| --- | --- |
| Use original | Copies the left passage into the right panel. Disabled when the two versions have incompatible formatting boundaries |
| Reset revision | Restores the right panel to the revision captured when this page was created |
| Undo | Reverses the last edit to this passage in the current session |
| Reviewed, next → | Records progress and moves on. Saving includes pending passages in their current state |

Edit the words around markers such as `⟦ΔT⟧`. Keep each marker intact and in order so the editor can preserve the corresponding equation, field or formatting boundary in Word.

### 4. Save changes to Word

Click **Enable Word sync**. For your first review, choose **Create a synced copy** and give it a new name. To edit the existing revision, choose **Link an existing revision** and select the exact DOCX used to generate this page. The editor checks the file version.

<img src="docs/sync-en.png" alt="File picker options for linking an existing revision or saving a new synced copy" width="540">

Grant write access, then pause typing for about a second. Wait for **Saved to Word**. Sync runs **from the review page to the local DOCX**. Avoid simultaneous edits to that file in Word or WPS. Reconnect the file after reopening the page.

- **Direct saving unavailable?** Select **Download Word** to export a complete copy.
- **External changes detected?** The editor pauses writes. Download a separate copy and reconcile the two versions.
- **Clearing local data?** Save a DOCX first. **Clear local draft and progress** clears this page's browser draft and progress. Previously saved files remain available.

## Local tools

Run from the repository root with the **original first and the revision second**. The scripts use only the Python 3.10+ standard library. Choose unused output filenames.

```sh
python skills/paper-revise/scripts/review_docx.py original.docx revised.docx --output review.html
python skills/paper-revise/scripts/compare_docx.py original.docx revised.docx --report changes.md
```

<details>
<summary><strong>Add a title and an explanation to each change</strong></summary>

Create a UTF-8 `notes.json` file. Use the one-based change numbers in the static checklist as keys. Each `title` and `reason` can be a fixed string or a `zh`/`en` object. A single translation stays visible in both languages.

```json
{
  "1": {
    "title": {"zh": "研究对象与样本范围", "en": "Study setting and sample"},
    "reason": {
      "zh": "在首句说明比较对象，保留地点和样本量。",
      "en": "Name the comparison first. Keep the setting and sample size."
    }
  }
}
```

```sh
python skills/paper-revise/scripts/review_docx.py original.docx revised.docx --output annotated.html --notes notes.json
```

</details>

<details>
<summary><strong>Supported files, audit limits and tests</strong></summary>

- Use trusted, unsigned, macro-free DOCX files with UTF-8 document XML. The archive and its extracted contents are each limited to 96 MiB. The main document XML is limited to 32 MiB.
- The editor aligns nonempty top-level body paragraphs. Check reordered passages manually. Merged paragraphs, deletions and complex revisions may be read-only. Tables, images, headers, footnotes and text boxes are outside the editable area. Use the static comparison and Word for table-only or formatting-only changes.
- Omit `--report` to print the summary and review flags only. Word counts are estimates. The script checks selected numeric and citation patterns. Assess the scientific meaning yourself. Resaving a file may trigger formatting flags. Check the final layout in Word.
- Exit code 0 means the command completed. Exit code 2 indicates a file, argument or parsing error. Run the tests with `python -m unittest discover -s tests -v`.

</details>

## Privacy and academic integrity

> [!IMPORTANT]
> The HTML embeds the entire revised DOCX, including its metadata and comments, and excerpts from the original. Keep manuscripts, reports, notes and review pages private. Use fictional data in public issues.

The comparison scripts and browser editor run offline. How Codex processes your files depends on your client and model. Follow your institution's and journal's rules for attribution, citations and AI disclosure.

Paper Revise is independent of Turnitin and has no access to its database or detection service. It cannot predict or guarantee a score. [Turnitin's report guide](https://guides.turnitin.com/hc/en-us/articles/22774058814093-Using-the-AI-Writing-Report) explains how AI writing indicators differ from similarity scores.

[MIT license](LICENSE) · [Report an issue](https://github.com/zhengqiuyang/paper-revise/issues) · [简体中文](README.md)
