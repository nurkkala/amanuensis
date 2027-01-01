# Repository review, January 1, 2027

This review covers the repository at 61d27da (Put the prompt first and show editorial notes for the chosen passage): the code, the documentation, the tests and the running app. It changes no application code. It follows the [December 29 review](code-review.md), whose fixes were rechecked here.

**Recommendation: pause new tools for one cycle.** Amanuensis has 51 tools and a sound foundation. Its two central promises, never losing text and never sending anything unapproved, both have holes that can be fixed in small, separate changes. After that, the best return comes from a working first run and from making the existing teaching checks more accurate.

## Contents

1. [What Amanuensis is](#what-amanuensis-is)
2. [Results of the checks](#results-of-the-checks)
3. [Fix first](#fix-first)
4. [Other code findings](#other-code-findings)
5. [Teaching and analysis tools](#teaching-and-analysis-tools)
6. [Interface](#interface)
7. [Documentation](#documentation)
8. [Code structure](#code-structure)
9. [Features](#features)
10. [Bolder ideas](#bolder-ideas)
11. [Suggested order of work](#suggested-order-of-work)
12. [How this review was done](#how-this-review-was-done)

Each finding carries a label.

| Label | Meaning |
|---|---|
| **Confirmed** | Observed in the running app, in a full process, or on GitHub during this review |
| **Reproduced** | Triggered by a script calling the real code, with fake models and no network |
| **Read** | Found by reading the code, and not run |

## What Amanuensis is

Amanuensis is a local, single-user writing desk for technical, scientific and course material. Documents are Pandoc Markdown files on disk. An Express server handles files, exports, scholarly lookups and models. A React and Tiptap client provides the editor.

Three ideas set it apart from a chat window beside a text box:

- **The author's file is preserved.** The editor records the exact source of every block and writes back only the blocks that changed.
- **Much of the analysis needs no model.** Readiness, alignment, concept load, contradictions, impact and consistency checks are ordinary code, and they are fast: a synthetic 100,000-word course takes 30 ms to model.
- **Outside access is controlled.** Each tab starts in Local only, and a cloud prompt is shown in full before it is sent.

The sizes below count tracked files.

| Part | Lines | Role |
|---|---:|---|
| `src/` | 58,776 | Editor, panel, dialogs, analysis, tours |
| `server/` | 12,700 | Storage, backends, privacy, research, export |
| `shared/` | 5,216 | Schemas, curriculum levels, quantities, charts, citations |
| `e2e/` | 3,941 | Browser tests |

### What already works well

- Saving is atomic and checks the base revision, so it does not overwrite a conflicting copy. Recovery bars offer compare, keep and restore.
- Network guards check addresses at connection time and after each redirect, which covers DNS rebinding.
- Pandoc runs sandboxed. Citation verdicts are discarded unless their quotation appears in the source.
- A three-way merge probe preserved the local side in 20,000 of 20,000 random cases.
- `src/lib/capabilities.ts` describes every tool once and feeds the directory, request routing and tours. A test requires each tool to have a guide section and a tour.
- The guide states the limits of its heuristics plainly, and no relative link, anchor or image in the docs is broken.

## Results of the checks

| Check | Result |
|---|---|
| Type check, ESLint, `npm audit` | Pass, with no known vulnerabilities |
| Unit tests | 911 pass in 72 files, in about 9 s |
| Browser tests, normal mode | 149 of 150 pass. The remaining test runs only offline. |
| Browser tests, offline mode | 147 of 150 pass. The three failures are all in `e2e/editorial.pw.ts`, and the same three on a rerun |
| GitHub Actions | **All 43 runs have failed** |
| Initial JavaScript | 838,406 bytes compressed, against a budget of 870,000 |
| Prettier | 457 files differ from its format. It is installed but not enforced. |

Typing stays responsive as documents grow. These are key-event durations measured in Chrome on this Mac, on a production build in Demo mode. Chrome reports them in 8 ms steps and omits events under 16 ms.

| Words | Blocks | Open | Median key event | Longest task |
|---:|---:|---:|---:|---:|
| 7,100 | 258 | 0.25 s | under 16 ms | none |
| 28,200 | 1,032 | 0.32 s | 24 ms | 52 ms |
| 70,400 | 2,580 | 0.51 s | 48 ms | 111 ms |

Performance work can wait, except for authors who keep a whole book in one file.

## Fix first

These eight findings cost an author text, privacy or the use of the app.

### F1-missing-cli-crash: the server dies when Claude Code or Codex is not installed

**Confirmed.** `server/backends/cli.ts:51-71`

With default settings and no `claude` on the path, one request to `/api/backends/status` ends the Node process. The page makes that request as soon as it loads, so a new user without Claude Code loses the server on first open. The process promise rejects while the code is still reading output, and nothing handles the rejection.

**Fix.** Handle the rejection where the promise is created, and await it together with the output. Add a test with a missing command. A related crash was **Reproduced**: a CLI that exits before reading a 200 KB prompt raises an uncaught `EPIPE`, because `child.stdin` has no error listener (`cli.ts:62`).

### F2-table-pipes: editing a table cell can delete a formula

**Confirmed on disk.** `src/editor/markdown/manager.ts:349`

Start with the row `| norm | $|x|$ |`, which Pandoc reads as two cells. Typing one letter in the "norm" cell saved `| normZ | $ |`. The formula was gone, and the author had not touched it. The parser splits at every pipe and drops the surplus. Code such as `` `a|b` `` is lost the same way when its own row is edited.

**Fix.** Protect math and code before splitting cells. Until then, open any table with surplus cells as raw source.

### F3-div-closing: editing the last list item in a fenced block breaks the block

**Confirmed on disk.** `src/editor/markdown/lexer.ts:251`

Given `::: note`, a two-item list and a closing `:::`, typing at the end of the second item saved the closing line as `  :::Z`, inside the list. Pandoc then treats the block as unclosed and pulls later text into it. Block quotes before a closing `:::` fail too. Course material uses these blocks heavily.

**Fix.** End lists and quotes at an unindented `:::` line.

### F4-suggestion-anchors: accepting a suggestion can damage an equation, citation or link

**Reproduced.** `src/editor/textmap.ts:74`, `src/lib/amanuensis.ts:267`

- A suggestion that quotes the inside of an equation replaces the whole equation with plain text.
- A suggestion that quotes a citation key replaces the citation with plain text.
- A suggestion that spans a link removes the link without warning.
- A quote that occurs twice is applied to its first occurrence, which may be the wrong one.

**Fix.** Use one anchoring function that answers found, ambiguous, or splits a formula or citation. Show the lost-content warning that rewrites already have.

### F5-switching-documents: text typed while switching documents can be lost or misfiled

**Reproduced** in jsdom. `src/lib/saving.ts:305`, `src/components/EditorPane.tsx:81`

Text typed after the final save, while notes are still being written, disappears with no draft. A fast A → B → A switch can leave document B on screen while the app believes A is open. The window is normally milliseconds and grows on a slow disk.

**Fix.** Make the editor read-only from the start of a switch, and follow the requested document. See [the document session](#code-structure) for the underlying cure.

### F6-encoding: the first save damages a file that is not UTF-8

**Reproduced.** `server/docs.ts:103`

A Latin-1 file containing "Résumé" was saved with replacement characters. The History copy was damaged as well, so nothing was left to restore.

**Fix.** Decode strictly, and offer to convert the file or refuse to open it.

### F7-student-answers: student editions can contain the answers

**Confirmed** by running the edition filter. `src/lib/production.ts:142-156`

The Student edition removes `**Answer:** b` but keeps an `**Answers**` list. Amanuensis asks its own models for that list: the quiz prompt says to end with an "Answers" list (`shared/curriculum.ts:261`). The filter also cuts a code block that contains a line such as `answer: 42`, and removes its closing fence.

**Fix.** Recognize the plural and list forms, skip code, and put drafted answers in a marked solution block. Warn before exporting a student copy that still has text resembling answers.

### F8-export-images: export contacts remote image hosts in Local only

**Reproduced** up to the DNS lookup. `server/export/images.ts:98`

Exporting a document with a remote image fetches it with no approval request, even in Local only. The export dialog has a checkbox, already ticked.

**Fix.** Send the fetch through the same approval as other public requests, or leave the box unticked in Local only.

## Other code findings

| ID | Finding | Evidence | Fix |
|---|---|---|---|
| S1-lookup-hang | A blocked or declined scholarly lookup holds its queue slot. Later lookups to that service hang until restart. `server/scholar/http.ts:74` | Reproduced | Get approval before joining the queue. |
| S2-parallel-approval | A tab allows one pending approval and rejects the rest. "Find papers" got one service of four even when everything was approved. `server/privacy.ts:62` | Reproduced | Queue approvals, or approve a batch. |
| S3-truncated-answers | A model stream that stops early is reported as complete. The December 29 fix covers only the hop from server to browser. `server/backends/http.ts:182,313` | Reproduced | Require the provider's own end marker. |
| S4-lost-tail | An answer ending in "p <0.05" came back as "p ". `http.ts:395` | Reproduced | Flush the held text at the end. |
| S5-search-key | Switching Brave to Tavily keeps the Brave key and would send it to Tavily. `server/settings.ts:102` | Reproduced | Keep a key only for the same provider. |
| S6-orphans | A CLI that ignores the stop signal outlives cancellation, and CLIs outlive the server. `cli.ts:48` | Reproduced | Use process groups, then a forced stop. |
| S7-blocked-search | A search blocked by Local only is described to the model as finding nothing, so the verdict reads "unverifiable". `server/tasks.ts:86` | Reproduced | Report the refusal. |
| S8-unsourced-support | A cloud fact-check can return "supported" with no sources. `tasks.ts:158` | Read | Downgrade it, as the local path does. |
| S9-chat-prompt | The chat contract drops the `desk` field, so the writing desk's own chat prompt is never used. `shared/contracts.ts:78` | Reproduced | Add the field. Test that unknown keys fail. |
| S10-codex-reads | Codex's read-only sandbox still allows reading local files. Hostile web or library text could ask for them during a search run. `cli.ts:235` | Read | Disable its shell if Codex allows that, and document the limit. |
| S11-error-page | Malformed JSON returns an HTML stack trace with local paths. | Reproduced | Add a JSON error handler. |
| E1-line-endings | The first edit to a file with mixed line endings adds blank lines. `manager.ts:546` | Reproduced | Map offsets back to the original text. |
| E2-draft-restore | "Restore them" discards newly typed text, except in Undo. `saving.ts:409` | Reproduced | Save a version first. |
| E3-continue-stale | A finished Continue draft cannot be inserted after any edit elsewhere. `src/lib/amanuensis.ts:445,593` | Reproduced | Compare only the surrounding block. |

## Teaching and analysis tools

These checks are the most original part of Amanuensis. They are fast, and most are worded modestly. Several give advice that an author will learn to ignore. Every item here was **Reproduced** unless marked.

| ID | What happens | Fix |
|---|---|---|
| A1-sentence-check | On the sample course, six of the seven "long sentences" are tables. The advice is to read one aloud. `src/lib/investigations.ts:24` | Reuse the sentence model in `src/lib/checks/`. |
| A2-readiness | All eight sample labs get "no earlier practice match", although each follows an exercise. `investigations.ts:152` | Lead with declared requirements. Count assessment links for assessments. |
| A3-false-terms | "This means the row is unique" defines the term "this". `Duration:` lines become a concept to compare. `src/lib/course.ts:31` | Reject pronouns and common labels. |
| A4-exact-terms | `Requires: primary keys` is undefined when "primary key" is defined. `course.ts:13` | Use one shared term matcher. |
| A5-contradictions | "There are 4 tables" conflicts with "There are 5 tables". "Takes 20 minutes" against "takes 30 minutes" is missed. `src/lib/continuity.ts:94` | Ignore empty subjects. Compare more verbs. |
| A6-assessment-verbs | "explain how the design prevents…" is rated as a Create task. `src/lib/curriculumReview.ts:141` | Read the leading verb. |
| A7-chart-values | A column of `0,125` plots as 125. `200 ± 10%` plots with an error of 10. `shared/chart/table.ts:157` | Treat a leading `0,` as a decimal. Handle or refuse relative errors. |
| A8-rounded-counts | `students: 1234` prints 1230. `shared/quantities.ts:128` | Print unitless integers exactly. |
| A9-custom-levels | With Program, Module and Session levels, "Rewrite this session" finds no scope, and the menu still says "This lesson" (menu: Read). `src/lib/workspace.ts:39`, `src/lib/deskIntent.ts:62` | Build labels and matching from `levels()`. |
| A10-bibliography | "and others" is lost on import. "Bureau of Labor Statistics" becomes a person named Statistics. `shared/csl.ts:147` | Keep literal and group names. |

**Turn the sample course into a benchmark.** Record which findings a teacher would want on Relational Database Design, and fail a test when the output drifts. That would have caught A1 through A3, and it gives you a number to improve.

## Interface

The desk looks calm and finished in light and dark themes, and it did not overflow at any width tried, from 390 to 1,440 pixels. The Local only badge stays in view.

### First run

The first run needs the most attention.

- The README promises suggestions when you pause. The default Watcher is Claude Code, which automatic watching does not allow. Suggestions therefore never appear until the author picks a local model or Demo. **Read**
- The welcome screen offers a tour and nothing else. "New document" sits in the sidebar, and the sample course is a small link at the bottom.
- "Editorial notes 0 total" and "Watching off" use the best space in the panel before there is anything to show.

**Suggestion.** Replace the welcome screen with three choices: start writing, open the sample course, take the tour. Add a one-time setup step that detects Ollama, Claude Code and Codex, explains what each can do, and offers Demo.

### Keyboard and accessibility

| ID | Finding | Evidence |
|---|---|---|
| U1-dialog-focus | Tab leaves the Settings dialog after 25 presses. ⌘K inside it moves the cursor to the Ask box behind it. | Confirmed |
| U2-settings-escape | Esc closes Settings and discards changes without asking. | Confirmed |
| U3-control-key | Control+K, the macOS "delete to end of line" key, jumps to the Ask box. Control is treated as ⌘ (`src/App.tsx:101`). | Confirmed |
| U4-link-shortcut | The link button advertises ⌘⇧K, which has no binding. | Confirmed |
| U5-editor-name | The editor has no accessible name. axe also reports a column divider with no value and two unlabeled controls in Settings. | Confirmed |
| U6-contrast | Small muted text on the panel has a contrast of 4.28. The standard asks for 4.5. Text on the accent tint is 3.91. | Confirmed for the panel, calculated for the tint |
| U7-mouse-only | Reordering sections needs dragging. Changing a section's kind needs a right-click. | Read |
| U8-silent-status | Toasts, save state and new chat answers are not announced to a screen reader. | Read |
| U9-wrapped-space | Some wrapped lines begin with a stray space. It affected 20 lines in the sample course. Setting `white-space: pre-wrap` on the editor removed all of them. | Confirmed |

The native `<dialog>` element, already used by the tours and the manual, would cure U1. Adding axe to the desk's browser tests would keep U5 and U6 fixed.

### Too many doors to one room

Several questions have several tools.

| Question | Current entries | Suggestion |
|---|---|---|
| Are the outcomes covered? | Learning alignment, Learning outcome alignment, Learning outcomes, Assessment coverage, Check alignment | One **Outcomes** view with modes |
| What does this change affect? | Passage impact, Change impact, Changes since a checkpoint, Impact in the atlas | One **Impact** view |
| What do you think of this? | Review now, paragraph, document and manuscript reviews, Compare reviewers, Editorial roundtable | One **Review** entry that asks for scope and readers, with results in one place |

Names drift as well. "Curriculum debugger" opens a dialog titled "Debug", and "Editorial roundtable" opens "Debate". Messages still say "Reopen Trace", a name the interface no longer shows. Taking dialog titles from `capabilities.ts` fixes most of this.

### Smaller points

- The selection toolbar has 19 actions in four rows and covers the text above the selection. Keep formatting, Ask, Revise and Evidence, and put the rest behind Revise.
- Live flow and Behind the scenes both explain what the models are doing. One panel with a simple view and a detailed view would do.
- Your preference for a button on each item is not followed in the Workshop's branch merge ("Merge selected changes", `src/components/Workshop.tsx:288`) or in Consequences (`:99`).
- Digits under 10 still appear in messages in about ten places, including `Companion.tsx:382` and `Atlas.tsx:289`.

## Documentation

The documentation is careful in detail and hard to enter. The guide runs to 1,471 lines and combines a tutorial, task help and a reference.

| ID | Finding | Evidence |
|---|---|---|
| D1-ci-failing | Every GitHub run fails at the unit tests, so the browser tests, offline tests and benchmark have never run there. Ubuntu's Pandoc 3.1.3 lacks a function the exporter calls, and a timing test misses its limit. Once those pass, the 15-minute job limit is the next obstacle: the browser tests took 8.7 minutes in normal mode here, run on one worker as CI runs them, and CI then repeats them offline. [Implementation notes](implementation.md) present CI as in place. | Confirmed |
| D2-pandoc-version | The README and the app accept Pandoc 3 or newer. The real minimum is later than 3.1.3. | Confirmed |
| D3-welcome-document | The bundled welcome document offers "the Claude API", which the app does not support, and says "the Amanuensis". It is the first thing a fresh clone shows. | Read |
| D4-missing-controls | The README sends readers to an Evidence map button and a status bar usage meter (lines 28 and 70). Neither exists. | Read |
| D5-old-screenshots | `first-course.png` and `cloud-approval.png` show the retired interface. | Read |
| D6-missing-example | The guide's outcome example uses *Parallel Computing*, which is not in the repository. | Confirmed |
| D7-requirements | Node 26 and most environment variables are documented only in the Theory of Operation, or nowhere. | Read |
| D8-status-copies | Four documents track status and disagree. Test counts of 766, 809 and 822 appear. The real count is 911. | Confirmed |
| D9-license | GitHub shows the repository as **public**, with no license. | Confirmed |

### A simpler set of documents

| File | Content |
|---|---|
| `README.md` | What it is, requirements, install, first result, links |
| `docs/getting-started.md` | Demo, then a local model, then Claude with approval |
| `docs/user-guide.md` | Tasks only |
| `docs/reference.md` | Shortcuts, settings, environment variables, limits, file locations |
| `docs/privacy-and-backup.md` | What leaves the machine, and one complete backup list |
| `docs/thop/` | Architecture |
| `CLAUDE.md`, `CONTRIBUTING.md` | Setup, testing in an isolated instance, and the rule that the guide changes with each feature |
| `docs/roadmap.md` | Open items only |
| `docs/history/` | The dated reviews and implementation notes |

The in-app manual imports the guide as one file, and a test checks its headings, so both need updating if it is split.

Two inexpensive guards would prevent most drift: a test that every bold control name in the guide exists in the source, and one command that retakes the screenshots.

## Code structure

1. **Finish the document session.** The December review proposed one object that owns an open document. Today `src/lib/session.ts` is a 30-line cancellation wrapper, and `saving.ts` keeps about ten module-level variables. F5 comes from that gap. Give the session the editor, sync, notes, watcher and cancellation signal, with one `dispose()`.
2. **Use one subprocess runner.** `server/export/tools.ts` already handles missing commands, closed pipes and process groups. `server/backends/cli.ts` does not. Sharing the first fixes F1 and S6.
3. **Use one door to the internet.** Each caller must now remember to ask for approval. A single outbound fetch that always asks would fix F8 and prevent the next one.
4. **Share the text analysis.** Term matching has five implementations, section splitting has four, and definition parsing has three. They disagree, which causes A3 and A4.
5. **Divide the largest files.** `Companion.tsx` (1,344 lines) holds about 13 views. `amanuensis.ts` (742 lines) combines the watcher, suggestions, proposals and research.
6. **Format the code once.** Some server files pack several statements on a line, which makes changes hard to review. Run Prettier in a commit of its own, then check it in CI.
7. **Merge the style layers.** `desk.css` overrides the accent color set in `styles.css`. `.btn` is styled in 12 files. About 22 classes look unused.

### Tests to add

- An edit fuzzer that types into every block and compares Pandoc's reading before and after. A version with about 50 cases found F2 and F3 immediately.
- Failure paths for the CLIs: missing, early exit, and ignoring a stop signal.
- Two approvals at once, and a lookup after a declined one.
- The three offline failures. Offline mode turns watching off, and the tests expect it on. Skip them there, or test the offline behavior.

## Features

The list favors finishing what exists. Effort is relative.

### Complete what is there

| Feature | Why | Effort |
|---|---|---|
| First-run setup that finds available models | The headline feature is silent by default | Small |
| "What can leave this machine" page, listing requests made this session | Turns the privacy design into something an author can check | Small |
| Back up and restore everything as one file | State is spread over several folders, and the advice over four sections | Small |
| Keyboard shortcut list in the app | The README table is incomplete | Small |
| Quiet a check for this document, with a reason | Helps authors trust the remaining findings | Small |

### New work that fits the product

| Feature | Why | Effort |
|---|---|---|
| Model quality bench: fixed passages with expected findings, run on each local model | The roadmap repeatedly says model quality is unmeasured. It would also tell an author which local model is good enough to watch. | Medium |
| Books and papers in several files, exported as one with shared numbering | Listed as undecided in your notes. Typing cost grows with file size, which argues for it. | Large |
| Reviewer round trip: export to Word, then import comments and tracked changes | Colleagues review in Word. The change-by-change interface already exists. | Large |
| Results from real learners: import quiz scores and set them beside the outcomes | The roadmap says learner performance needs evidence from actual learners | Medium |

### Leave for later

More graph views, more reviewer roles, a VS Code extension and live collaboration. Each adds surface to an app whose main difficulty is already finding things.

## Bolder ideas

The features above finish the product. The ideas here could make it famous. Each one is a proposal: none has been built or tested. They share one rule that a skeptic can respect: **Amanuensis shows proof, and the author keeps the pen.**

A general chat assistant can already rewrite a paragraph. It cannot run your lab, notice that your code changed last night, or prove that your definition teaches the word it defines. Amanuensis holds the manuscript, its structure, its history and a local machine, so it can.

### Three demonstrations for a skeptic

Build these first. Each one makes its point in under a minute, and the result can be checked by eye.

#### B1-dry-run: the document that runs itself

Press **Dry run** on a lab or a setup guide. Amanuensis opens an empty sandbox and follows the instructions in order, as a careful and literal reader would. The margin fills in beside each step:

> ✓ Step 3 ran in 0.2 s. The output matches the page.
>
> ✗ Step 4 failed: `no such table: placement`. The table is created in step 6.

Every failure points at a sentence, and repaired output can replace stale output with one click.

**Why it is believable.** You have already built it once by hand. `examples/relational-design/verify.py` runs all 19 SQL blocks in the sample course, including those that are supposed to fail. This idea gives every author that script without writing it.

**First version.** SQLite in the browser worker, where the JavaScript lab already runs, with blocks marked as "must work" or "must fail". Shell and Python come later, inside a container with no network, and only after the author approves.

#### B2-tripwires: sentences that know when they stop being true

Select "requests time out after 30 seconds" and bind it to the line in the code that sets the limit. When the code changes, the sentence turns amber:

> `config.ts` now says 45. This sentence says 30. **Update** · **Keep** · **Show the change**

A sentence can be bound to a value in a file, a command's help text, a button's label, a table cell or the result of a dry run. Documentation rots in silence, and this gives it an alarm.

**Why it is believable.** The comparison is ordinary code, with no model involved. Amanuensis's own README would have been the first customer: it describes an Evidence map button and a usage meter that are gone (D4-missing-controls).

**First version.** Read-only access to one folder the author picks, and bindings to a line or a named value. Check when the document opens. A command-line check for CI comes next, so a pull request can fail because it made the manual wrong.

#### B3-blank-slate-reader: a reader that cannot cheat

Ask a model whether your explanation of a *foreign key* is clear and it will say yes, because it already knows what a foreign key is. So take the knowledge away. Replace each term the course teaches with an invented word:

> Every *blorn* must match an existing *tavik*, or the database refuses the row.

Then set the lesson's own exercise. A reader armed only with your text can answer only what your text taught. Where it fails, the definition is missing, late or circular, and Amanuensis shows the passage in your real words.

**Why it is believable.** The course model already tracks definitions, uses and order. The swap is mechanical, and it works with a local model. Running the same exercise with the real terms gives a control: the gap between the two scores shows how much the reader was bringing from outside.

**Limits.** A model can sometimes guess a concept from context. This is a strong test of the text and no measurement of students. It depends on a better term matcher (A4-exact-terms).

### More ideas to add

#### For every writer

**B4-interview: talk, and watch a draft appear.** An amanuensis is, literally, someone who takes dictation. Press record and explain your system as you would to a new colleague. Amanuensis asks the next question the outline still needs: "You said the queue drains on restart. What happens to a job already running?" The draft uses your words, and each sentence links to the moment you said it. Experts who hate writing will talk for 20 minutes. Transcription would run on the local machine. *Effort: large.*

**B5-fog: see your text as the reader sees it.** Choose a reader and the page fogs over wherever it relies on something they have not met. Scroll, and the fog lifts as terms are defined. Move a definition earlier and watch three pages clear. The analysis for this is local code that already exists. *Effort: small to medium.*

**B6-glass-box: publish the proof with the page.** The exported web page lets a reader click any number, claim or figure and see its source quotation, its formula and its data, or the dry run that produced it. Sliders let them change an input and watch the text and chart respond. Reviewers stop asking where a number came from. The file works offline. *Effort: medium.*

**B7-loophole-finder: a reader who obeys you exactly.** Give it a specification. It designs the most absurd system that still meets every requirement as written:

> Your spec says alarms must sound within 5 seconds. Mine sounds constantly. Which sentence forbids that?

It is funny, and it finds the missing requirement. The same reader works on assignment instructions and rubrics. *Effort: small.*

**B8-morning-letter: one page, overnight, free.** A local model costs nothing while you sleep. It spends the night on slow work: rereading the whole book, trying the labs, comparing chapters. In the morning there is a letter of one page at most, with up to three findings, each with evidence and a button. If it found nothing that matters, it says so in one line. *Effort: medium.*

**B9-ghost-draft: try a decision before you make it.** "What if this were a 10-week course?" "What if we drop Kubernetes?" Amanuensis builds a complete ghost copy and shows the real one beside it, with every passage that would change, what it would cost in teaching time, and what would break. Keep it, take parts of it, or let it vanish. Branches, coordinated revisions and the lesson planner each do a piece of this today. *Effort: medium.*

#### For curricula

**B10-wrong-on-purpose: test the quiz before the students do.** Give simulated learners one specific misconception each, such as "a primary key must be a number". They take your quiz. A good question catches someone. The report is a grid of questions against misconceptions:

> No question catches a learner who confuses a foreign key with an index. Question 4 is passed by everyone, including the confused.

Each answer is a simulation and is labeled as one. *Effort: medium.*

**B11-lost-here: let real readers mark the spot.** Exported lessons carry a small "I'm lost here" button. Readers send back a short file, and the marks appear in your margin as a heat map over the exact sentences. No account or server is needed. It is the evidence from actual learners that the [roadmap](roadmap.md) asks for, and it can check every simulated reader in this list. *Effort: medium.*

**B12-spiral: plan what students will forget.** Amanuensis knows where each idea is taught and where it is next used. It can draw the gap, warn that an idea from week 2 is not touched again until the week 11 exam, and propose a three-minute warm-up in between. *Effort: small to medium.*

**B13-time-machine: teach from your own mistakes.** Mark a wrong turn in a document's history and turn it into an exercise: here is the first design, here is what broke, find it before reading on. Replay already keeps the history. *Effort: small.*

### What to refactor

**R1-lenses: move the graphs onto the page.** Authors think in paragraphs, and a node graph asks them to think in boxes. Make each analysis a lens over the manuscript itself: **Knowledge** (B5), **Load**, **Evidence**, **Freshness** (B2) and **Origin**, which shows what you wrote, what a model proposed and what came from a source. Keep one graph for questions that are really about a path.

**R2-five-places: shrink 51 tools to one box and five places.** The Ask box stays. Behind it are **Write**, **Review**, **Outcomes**, **Sources** and **Publish**. Every current tool becomes a question you can ask or a mode inside one of the five. Nobody should have to learn the word for a tool before using it.

**R3-earned-trust: make each check prove itself.** Record how often each kind of finding is accepted or dismissed, on this machine only. Show it: "You kept nine of the last 10 findings like this." A check that is nearly always dismissed offers to retire. An assistant that knows when it is annoying is rare.

**R4-receipts: replace the activity views with a receipt.** Each answer ends with one line: "Read two sections. Local model. Nothing left this machine. 4 s." Open it for the full exchange. Trust comes from a short true statement in the right place.

**R5-show-disagreement: one review, with only the real arguments.** Run the reviewers, then show where they differ. Agreement folds into a list of fixes. A real disagreement gets a card with both positions and your decision.

### What to remove

These are candidates. Before removing anything, count use on your own machine for two weeks, and keep whatever you reach for.

| Candidate | Reason | Replacement |
|---|---|---|
| Live flow as its own panel | It explains the machinery more than the manuscript | R4-receipts, with Behind the scenes for detail |
| Most of the separate graph views | They answer one question in several shapes | R1-lenses |
| Editorial roundtable | It is a longer route to a review | R5-show-disagreement |
| The argument map | It follows marker words such as "therefore", and cannot judge an argument | The Evidence lens |
| The JavaScript programming lab | It runs code beside the lesson, separate from the lesson's own code | B1-dry-run |
| Most of the 34 quick tours | A tool that needs a tour needs a better name | "Show me" on the author's own text |
| Occasional tool tips | They interrupt to advertise | Suggestions from the current passage |
| The separate HTML build of the Theory of Operation | The app already renders the same file | The in-app manual |

### Where to start

| Order | Idea | Why now |
|---|---|---|
| 1 | B1-dry-run, for SQL only | It proves itself on the sample course, and needs no model |
| 2 | B2-tripwires, for one folder | It needs no model, and can guard this repository's own docs |
| 3 | B5-fog with R1-lenses | It turns existing analysis into something you can see |
| 4 | B3-blank-slate-reader | It follows once term matching is repaired |
| 5 | B7-loophole-finder | It is small, and the best one to show at a meeting |

Three of the five need no model at all. That answers the hardest skeptic: these are facts about the document, and anyone can check them.

**Do the [fixes](#fix-first) first.** A document that runs itself is a fine trick, and it will not impress an author who has just lost a formula.

## Suggested order of work

| Step | Work | Done when |
|---|---|---|
| 1 | F1-missing-cli-crash, F2-table-pipes, F3-div-closing, F6-encoding, F7-student-answers | Each has a failing test that now passes |
| 2 | D1-ci-failing: pin Pandoc, relax the timing test, repair the offline tests, run the two browser modes as parallel jobs | A run on `main` is green |
| 3 | F4-suggestion-anchors, F5-switching-documents, with the edit fuzzer and the document session | The fuzzer passes on every construct |
| 4 | F8-export-images, S1-lookup-hang, S2-parallel-approval, through one outbound door | Local only makes no outside request in a test |
| 5 | First run, welcome document, README and requirements | A new user gets a first suggestion without reading the guide |
| 6 | U1 through U9 | axe passes on the desk |
| 7 | A1 through A6, measured on the sample course | The benchmark's false findings fall |
| 8 | Combine the outcome, impact and review tools, then split the guide | One entry per question |
| 9 | B1-dry-run and B2-tripwires, from [Bolder ideas](#bolder-ideas) | The sample course and this repository's docs pass their own checks |

Steps 1 and 2 are small, and everything after them is safer once CI works.

## How this review was done

Five AI reviewers each read one area: the server, the editor and saving core, the interface, the analysis code, and the documentation. A sixth pass ran the checks, drove the app in Chrome on a separate port with scratch documents, and retested the main findings. No live documents or settings were used, and no real model was called.

What it does not cover:

- Some interface components were searched and not read in full, among them Library, Figure Studio, Export, Outcomes and the Flow explorer. Problems there may be missing from this list.
- Safari was not tested. Neither were screen readers, real model answers, or imports into a learning management system.
- Findings marked **Reproduced** or **Read** come from the reviewers' reports, and most were not rerun. Line numbers refer to 61d27da.
