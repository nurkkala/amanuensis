<!-- paper: delivery=file theme=switcher -->
# Amanuensis · Theory of Operation

How a sentence becomes a saved edit, a claim about a course, or part of a model request.

| Provenance | Details |
|---|---|
| Reader | Authors who want to know what happens to their work, and engineers who change the application |
| As of | December 31, 2026 |
| Basis | Writing desk, curriculum and manuscript tools on main, application source, the database course, and automated checks |
| Companion | [User guide](../user-guide.md) |

## At a glance

An author writes in a browser. A small server on the same computer keeps the manuscript in Markdown, a text format in which a line starting with `#` can identify a heading. A [sidecar](#glossary) beside that file holds information such as earlier versions, conversations, and the connections the author has confirmed between assessments and learning outcomes.

Consider the exit ticket in *Two artists, one name*. Changing one sentence has three distinct consequences. The editor saves the new wording. The learning outcomes graph stops counting the old connection until someone checks it. A rewrite proposed against the old wording must pass a fresh comparison before it can replace anything.

All three operations work locally. Asking a model for a new version adds a separate decision about where the words may go. The author can inspect the exchange and decide whether the new wording belongs in the manuscript.

![The desk saves on the author’s computer. External model calls pass through a separate approval step.](diagrams/context.svg)

## A day at the desk

The application serves the person who controls this workspace. Student and instructor editions represent different publications of the author's work. They do not create separate login accounts.

**The author makes a different decision in each workflow.**

| Situation | What happens | Decision |
|---|---|---|
| Resume writing | Contents follows the cursor. History preserves earlier text. | Which passage needs work? |
| Question a definition | The local index finds definitions, uses, and explicit prerequisites. | Has the reader encountered the idea soon enough? |
| Revise several paragraphs | The desk requests a proposal and shows differences. | Which changes preserve the intended meaning? |
| Review a course | Confirmed links join instruction and assessment to outcomes. | What must a learner actually demonstrate? |
| Release a document | Preview and export resolve references and calculated values. | Does this edition contain only the intended material? |

## What runs where

The browser runs React, which updates the visible controls as the application state changes. Tiptap represents the writing as a tree of paragraphs, headings, and other blocks. Positions in that tree describe the current selection. The editor can display a heading number without writing that number into the title.

The local server runs on Node.js. Express directs requests to handlers for documents, review, model calls, and export. Shared schemas describe the data that the two sides exchange. For a save the reply identifies the new [revision](#glossary). For a streamed reply the server can send pieces of text while the writer watches. See [src/main.tsx](../../src/main.tsx), [src/App.tsx · App](../../src/App.tsx), and [server/index.ts](../../server/index.ts).

![The browser presents the result of a request. The local server owns the file operation or provider call.](diagrams/architecture.svg)

**Selected packages share a vocabulary for documents and requests.**

| Package | Responsibility |
|---|---|
| `shared` | Defines file formats, request shapes, and curriculum rules. |
| `server` | Checks permissions and revisions, calls models, and writes files. |
| `src/editor` | Translates Markdown and tracks passages through edits. |
| `src/components` | Presents selections, model replies, diagrams, and decisions. |

![Dependency arrows point toward the packages that supply shared definitions and editor behavior.](diagrams/packages.svg)

## Saving without losing another edit

When an author pauses for 1.2 seconds, the browser attempts an autosave. The request includes the text, the [revision](#glossary) from which the edit began, the tab session, and a sequence number. This last number distinguishes two saves from the same tab that arrive out of order.

![The server reads the current file before it decides whether a save can proceed.](diagrams/save.svg)

The server compares the base revision with the current file. It acknowledges a delayed request that a later save from the same session has overtaken. It can accept a new write over that session’s own earlier save. If a different writer changed the base, the normal editor receives a conflict and the disk copy survives. A caller that omits the base can replace the file after the server preserves the outgoing version. Integrations should always send the base.

A visible editor checks for outside changes every 2.5 seconds. A clean copy can adopt them. With unsaved edits the browser keeps a recovery draft and the author chooses which version to keep. The server writes the new contents through an atomic replacement, so another reader sees a complete file. Companion notes have an independent revision. A collision there can leave a separate conflict file for recovery.

The server keeps outgoing nonempty text at intervals of ten minutes and before a cut of at least 50 words that removes more than a quarter of the text. Older automatic versions become sparser. A named version survives that pruning. See [src/lib/docsync.ts · DocSync](../../src/lib/docsync.ts), [server/docs.ts · saveDoc](../../server/docs.ts), [server/history.ts · snapshotBeforeSave](../../server/history.ts), and [server/routes/safety.ts](../../server/routes/safety.ts).

## From a request to a revision

“Where do I introduce primary keys?” follows the local concept index. “Rewrite this paragraph” selects a passage and requests text. A question that the local rules do not recognize goes to conversation. The label under the input lets the author catch a mistaken interpretation before sending.

The **Revise paragraph** shortcut fills in a request and preserves the selected scope. When the configured writer is a local model without confirmation, the desk explains that nothing has gone out and offers **Review model access**. The tab stores trust for one specific model and endpoint. Confirming control leaves the writing request unsent. The author sends it explicitly. If this model is also the Watcher, confirmation can start background reading. The server independently enforces the same access requirement.

Ordinary questions can include the passage, document description, outline, library excerpts, and as many as three earlier exchanges. A rewrite can include surrounding prose and part of the previous reply. A follow-up such as “Do what you suggested” checks a saved [fingerprint](#glossary) at the original positions. If the passage no longer matches, the desk asks for a new target.

Applying a proposed edit uses the same autosave and file [revision](#glossary) checks as a manual edit. The [editor extensions](../../src/editor/extensions.ts) include Tiptap Selection. While focus is elsewhere, an inline decoration paints the current text range from editor state. It adds no marks to the manuscript. The prompt reads that same range. In both chat views the [scroll handler](../../src/components/useChatScroll.tsx) tracks whether the reader was at the bottom before the next chunk arrived. Scrolling up pauses following while the stream continues. **Jump to latest** or scrolling to the bottom resumes it.

The composer comes first in the assistant. The [workspace](../../src/lib/workspace.ts) derives ranges from the cursor, selection and enclosing headings. The prompt, manual review and [passage notes](../../src/components/PassageNotes.tsx) share a scope. A note qualifies when its full range fits within one of the chosen ranges. Gaps between separate selections are excluded. The manuscript badge still opens the complete list. Switching scope does not initiate a model call.

Clicking the background or quote of a [card](../../src/components/cards.tsx) looks up the live annotation by ID and verifies its wording before selecting and centering the exact range. The selection remains visible while the sidebar has focus. Buttons, links, form fields and text copied from the card remain independent. Navigation records the previous reading position. No second annotation popover opens.

The location pill beside **In this passage** uses the position of the current heading to find its Write label. The [companion](../../src/components/Companion.tsx) sends that position to the same navigation function used by heading citations. Identical titles remain distinct.

The [editorial queue](../../src/lib/editorial.ts) starts on document attachment when watching is enabled and the Watcher is Demo or a confirmed loopback model. It reads one eligible block at a time, choosing the closest unread block to the current selection between requests. Background passes skip headings. **Review now** uses the prompt’s scope, includes headings in range and clips partial blocks to the selection. The [Watcher](../../src/lib/amanuensis.ts) supplies preceding text and document context with each passage. Neither opening a document nor requesting a fresh pass initiates web checks.

The [progress bar](../../src/components/EditorialProgress.tsx) counts completed blocks even when there are no annotations. It appears below the prompt on the desk, below the header in other panels, or below Write when the panel is closed. The adjacent badge counts saved and newly generated annotations. The desk, full annotations list and status bar read the same queue state so a pause or blocked request remains visible across views. Pausing aborts the pending request and retains the batch. Cancelling drops the batch and suspends watching. Edits invalidate a manual pass. Changing documents, revoking trust or switching models stops pending work. Late responses cannot place annotations after cancellation.

[Document notes](../../src/lib/docstate.ts) hold up to 10,000 completion keys for the current reviewer identity. Each key uses block type, text fingerprint, length and occurrence number. Reordering distinct blocks preserves their keys. Partial selections never mark an entire block complete. The notes size limit can discard completion records, so an unusually large document may receive another pass.

**I confirm this claim** sets a timestamp on the [claim annotation](../../src/editor/annotations.ts) through a local editor transaction. The existing notes save path persists it. A review of the same text retains that decision. A change to the marked wording clears it. The [evidence map](../../src/lib/evidenceMap.ts) distinguishes author confirmation from an independent verdict. The [review queue](../../src/lib/reviewQueue.ts) skips confirmed claims with no pending check or result. A later explicit fact-check can still surface conflicting evidence.

For a whole-document review the [prompt](../../server/prompts.ts) asks for a heading, quote, problem, reader impact and action for each suggestion. **Work through suggestions** reads the saved reply locally. The [parser](../../src/lib/reviewSteps.ts) also handles older replies divided by headings, list items or paragraphs. A quoted passage must match once in the live prose under the named heading, or once across the document if no heading was supplied. A heading alone can offer a shortcut. Without a verified match, the [review panel](../../src/components/ReviewSteps.tsx) requires an explicit section or continuous selection. A section target ends before its first subsection and excludes the heading and initial purpose note. Moving the cursor cannot silently change the target. A generic follow-up cannot inherit the previous document-wide range.

The panel gets its compact title from the same [heading counters](../../src/lib/numbering.ts) as Write. The [target renderer](../../src/lib/reviewTarget.ts) parses the passage Markdown locally. It separates standalone curriculum prerequisite paragraphs for display, keeps examples inside code and quotations in place, escapes raw HTML and represents images by their labels. Expanding the passage makes no model call. The original range and its Markdown, including prerequisites, remain the source for the proposed replacement.

**Discuss** opens a question for the current finding. Sending it uses a separate conversation for that suggestion, its available passage, earlier discussion and ordinary chat context. **Preview revision** sends the instruction, the passage, nearby prose and document context through the ordinary rewrite path. A coordinated plan requires its own request. The reply stores completed and dismissed suggestion indices. Finishing a preview with at least one accepted change marks its suggestion complete. Undo operates on the manuscript independently of this record. Neither marking a suggestion done nor locating a passage calls a model.

![An external rewrite needs a release decision before the provider receives text. Applying the reply is another decision.](diagrams/approval.svg)

The [revision queue](../../src/lib/revisionQueue.ts) aligns Markdown differences with editor ranges. It separates plain sentences when their boundaries and reconstructed text agree. If a split cannot round-trip, the passage stays together. The [decision panel](../../src/components/RevisionChoices.tsx) compares the current document with its snapshot and checks the original wording before applying. Each approved edit starts an undo step. Later ranges shift by the actual change in document size. Ignoring an edit leaves the document untouched. Related matches require separate decisions.

The editor shows additions and deletions. For a merge it checks each original passage again, applies changes from the end of the document toward the beginning, and places the combined text at the first passage. Working backward preserves all earlier positions. The author can undo the operation in one step. See [src/components/Companion.tsx · submit](../../src/components/Companion.tsx), [src/lib/deskIntent.ts](../../src/lib/deskIntent.ts), and [src/lib/amanuensis.ts · acceptProposal](../../src/lib/amanuensis.ts).

## Returning to unfinished work

The browser remembers the last passage and a [fingerprint](#glossary) per section in local storage. The bookmark contains no prose. The [shared clock](../../src/components/Ago.tsx) checks elapsed time every ten seconds. Hovering over the relative time or giving it keyboard focus shows the saved timestamp in the browser’s local time zone. When a teaching passage changed during the previous visit, the desk looks for a later activity that shares a defined term or belongs to the same lesson. It offers a place to check. Clearing browser storage removes the bookmark. Multiple tabs can replace one another’s last position.

The desk compares short statements with similar subjects and predicates. A changed number or negation can prompt a comparison. A repeated substitution or an approved style request in distinct passages can suggest a convention. Only a saved rule changes future instructions. See [src/lib/continuity.ts](../../src/lib/continuity.ts).

Requests to move material between sections open a plan for author review. On request, the model receives the manuscript divided into numbered sections. The editor rejects an unknown or repeated section index. A follow-up includes the earlier proposal and produces a fresh set of choices against the same original. For coordinated manuscript and project plans, [individual decisions](../../src/components/PlanChoices.tsx) stage approved replacements in a combined preview. The final save runs the existing manuscript or project checks. See [src/components/Production.tsx · Revisions](../../src/components/Production.tsx) and [src/lib/production.ts · validatePlan](../../src/lib/production.ts).

## The boundary around private material

Each tab starts in Local only. Settings assign models to watching, writing, research, and figures. A named local model needs a supported adapter and a loopback address, which points back to this computer. The author must confirm control of the deployment. Changing the endpoint or model changes its identity. A local address alone cannot establish what the service behind it does.

The server checks each generation. Ordinary external calls need cloud access and approval of the individual request. A pending decision belongs to one tab and one request. Denial, disconnection, cancellation, or a two-minute timeout stops an outstanding approval. Once the provider has received text, cancellation cannot recall it. Behind the scenes exposes prompts, responses, errors, and timing in a bounded server log shared across tabs. Treat that display as sensitive.

![The private planning route narrows the release to a reviewed lesson and topic pair.](diagrams/privacy.svg)

For proprietary outcomes, use the separate private unit record. The planner receives outcomes locally. The research route checks a saved heading pair for blocked phrases, copied five-word sequences, and short outcome lines. The author inspects the titles for revealing paraphrases. Only the approved pair and fixed research instructions may take this special route to web-enabled Claude. Ordinary manuscript chat has a broader context. The research returns questions and sources for the author to verify.

See [server/privacy.ts · authorizeModel](../../server/privacy.ts), [shared/unit.ts · checkTitles](../../shared/unit.ts), [server/routes/curriculum.ts](../../server/routes/curriculum.ts), and [server/trace.ts · withActivity](../../server/trace.ts).

## How a course becomes a graph

The parser walks headings in project order, remembers the enclosing lesson, and separates learning outcomes from instructional text. A definition such as “Grain means what one row represents” introduces a concept. A line such as “Requires: Grain” marks an explicit prerequisite. A mention suggests exposure. Only an author-confirmed link supplies evidence for an outcome.

![An outcome link identifies both ends, records the stage, and retains a value for checking the source.](diagrams/links.svg)

**Checking a learning outcome link**

1. Find the outcome by document, lesson identifier or heading path, and wording. Find the source passage by document and section identifier or path.
2. Require one match at each end. An ambiguous heading requires review.
3. Compare the saved audience, chapter order, and source [fingerprint](#glossary) with the current values. The fingerprint reflects the activity stage and text.
4. Count the link only if every check passes. Keep changed links available for inspection.

![Editing the exit ticket suspends its Form link. The unchanged Sum link still counts.](diagrams/course.svg)

The graph groups teaching and practice before the outcome and assessments after it. Expanding reveals individual passages. Selecting a local heading centers it and briefly colors its rendered background yellow. The highlight creates no document edit. Assessment coverage traverses the same relationships from an assessment. Change impact compares a saved [checkpoint](#glossary) to the current project, following old and new dependencies while counting each reachable passage once. A path suggests an inspection, never a conclusion about student performance.

See [src/lib/coverage.ts · checkLinks](../../src/lib/coverage.ts), [src/lib/course.ts · course](../../src/lib/course.ts), [src/lib/deskPaths.ts · pathways](../../src/lib/deskPaths.ts), and [src/components/DeskOverview.tsx](../../src/components/DeskOverview.tsx).

## Testing the teaching sequence

The author can move *Give every fact a home* before *Two artists, one name* in a working copy. React Flow reports a drop. The canvas moves the lesson and all its descendants, parses the resulting copy again and compares the prerequisite warnings with the original. A dashed red arrow points from a later definition to an earlier requirement. Selecting a lesson filters the arrows and lists the terms on each remaining connection. The graph draws explicit dependencies within this document. Warnings also consider mentions and project chapters. Applying the reviewed changes uses the same save path as other edits.

The debugger follows each explicit requirement to a unique definition. Reaching a section already on the current search path closes a cycle. The debugger reports competing definitions separately. It also checks whether terms reappear outside their definitions and whether confirmed practice precedes an assessment. A missing link can mean the author has yet to confirm existing material.

**Estimating demand in reading order**

1. Add newly encountered concepts to a waiting set.
2. Clear a term when a practice activity uses it or shares a confirmed outcome with the passage defining it.
3. Add the remaining count, the prerequisite depth from earlier definitions, and the rounded number of unfamiliar terms per hundred words. Use at least 25 words in the denominator to limit spikes in short passages.
4. Scale tile colors to the highest score in this course. Select a tile to inspect its inputs. The values describe the text and cannot predict individual learning.

The assessment comparison uses the highest recognized English action verb on each side, from recall through creation. It checks shared vocabulary and looks for scoring language. A model can separately challenge the comparison by constructing the weakest response that might receive full credit. Neither operation changes the evidence links.

![The learner receives a bounded reading after the author inspects the selection.](diagrams/trial.svg)

The lab simulation takes the student edition of earlier chapters and a prefix ending with the selected task and its children. It removes marked instructor material, comments and recognized solution blocks. The request uses the learner prompt, omits document context and disables web access. The author can inspect the reading before sending. This limits the supplied evidence. A model can still draw on prior training, and an unmarked answer can survive filtering.

See [src/lib/curriculumReview.ts](../../src/lib/curriculumReview.ts), [src/components/SequenceGraph.tsx](../../src/components/SequenceGraph.tsx), [src/components/CurriculumReview.tsx](../../src/components/CurriculumReview.tsx) and [server/routes/production.ts](../../server/routes/production.ts).

## Following evidence across a manuscript

The experiment worker evaluates a limited arithmetic language and computes ten trials. Selecting one trial updates the answer key and the timing diagram from the same values. The browser substitutes variables into a temporary copy, then lists the lines that differ from their templates. Chart fences accept substitutions. Ordinary code fences leave the examples intact. Applying a trial writes the variable definitions and preserves the expressions for the next calculation.

![Formulas determine a result. A changed table cell gives the author a reason to reread an argument.](diagrams/propagation.svg)

The table comparison reads a [checkpoint](#glossary) and the current project. It pairs numeric cells using the document, heading path, headers, first column and column position. It excludes repeated identities. It searches prose for the old value and follows likely conclusions using row names, measurement labels and nearby comparison language. The author can choose exact matches in the current manuscript. Applying corrections in descending order of character position keeps earlier offsets valid. Overlapping choices block the preview. A conclusion stays unchanged unless the author edits it.

For claims with different wording, an optional model request supplies numbered passages. The server checks the shape of the reply. The browser accepts a pair only when both excerpts occur exactly once in their respective passages and differ from one another. It drops repeated pairs. This checks quotation fidelity and leaves the interpretation to the author.

Replay reads local versions in batches, starting with the newest 30. It looks for a stable heading identifier, falls back to a unique compatible path, or finds paragraphs matching a phrase. The browser collapses consecutive identical results and shows the remaining passages in chronological order. Playback never calls the restore route.

The editorial roundtable requests one separate critique per role, then one response per role and a moderator summary. A directed challenge adds a question and an answer. Each call passes through the usual provider checks. The manuscript context still accompanies a scoped reading. Sharing critiques across roles can cross provider boundaries. A local author decision appends to the saved discussion. Sending that discussion again can include the decision.

See [src/lib/liveDocument.ts](../../src/lib/liveDocument.ts), [src/lib/numerical.ts](../../src/lib/numerical.ts), [src/lib/replay.ts](../../src/lib/replay.ts), [src/components/ReviewHistory.tsx](../../src/components/ReviewHistory.tsx) and [src/components/Readers.tsx](../../src/components/Readers.tsx).

## Publication and recovery

The browser settles pending edits and prepares diagrams. For rich output the server resolves quantities and passes the saved material to Pandoc, a document converter. Preview uses the HTML route. PDF also needs a rendering engine and is disabled in offline mode. A temporary download can expire after ten minutes or earlier under memory pressure. Generate it again from the saved manuscript.

![Preview uses a saved input and a temporary conversion result.](diagrams/publish.svg)

If a formula, diagram, or converter fails, inspect the input and correct the reported problem before retrying. Keep the Markdown, the associated assets directory, and the hidden `.amanuensis` directory together when backing up documents. Retain the data directory separately for settings and shared preferences. It can contain credentials.

See [src/lib/export.ts · make](../../src/lib/export.ts), [server/export/pipeline.ts · exportDocument](../../server/export/pipeline.ts), and [server/routes/export.ts](../../server/routes/export.ts).

## Choosing help for the current passage

[Contents](../../src/components/Contents.tsx) and the Write status bar use the same [pill labels, colors and section roles](../../src/editor/pills.ts) as the editor. Moving the cursor selects the nearest preceding heading without renumbering the document. The [drawer](../../src/components/useContents.ts) overlays the page and closes on navigation. Only the explicit pin preference persists in `am-contents-pinned`. A pin reserves a resizable column above 900 pixels. A smaller window uses the overlay without changing the pin. With no document open, the desktop shows the document library.

The [workspace navigation hook](../../src/components/useWorkspaceNavigation.ts) keeps a [bounded trail](../../src/lib/navigation.ts) of up to 60 earlier destinations in memory. It captures explicit passage jumps, selected Find results, view switches, sidebar destinations and conversation changes. A stop includes the editor selection bookmark, scroll position and view identifiers. Document transactions map the bookmarks and saved investigation ranges through edits. Traversal sets a selection outside undo history and restores the destination without dispatching the original command. A new jump clears Forward. The trail belongs to the mounted manuscript and is discarded on document change or reload.

[Map arrows](../../src/components/NavigationArrows.tsx) use the same trail with independent state scoped to the open component. Each map chooses which changes create a stop. For example, Live Flow records card and diagram choices while zoom and legend settings travel with the current stop. The arrows leave the browser’s own history and saved manuscript versions untouched.

The writing desk reads the current selection and the nearest heading’s role. A selection takes precedence over the containing passage. A curriculum lesson offers pacing, practice and rewriting. A lab offers a readiness check, a beginner’s attempt and rewriting. The configurable curriculum hierarchy determines which level owns learning outcomes. Other writing modes use paragraph, section and document actions. No model chooses the actions.

Below the passage notes, the desk shows one contextual observation at a time. Local inconsistencies take priority. A return reminder or a recurring edit can also take precedence over a workload suggestion. For the open course the desk checks the current Markdown snapshot after a 300 ms pause. It counts first encounters with definitions, mentions and prerequisites. A teaching passage qualifies if it introduces four terms or if it adds at least two and seven or more are awaiting practice. The observation gives two examples and replaces a duplicate shortcut. The full heatmap can also use project documents and confirmed practice links. From a unit or lesson heading the heatmap selects the first teaching passage with the highest score within that heading. It stops at the next peer or enclosing level and never crosses into another chapter. A missed definition or implicit practice can change these estimates.

A quiet desk can offer a tool after 4.5 seconds. An active text field, hidden desk or open dialog suppresses the offer. The browser record `am-tool-discovery` stores a preference, tool identifiers, a timestamp and visit counts capped at three. The desk offers at most one tip per 24 hours. It skips previously shown, dismissed and opened tools and checks for completed tours. Disabling tips leaves document observations intact. The practice frame cannot increment the author’s visit counts.

**Help → Browse all tools** and ⌘⇧P open the same directory while writing. Opening the directory reveals the side panel. The sidebar’s speech bubble opens conversations for the current manuscript. The main toolbar clock opens saved document versions.

The [tool catalog](../../src/lib/capabilities.ts) supplies questions, access labels, destinations, applicable modes, guide headings and tour links. The desk matches a limited set of complete questions and explicit commands locally. It displays the interpreted action before submission. Unrecognized prose continues through the usual writing workflow. A match opens a view or prepares a request. It cannot submit a model request or bypass the access check.

See [passage choices](../../src/lib/discovery.ts), [the writing desk](../../src/components/Companion.tsx), [tool routing](../../src/components/DeskCommands.tsx) and [catalog checks](../../src/lib/capabilities.test.ts).

The [selection toolbar](../../src/components/EditorPane.tsx) presents formatting and actions together. The document mode filters the preset rows. A heading selection also offers section drafting and subdivision. [Nonadjacent selections](../../src/components/ParagraphPicker.tsx) use a separate toolbar. Only replacements can be applied individually to disjoint passages, so insertion presets are omitted.

[Find in Write](../../src/components/WriteFind.tsx) scans the current editor document locally. The [matcher](../../src/editor/writeFind.ts) joins text within each block across inline formatting and reserves positions for inline objects. Literal matching tolerates whitespace and straight or curly apostrophes. The whole-word filter uses Unicode letters, marks, digits and underscores. ProseMirror and the code editor draw temporary decorations. Moving between matches leaves the document and undo history intact. Only **Select match** transfers the result to the editor selection.

## How the desk investigates a question

The browser routes recognized questions through the [catalog](../../src/lib/capabilities.ts) and the [desk](../../src/components/Companion.tsx). Old interface query flags have no effect. While one of the six checks is open, [follow-up routing](../../src/lib/recheck.ts) resolves short questions against its findings. The current check limits which questions match. A request for practice matches applies to readiness. A request for other uses applies to connections and impact. These routes use the existing local results without starting a model call. Unrecognized requests still use the ordinary conversation or editing path. The local label beneath the input lets the author see the distinction before submission.

The browser matches [heading citations](../../src/lib/headingCitations.ts) in rendered responses against the current document. The same numbering pass supplies Write and the sidebar with location labels. Matching favors longer titles and skips ambiguous names. The browser adds navigation buttons to prose after Markdown sanitization, leaving links, code, math, proposed edits and the messages used for follow-ups unchanged. Selecting a location centers and highlights the heading in Write.

The [analysis](../../src/lib/investigations.ts) produces a finding, a next step, supporting passages and a bounded set of named read results. Writing uses a sentence length heuristic. Connections uses the concept index. Evidence uses saved claims and sources. Alignment counts only current links. Impact can use definitions even without a [checkpoint](#glossary).

Readiness starts at one lab or exercise. A short question such as “Are students ready for this?” uses the containing lab or exercise when the cursor or selection is inside one. Naming a lab or exercise explicitly also lets the author choose the task from elsewhere in the course. Its Requires lines carry more weight than terms inferred from earlier teaching in the same lesson. Definition and practice matches must precede the task. Practice matches after a definition take precedence over earlier mentions. The desk intersects terms pending practice immediately before the task with its prerequisite candidates. Four or more matches trigger a suggestion to split the task. A missing or stale practice link prompts a check of the learning outcome record. For a confirmed practice link, teaching must cover the same outcome and precede the task. Later teaching cannot satisfy that check. A matching phrase in a practice activity does not establish student mastery.

The [sidebar](../../src/components/Investigation.tsx) keeps the target while the author inspects other passages. The [range tracker](../../src/components/usePassageRanges.ts) maps writing and evidence passages through editor transactions. Connections retains the chosen term even if its last match disappears. All six views use an [opening comparison](../../src/components/Recheck.tsx) that counts duplicate occurrences and ignores changes in display order. Writing compares complete flagged sentences, readiness compares gaps and alignment compares missing stages per outcome. Impact, evidence and connections compare labelled relationships and their supporting text or status. Replacing a match can yield a removal and an addition with no net change in count. Including project chapters changes the baseline. Saving a link refreshes the local data. Previewing a warm-up goes through the regular proposal path and uses the task and nearby context. Accepting it inserts before the heading. Undo runs the check again.

The [findings panel](../../src/components/Interpretation.tsx) checks local model confirmation even while collapsed. **Review model access** opens the question and the access dialog. Confirming control leaves the question and result choices intact. Opening the panel and confirming access make no model request.

**Ask about findings** sends a separate [validated packet](../../shared/investigation.ts) to the local server. The [reader](../../server/investigate.ts) gives the configured writer the question, focus and read names. Each read can retrieve one precomputed result of up to 4,000 characters. The next model call includes all results so far. The [panel](../../src/components/Interpretation.tsx) omits unchecked results from the packet. The server limits the loop to the smaller of the available set and the author’s chosen budget, with at most nine distinct reads and one final answer. Each choice consumes a distinct name. Empty, repeated or unavailable choices end the request with an error. A follow-up includes at most three earlier question and answer pairs from this panel. Answers are clipped to 4,000 characters each. Changing the offered set clears that history. A new question gets its own read budget. Each model call passes through ordinary privacy controls. Read results appear beside model exchanges in Behind the scenes. The reader has no file, web or edit operations.

[Live flow](../../src/components/LiveFlow.tsx) previews the proposed route with dashed edges. The six local checks publish named results when a report or follow-up changes. An individual follow-up can narrow the display to one result. Only the display preference persists across visits. The [browser store](../../src/lib/queryFlow.ts) clears its current flow when the document session changes.

The [expanded view](../../src/components/FlowExplorer.tsx) uses React Flow for both diagrams. [This request](../../src/lib/flowDrawing.ts) draws the route, the owning capability and the findings from a single analysis. For readiness, the term comparison comes from the same pass that matched earlier definitions and practice. The inspector can cite the corresponding headings without parsing a model response or rerunning the analysis.

**All capabilities** joins the [tool directory](../../src/lib/capabilities.ts) to the [operation registry](../../src/lib/flowCatalog.ts) by stable identifiers. Each operation records the checks that can produce it, its method and limitations, and additional tools an author can explore. Only results present in the current check get solid edges. Shared topics and related tools use dashed connections. Selecting a node changes the inspector. An explicit Open action delegates to the existing tool dispatcher. The overview and search respect the document mode. **Help → Browse all tools → View as map** loads the same overview directly. The finder keeps the search and category mounted in its state. Directory mode omits the live request and its results.

[Execution profiles](../../src/lib/execution.ts) describe the available actions for every registered capability. The list uses their access descriptions. The map uses their icons and explanations. **Show AI involvement** highlights potential model actions in the directory or a preview. In a recorded request, it counts and highlights only model exchanges with a recorded local or external destination. A suggestion, the returned answer and a simulated response each contribute zero calls. A filtered or expired trace can leave an incomplete count.

The [configured model list](../../src/lib/flowModels.ts) resolves the applicable defaults for each tool from the current settings. The capability map indexes each card by role, action and distinct configured destinations. A tool with both a local and an external route can match either group. A model can be configured while unreachable or awaiting confirmation. Connection status comes from the backend health checks. Confirmation belongs to the current page and is checked against the exact model identity. The request graph uses recorded destinations even when the current settings differ.

The inspector draws **Technical details** from the same [operation catalog](../../src/lib/flowCatalog.ts) as the map. For Explore connections, [buildAtlas](../../src/lib/atlas.ts) indexes the passage text and declared terms. Each match has one relation per passage, with Defines taking precedence over Requires and then Uses. [conceptAnswer](../../src/lib/investigations.ts) splits the matches into two possible reads, each capped at 4,000 characters. The graph and its inspector run without a model. Only the separate follow-up can offer these reads to the writer.

The legend tracks the inspected card and the highlighted group independently. Underlines follow the current card’s role, execution type and, in All capabilities, configured model destinations. Selecting a legend entry highlights matching cards, including the individual tools inside overview columns. The count reflects visible diagram entries, including duplicates. Changing the highlight never dispatches a tool or changes the editor selection.

The [backend wrapper](../../server/backends/traced.ts) classifies a model using the same local endpoint rule as the approval gate. **Cloud AI** is an access classification. It does not establish the physical location of the provider. Each traced lookup declares local code or web at its call site. Provider-managed web access is a separate flag. The summary stream omits the endpoint origin and request and response bodies. Opening **Inputs and output** subscribes to the selected [exchange detail stream](../../src/lib/useTraceDetail.ts) used by Behind the scenes. HTTP origins exclude credentials, paths and query parameters. Closing the disclosure or selecting another exchange releases the subscription.

The [reader](../../src/components/Interpretation.tsx) retains the complete local report separately from the approved request packet. Only the packet passes to the normal guarded API request. The browser associates the local snapshot with the model question and up to three preceding exchanges from the same thread. Changing the offered set or starting fresh clears the thread. A recorded read or a validated reply establishes that a result was requested. An unavailable trace alone cannot establish which results went unused.

For tracked requests the browser adds a random UUID in the local API header `x-am-flow`. The [server](../../server/trace.ts) passes the key through asynchronous activities and returns it in the existing activity stream. The key carries no manuscript text and grants no permission. The model wrapper records the destination after authorization. Live flow filters summaries by request key, so a concurrent request from another tab cannot become part of the diagram by starting at the same time. The model investigation alternates calls and requested reads. Other exchanges appear in start order and may overlap. Removing an exchange also removes its node. Inspecting a step selects the recorded exchange in Behind the scenes.

## Help and guided tours

The Help menu loads an HTML reader on demand. It renders the same Markdown sources used for the [user guide](../user-guide.md) and this book. The build includes the screenshots and diagrams. The reader sanitizes the HTML, makes a section index from the headings and keeps jumps within the open book. Following a source link opens GitHub separately.

The reader adds demonstration links to corresponding user guide headings. Short tours pair a situation with the actual directory category and a control in the practice desk. Finishing offers an explicit handoff for a compatible open manuscript. The parent opens the tool against the current editor selection or returns to a tool left open underneath. No practice text transfers to the author’s document.

The tour player creates a second instance of the application in an embedded browser frame. The first tour starts with an empty practice library and creates a course through the document dialog. The remaining tours use a bundled copy of the database course. A tour may add a fictional earlier draft, a disagreement or a changed number. The parent operates the frame and highlights the result. The author controls playback in the parent.

| Operation | Practice desk | Author’s desk |
|---|---|---|
| Open a document | Create a temporary manuscript or load bundled Markdown | Load the selected file from the local server |
| Read or write browser preferences | Use a temporary store in the frame | Use the browser’s persistent store |
| Request a rewrite | Return scripted text and a sample exchange | Check permissions before contacting a provider |
| Choose End tour or press Escape | Stop playback, cancel pending actions and discard the frame | Return to the current document and retain the last displayed step without marking an unfinished tour as seen |

The frame installs its own storage and request handlers before the editor starts. Unrecognized requests through the frame’s fetch handler fail locally. The live activity streams stay disconnected. The frame shares the application’s origin, so engineers must also check new network and storage mechanisms when adding features. The browser tests watch for requests from the frame to the application API.

Each tour has a stable name, a version and an ordered list of steps. The first step describes the situation and performs no actions. The player shows the next action before the author chooses Next. It then waits for the named controls, performs the action and highlights the result. Only optional autoplay uses a reading timer. Going back or resuming reconstructs the earlier steps in a fresh frame. A missing control pauses the tour for retry. Finishing the last step records completion. The stored record contains the version, step and completion flag. Changing the tour version marks an earlier viewing as outdated.

See [src/training/catalog.ts](../../src/training/catalog.ts), [src/training/boot.ts](../../src/training/boot.ts), [src/training/playback.ts](../../src/training/playback.ts), [src/components/Manual.tsx](../../src/components/Manual.tsx) and [e2e/tours.pw.ts](../../e2e/tours.pw.ts).

## Running and testing

Use Node.js 26, npm, and a local checkout. From the repository root run the following commands in order.

```sh
npm ci
npm run build
npm start
```

Open http://127.0.0.1:8787 in the browser. In another terminal, run `curl -f http://127.0.0.1:8787/api/docs` to check that the server answers. Development uses `npm run dev` with the browser on port 5173. The development proxy reads `AMANUENSIS_API`. The server reads `PORT`, `AMANUENSIS_DOCS`, and `AMANUENSIS_DATA`. The last two default to `documents` and `data` relative to the working directory. Starting in the wrong directory can make the library appear empty.

Install Pandoc 3.6.1 or later for rich export and a compatible PDF engine for PDF. Select and verify any real model in Settings. This requires the operator's knowledge of the deployment. For offline writing run `npm run offline` on port 8788. The server limits outbound requests, disables background watching, and restricts available models. The operator still controls any local model process.

Run `npm test` for logic and server checks. Install the browser with `npx playwright install chromium` and run `CI=1 npm run test:e2e`. The [test server](../../e2e/server.ts) creates a temporary library and substitutes controlled model responses. The [desk tests](../../e2e/writingDesk.pw.ts) drive the real editor and graphs. Use `python3 examples/relational-design/verify.py` to check the SQLite exercises. These checks cannot establish teaching quality or compatibility with every provider and learning platform.

To rebuild this document from a checkout with Python 3.9 or later and Pandoc 3, run `make -C docs/thop check`. Open `docs/thop/thop.html` offline. GitHub displays this Markdown source and the same diagrams.

## Glossary

**Checkpoint.** A saved set of project chapters and links for comparison with a later draft.

**Fingerprint.** A short value computed from content to detect a change. Here it serves as an editing aid.

**Revision.** A value that identifies a file’s contents when the editor reads or saves it.

**Sidecar.** A companion file or directory that stores application data separately from the author’s prose.
