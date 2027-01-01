# Product roadmap

The [original review](code-review.md) records the ideas. The [implementation report](implementation.md) covers the first release. This list tracks follow-up work and acceptance criteria. The first three items are the priority sequence for curriculum authors. The [sidebar prototype](sidebar-prototype.md) records a design that was set aside, with two document maps to bring back.

## Implemented priorities

The [Trace guide](user-guide.md#number-labs-and-assessments) explains how to try all three.

1. **Curriculum structure.** Give labs and exercises their own counters inside each lesson. Preserve topic numbers when an activity moves. Show the purpose of assessments in the editor, outline and publications. Respect manual headings and custom levels.
2. **Learner simulation.** Walk the material in chapter order. At any point, show what a learner has encountered, practiced and been asked to demonstrate. Distinguish assumed prior knowledge from a prerequisite taught later. Surface possible misconceptions and a specific question to test each assumption.
3. **Curriculum-wide change tracking.** Compare the current project with a saved checkpoint. Trace changes to concepts, learning outcomes, examples and assessments through dependent sections, including across chapters. Distinguish direct edits from potential consequences. Let the author inspect the text before accepting a new checkpoint.

## Nine ideas from the vision

| Idea | Current foundation | Next milestone |
|---|---|---|
| Curriculum knowledge graph | Reading graph, learning outcome links, cross-chapter change tracking | Review inferred dependencies, preview a revised teaching order and draft prerequisite refreshers. |
| Living evidence map | Claim, citation, source and figure relationships | Trace a changed table cell to numerical claims and conclusions. Offer individually reviewable corrections. |
| Expert reviewers | Role-specific reports and exact wording groups | Compare paraphrases, separate genuine disagreement from emphasis, and preserve dissent in a reconciled recommendation. |
| Audience simulator | Novice reviewer and step-by-step Learner walkthrough | Compare two profiles at the same lesson and persist prior concepts across sessions. |
| Personal style | Editable rules and suggestion history | Learn teaching conventions from repeated choices, show supporting decisions and allow exceptions by course. |
| Reverse outlining | Paragraph-level reviewer | Compare actual instruction against section intent and learning outcomes in a side-by-side outline. |
| Reading-level heatmaps | Sentence length and concept references | Show unfamiliar concept density, prerequisite depth and abrupt increases in cognitive demand. |
| Reproducible diagrams | Figure sources, instructions and version history | Queue affected figures for regeneration with a before-and-after preview. |
| Computational documents | Variables, units and derived calculations | Add parameter controls, live charts and recalculated exercise answer keys. |

Keep each new suggestion inspectable and reversible. A passage mentioning a concept establishes exposure only. Learner performance requires evidence from actual learners.

## Implemented React Flow views

The [graph guide](user-guide.md#explore-connections) covers the Reading graph and four additional views. Each diagram focuses on a selection and shows up to four connections at once.

1. **Changes** — Select a changed definition or calculation. Show affected passages one connection at a time, label each reason, and let the author open the passage. Labels identify term matches, requirements, outcome links and indirect effects.
2. **Outcomes** — Select a single outcome in the matrix. Trace teaching, practice, formative and summative evidence. Show missing stages and links awaiting review.
3. **Learner** — Start at a lab or assessment. Trace prerequisites back to their introductions and flag terms first defined after this point. Reflect the learner’s prior concepts.
4. **Variables** — Follow an input one formula at a time to the lines that use it, including computed values inside charts. Experiments derives answer keys from formulas.

## Integrated writing workspace

The [workspace](user-guide.md#the-writing-workspace) connects writing, exploration, review and publication to the same editor selection. The composer supports questions, drafts, edits, merges and scoped reviews. The margin combines local relationships with saved review results. Trace and Evidence map remain available for detailed inspection.

Queue decisions synchronize through the local server. Unique unchanged findings can follow moved passages. Project scope supports questions, reviews and multi-file revision proposals. The direct Combine command operates within one manuscript.

## Authoring tools · December 29, 2026

All ten tools below have working implementations. The [guide](user-guide.md#authoring-and-teaching-tools) describes access, scope and persistence. The original Revisions action edits one manuscript, with a separate plan for projects. Experiments supports unit-aware formulas and an isolated JavaScript lab. The LMS export targets IMS content packaging. Live model quality and compatibility with specific LMS installations remain to be evaluated.

| Order | Deliverable | Acceptance |
|---|---|---|
| 1 | Coordinated revisions | Preview a plan, rationale and individual edits across sections. Accept selected edits with stale text protection and history. |
| 2 | Editorial memory | Review learned preferences. Edit, disable or scope instructions globally, per project and per manuscript. |
| 3 | Manuscript debugger | Locate broken assumptions, outcome gaps, formulas and timing problems. Inspect consequences and choose a repair. |
| 4 | Curriculum canvas | Move lessons between units. Preview order, teaching time, prerequisites and dependencies before applying. Generate and revise units. |
| 5 | Materials | Create labs, assessments, rubrics, slides, instructor guides, student handouts and question banks. Track source changes. |
| 6 | Editions | Derive instructor, student, self-paced, accelerated, accessible and LMS publications from shared material. |
| 7 | Experiments | Vary inputs. Recalculate charts, timelines, examples and answers. Check outputs in an isolated runner. |
| 8 | Learner profiles | Persist profiles, attempt tasks at a stopping point and compare simulated answers without later lesson content. |
| 9 | Knowledge atlas | Follow concepts across the library, compare definitions and discover reusable examples. |
| 10 | Review room | Collect independent critiques, exchange responses, invite author challenges and record agreement and dissent. |

## December 30 update

The milestones below supersede earlier scope notes. See the [authoring guide](user-guide.md#authoring-and-teaching-tools) and [privacy workflow](user-guide.md#private-curriculum-planning-and-cloud-approval).

- Every tab starts locally. Trust a named loopback model after verifying its deployment. Ordinary cloud prompts and web queries require explicit access and per-request consent. A separate unit workflow takes private learning outcomes to a local model and releases one reviewed pair of headings to a web-enabled Claude session.
- Canvas adds persistent heading IDs. Debug supports confirming inferred prerequisites, drafting refreshers, inspecting load and comparing instruction with intent. Profiles can carry prior attempts into later lessons.
- Project revisions support selective multi-file changes, reusable marked sections, backlink inspection, stale-file checks, history and reversal. Changes matches numerical table values and lists affected tracked figures. Materials can refresh individual resources with a diff.
- Review decisions synchronize through local sidecars. Memory can infer conventions from accepted edits. Debate supports direct follow-ups and semantic grouping by the moderator.
- Materials exports PowerPoint, starter files and parameterized QTI question banks. Experiments runs bounded JavaScript tests. LMS packages bundle local raster images.

Further verification requires real provider responses, instructor assessment of pedagogy, accessibility testing with assistive technology and import testing in the target LMS. Names and word matches remain heuristics. Keep human approval for every external release and proposed manuscript change.

## Concept navigation

The [Connections walkthrough](user-guide.md#follow-a-concept-across-documents) covers the writing desk, directed concept and passage graphs, and multi-step impact analysis. Connections uses document and heading boundaries, with the configured curriculum levels available as scopes.

Graph views available from the writing desk

1. **Outcomes** — Show how one assessment supports multiple learning outcomes and which outcomes have no evidence.
2. **Changes** — Follow a revision through dependent lessons, examples and assessments. Show converging paths to avoid counting a passage twice.
3. **Reading** — Show the prerequisite sequence across the ordered documents in a project. Let authors inspect each step without leaving the sidebar.

## Writing desk migration · December 30, 2026

The [writing desk](user-guide.md#the-writing-desk) is the default. The conversation stays beside the manuscript. The author can ask a question, work directly on a passage, or inspect a connection without choosing a reviewer or opening a dashboard first. Each assistant proposal should show the change before approval. Keep the local and cloud controls conspicuous.

### Checkpoints

| Git reference | What it preserves |
|---|---|
| [baseline/codex-handoff](https://github.com/nurkkala/amanuensis/tree/baseline/codex-handoff) | The code at handoff on December 29, before the original review and implementation |
| [baseline/writing-desk-redesign](https://github.com/nurkkala/amanuensis/tree/baseline/writing-desk-redesign) | The final classic workspace immediately before the interface migration |
| [8cb6728](https://github.com/nurkkala/amanuensis/commit/8cb6728) | The working hybrid prototype using the live editor and model services |

### What to evaluate while writing

- Does the single contextual observation help at the right moment? Underlines, selected-passage notes and important concerns in the conversation use existing review records. Background model activity still respects the author's watcher and privacy settings.
- Can an author predict what a request will do from the target and preview? Common English requests use local rules. Other wording falls back to conversation. Check requests that could mean either adding or replacing text.
- Can a writer follow a term, evidence or learning outcome through a directed graph and return to the same conversation? Preserve React Flow for dependencies and relationships where arrows help.
- Can an author trust the assistant with private material? Verify the actual model exchange in Behind the scenes and exercise cancellation before approving any external request.
- Which specialist tools still require too much navigation? In particular, review the older publishing, coordinated revision and teaching material workflows before removing them.

## Writing desk follow-up · December 30, 2026

- **Learning outcomes** replaces Course overview. Keep the table of contents for navigation. Show confirmed support for one outcome and identify gaps. Expand the graph or follow passages in a list. Center section jumps and use a temporary yellow highlight.
- The desk recognizes common follow-up edits and verifies the saved target before requesting a preview. Merging uses an explicit passage picker. Individual changes are selectable for separable edits within one range. Applied requests appear in conversation history.
- The desk can surface late prerequisites and differing definitions. Dismissals persist. Repeated short wording changes contribute to reviewable editorial preferences. Resume reopens the most recent thread.
- Assessment coverage, learning pathways and change impact are available through conversation or task search. Dependencies are possible effects for review. Teaching and assessment links require confirmation.
- Test longer conversations, additional providers, screen readers and target LMS imports. Review the quality of teaching suggestions with instructors before treating the curriculum tools as validated.

## Fourteen writing desk additions

These are available on the writing desk. Enter the phrases in quotes in **Ask Amanuensis**. The [user guide](user-guide.md#the-writing-desk) covers the controls. The [Theory of Operation](thop/README.md) explains how each tool uses the manuscript.

| # | Capability | Try it |
|---|---|---|
| 1 | Session continuity | Edit an explanation, reopen the document and look for **Last visit**. |
| 2 | Proactive editing | Compare a specific disagreement or missing prerequisite in the current passage. |
| 3 | Coordinated revisions | Ask to move an example into a lesson and update the affected exercises. Refine the proposed plan. |
| 4 | Teaching conventions | Review a recurring edit and choose whether to save a rule. |
| 5 | Cognitive load heatmap | “Concept load” shows the terms still awaiting practice. |
| 6 | Curriculum debugger | “Curriculum debugger” checks cycles, unused concepts, evidence and order. |
| 7 | What-if planning | “What-if planning” lets you drag a lesson and inspect the resulting warnings. |
| 8 | Student simulation | “Simulate this lab” previews the student reading and asks a model to attempt the task. |
| 9 | Assessment quality | “Assessment quality” compares reasoning, content and criteria. |
| 10 | Live calculations | “Live calculations” recalculates linked lines, chart values and the answer key. |
| 11 | Contradictions | “Contradictions” compares local wording and offers a model review with checked quotations. |
| 12 | Evidence propagation | “Evidence propagation” traces numerical changes and possible conclusions since a checkpoint. |
| 13 | Manuscript history | “Replay history” follows a section or phrase across saved versions. |
| 14 | Editorial roundtable | “Editorial roundtable” convenes reviewers, lets one question another and records your decision. |

Start with [the five course checks](user-guide.md#test-a-lesson-before-teaching-it) on a copy of Relational Database Design. A useful next evaluation is to compare the findings with what actual learners do in the lab.

## Passage-based discovery

- [x] Offer one observation and a short set of actions chosen from the passage, with a local check for dense introductions and pending practice.
- [x] Make the complete directory browsable by question, category and writing mode.
- [x] Route common questions locally and show the interpretation before submission.
- [x] Explain analyses in place and collapse familiar introductions.
- [x] Link tools, self-paced tours and the illustrated manual in both directions, with an optional return to live work.
- [x] Offer occasional browser-local tips with dismissal and an off switch.
- [x] Check the shared catalog for searchable questions, guide headings and playable demonstrations.

## Guided tour coverage

The [guide](user-guide.md#help-and-guided-tours) describes manual steps and optional autoplay. Each new workflow needs a scene that explains the author's problem before the first action, a preview of each next action and a result the author can interpret. Extend an existing tour when that explains the feature better than another menu entry. Track outstanding topics here.

| Group | Available tours | Writing desk additions covered above |
|---|---|---|
| Start here | Build your first course, Find your way around the desk, Revise a passage and inspect the reply, Pick up where you left off, Inspect a cloud request safely | 1, 2 |
| Writing and revision | Follow a concept to its definition, Review a teaching convention, Coordinate edits across sections, Compare conflicting statements, Replay a passage across drafts | 3, 4, 11, 13 |
| Curriculum | Trace a learning outcome, Try a different lesson order, Spot a jump in concept load, Check preparation before a lab, Try a lab as a beginner, Check assessment quality, Investigate a course warning | 5–9 |
| Advanced | Recalculate the course timetable, Follow a changed number through the text, Convene an editorial roundtable | 10, 12, 14 |
| Quick tours | 34 demonstrations, including combining passages, private planning, assessment coverage, evidence, revisions across drafts and export | [Tool catalog](../src/lib/capabilities.ts) |

The first course begins with an empty library. Later examples use a practice copy of the database course. The following topics remain in the training backlog.

- [ ] Write a non-curriculum document from a blank page, using a technical note with a claim, a table and a conclusion.
- [ ] Combine two passages, refine the result, accept one change and undo it.
- [ ] Take a private unit from local planning to a reviewed headings-only research request, then write from checked sources.
- [ ] Follow a citation into the library, verify a claim and review an annotation.
- [ ] Compare learner profiles and trace prerequisites back to an earlier lesson.
- [ ] Compare branches, prepare a project revision and recover a saved version.
- [ ] Update a figure and compare its old and new sources.
- [ ] Prepare student and instructor materials, check numbering in Preview and review publication options.

When a tour changes meaning or order, increase its version in [the catalog](../src/training/catalog.ts). Run the [browser tests](../e2e/tours.pw.ts) against the built app. They enumerate the catalog, verify the introductory scene and each highlighted step, and check that the practice frame issues no requests to the application API.

## Question-driven writing desk

The writing desk replaces the older interface throughout. The [user guide](user-guide.md#ask-about-a-passage) walks through the curator’s lab. The [Theory of Operation](thop/README.md#how-the-desk-investigates-a-question) describes what the local checks and model can read.

| Step | Implemented behavior | Verification |
|---|---|---|
| 1 | Route recognized questions and [contextual follow-ups](../src/lib/recheck.test.ts) locally. Show the action before submission. | [Catalog and question routing](../src/lib/capabilities.test.ts) |
| 2 | Resolve a passage, curriculum section or manuscript. Offer project context explicitly. | [Scope and project review](../e2e/workspace.pw.ts) |
| 3 | Show a finding, supporting passages and a next step for writing, readiness, connections, alignment, evidence and impact. | [Local checks](../src/lib/investigations.test.ts) and [desk workflows](../e2e/writingDesk.pw.ts) |
| 4 | Use earlier teaching, practice, pending concept load and confirmed outcome links to recommend the next preparation step. Separate declarations from inferences. | [Curator’s lab and reading order](../src/lib/investigations.test.ts) |
| 5 | Connect definitions, use, prerequisites and impact to the text through navigable graphs. | [Connections and library navigation](../e2e/atlas.pw.ts) |
| 6 | Connect analysis to a passage and keep individual review decisions accessible. | [Findings and decisions](../e2e/workspace.pw.ts) and [individual suggestions](../e2e/reviewSteps.pw.ts) |
| 7 | Let the author choose available results and cap model reads per question. Keep up to three exchanges for follow-ups. Record calls and results and require fresh approval per outbound request. | [Read limits](../server/investigate.test.ts) and [privacy boundaries](../server/privacy.test.ts) |
| 8 | Preview a rewrite or warm-up at the original target. The author decides whether to edit, apply or discard. | [Exercise insertion and anchored edits](../e2e/investigation.pw.ts) |
| 9 | Recheck all six investigations after editing or undo. Compare gaps and changes to individual links against the opening state. | [Recheck scenarios](../e2e/investigation.pw.ts) |
| 10 | Retire Classic and keep the remaining workflows, guide and tours accessible from one desk. | [Retired links](../e2e/writingDesk.pw.ts) and [every guided tour](../e2e/tours.pw.ts) |

Automated model tests use scripted responses. Instructors still need to judge whether matched exercises actually prepare students for a task.
