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
10. [Agreed design](#agreed-design)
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
| D2-pandoc-version | The README and the app accept Pandoc 3 or newer. The exporter needs 3.6.1, found by trying each release. [Pull request 3](https://github.com/nurkkala/amanuensis/pull/3) asks for it. | Confirmed |
| D3-welcome-document | The bundled welcome document offers "the Claude API", which the app does not support, and says "the Amanuensis". It is the first thing a fresh clone shows. | Read |
| D4-missing-controls | The README sends readers to an Evidence map button and a status bar usage meter (lines 28 and 70). Neither exists. | Read |
| D5-old-screenshots | `first-course.png` and `cloud-approval.png` show the retired interface. | Read |
| D6-missing-example | The guide's outcome example uses *Parallel Computing*, which is not in the repository. | Confirmed |
| D7-requirements | Node 26 and most environment variables are documented only in the Theory of Operation, or nowhere. | Read |
| D8-status-copies | Four documents track status and disagree. Test counts of 766, 809 and 822 appear. The real count is 911. | Confirmed |
| D9-license | GitHub showed the repository as **public**, with no license. It stays public and now has an MIT license in [pull request 2](https://github.com/nurkkala/amanuensis/pull/2). | Confirmed |
| D10-guide-labels | The guide says to choose **Evidence map** in the top bar (line 1106). No such button exists, and the tool list calls it "Evidence here". It also names a **Draft with AI** button (line 997) that reads "Draft practice with AI" or similar. | Confirmed in code |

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

## Agreed design

This section replaces an earlier list of 13 ideas. Claude and Codex reviewed that list separately, then answered each other's critiques. The owner made the decisions listed below on January 1, 2027. Nothing here has been built.

**Amanuensis helps authors make promises to their readers, check the ones it can, and improve the work using evidence from the people who used it.**

### Who it is for

Curriculum comes first, more often for industrial training than for a university. Manuals, specifications and other documents use the same core.

| Part | All documents | Curriculum adds |
|---|---|---|
| Promises | Steps work, values are current, terms are defined, requirements can be tested | Outcomes are taught, practiced and assessed |
| Ready to publish | Problems in the exact edition readers will get | Gaps in practice and assessment |
| Evidence | Reader comments and the author's observations | Observed tasks and assessment results |
| Next version | The next release | The next offering |

### What a promise is

A promise is something a document commits to that a reader will depend on. It has a passage, a way to check it, a state, and links to what it depends on. Amanuensis suggests promises from the text. The author confirms the ones that matter.

| State | Meaning |
|---|---|
| Passed | The stated check succeeded. The check is shown beside the state. |
| Failed | The check ran and found a problem |
| Recheck | The passage or its source has changed since |
| Unchecked | Nobody has looked |
| Inconclusive | The check could not finish |

Computer checks, the author's judgments and results from learners look different and never share one green tick. Code that runs can still teach badly, and no check can show that someone learned.

### Decisions

| Subject | Decision |
|---|---|
| Graphs | Keep them. Link graph and text in both directions, with the graph open beside the text. |
| Outcome IDs | The course number, then the location in the style of the pills: `NET-101-U1-L2-O4`. Written into the document when the outcome is created. Never changed or reused, even if the lesson moves. |
| Outcome level | Lessons only |
| SQL checks | Release 2 |
| Linked values and labels | Release 1, limited to one folder |
| Comparing offerings | A light improvement loop, low priority |
| Repository | Public, under the MIT license |

Today an outcome link matches the outcome's exact wording (`sameOutcome` in `src/lib/coverage.ts`), so rewording an outcome breaks its links. Written IDs fix that. The course number belongs in the document's front matter, and Amanuensis should ask for it before it writes the first ID. A course number can contain hyphens, so the location is read from the right. An ID can stop matching its pill after a lesson moves. The interface should explain why.

### Releases

**Release 1: prepare and publish**

- Outcome IDs in the document, and lasting IDs for practice items and questions.
- Promises with separate records for checks, judgments and results.
- An outcome graph that stays open beside the text, with Follow, Pin and a list for keyboard use.
- One edition builder, used by preview, export and checks. A student edition is one kind of audience edition.
- A Ready to publish list. Blockers are separate from questions about teaching.
- Numbered releases that keep the exact text, questions and scoring.
- Linked values and labels: a sentence is flagged when a value, limit or button name it mentions no longer matches its source. Amanuensis reads one folder the author picks. A change asks for a review and never edits the text.
- Five places as navigation: Write, Review, Outcomes, Sources and Publish. No tool is removed.

*Done when* it finds practice removed and assessments misplaced on purpose, leaks no instructor material, flags a changed value and a renamed button, recovers an old release exactly, and works on one real course and on the user guide. The target for extra work is under two minutes a lesson, which is untested.

**Release 2: practice, checks and evidence**

- SQL checks with declared starter data, expected results and expected errors. Each run uses a throwaway database and a time limit.
- Review questions from earlier lessons, with worked feedback.
- Observations, observed tasks and comments from learners. Scores are optional and stay hidden for small groups.

*Done when* wrong output and unintended failures are caught, and evidence stays attached to the release people used.

**Release 3: improve the next offering**

- Feedback beside the passages it concerns, with a note on what was changed and why.
- A plan for returning to earlier ideas, once real practice can be told apart from a mention.
- Overlapping tools combined, based on use.

*Done when* an author can follow one piece of feedback through a revision to the next offering.

### Trial on a document that is not a course

The [user guide](user-guide.md) is the second test document. It is a real manual of about 24,000 words, it is public, and readers depend on its steps, labels and limits. A throwaway script and a reading of the code tried the design on it.

| Promise in the guide | Result |
|---|---|
| Button and menu names | 695 different bold phrases. 602 match text in the app, and two match the sample course. |
| The other 91 | Mostly lead-ins, menu paths and labels the app assembles. Two are mistakes: see D10-guide-labels. |
| Limits, such as 25 MB a picture or 2,000 pages a PDF | The 11 checked all match the code |
| Links and pictures | The 11 pictures exist, as do the targets of links inside the repository. Web links were not tried. |
| Numbered steps | 62, not checked. They need a browser to follow them. |
| Keyboard shortcuts | Not checked |

What this changes in the design:

- **Nothing may assume a course.** The guide has no outcomes, and Ready to publish must not ask for any.
- **A match is a suggestion.** A phrase can match unrelated text, and most unmatched phrases are fine. The author confirms which ones are promises.
- **Menu paths need splitting,** so that each part of "Help → Browse all tools" is checked.
- **Manuals got little from Release 1 as first planned.** Linked values and labels help them most, so those moved from Release 2 to Release 1, limited to one folder.

### Dropped

| Idea | Reason |
|---|---|
| A reader given invented words in place of terms | Context gives the terms away, and the score would look more exact than it is |
| Overnight review | Findings go stale, and nobody asked for the work |
| Retiring a check the author often dismisses | A dismissed finding can still be right |
| Claims about learning from simulated learners | A simulation is no evidence about people |
| Removing the graphs, the JavaScript lab or the separate manual | Each has a use |

Dictation, ghost drafts, a published page that shows its evidence, and exercises built from a document's history can wait. Specification loophole hunting fits inside the existing Skeptic reviewer.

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
| 9 | Releases 1 to 3 of the [agreed design](#agreed-design), in order | Each release meets its own condition |

Steps 1 and 2 are small, and everything after them is safer once CI works.

## How this review was done

Five AI reviewers each read one area: the server, the editor and saving core, the interface, the analysis code, and the documentation. A sixth pass ran the checks, drove the app in Chrome on a separate port with scratch documents, and retested the main findings. No live documents or settings were used, and no real model was called.

What it does not cover:

- Some interface components were searched and not read in full, among them Library, Figure Studio, Export, Outcomes and the Flow explorer. Problems there may be missing from this list.
- Safari was not tested. Neither were screen readers, real model answers, or imports into a learning management system.
- Findings marked **Reproduced** or **Read** come from the reviewers' reports, and most were not rerun. Line numbers refer to 61d27da.
