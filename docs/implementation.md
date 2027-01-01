# Implementation notes

The [original review](code-review.md) records the pre-change findings. This file tracks the corresponding changes and remaining work.

## Reliability

| Finding | Change | Verification |
|---|---|---|
| Unsaved text hidden after switching documents | Each visit gets a new writer ID. Recovery reads every unresolved draft. A refused final save leaves the draft intact. Storage pressure no longer discards another manuscript’s draft. | A → B → A editor regression, synchronization tests |
| Opening paragraphs missing from export | Editor, history, server listing and export use the same front matter boundaries. Export still selects safe fields independently. | Real HTML export and generated front matter round trips |
| Unseen sources and quotations | Local research requires a retrieved URL. Excerpts are checked against the text given to the model. Source-free local checks are marked unverifiable. | Mock evidence tests including zero hits, invalid quote and exact punctuation |
| Invalid measurements and dates | Reject mismatched error units, overflow and invalid time components. Write both quantities in a common unit. | Chart regressions |
| Reused library index | Trash and restore invalidate the index and abort pending extraction jobs. | Trash and recreate with the same title |
| External Markdown names | Names outside the normal ID syntax get deterministic aliases. The file keeps its original name on disk and on restore when free. | Imported Unicode name with spaces and dots, save, trash and restore |
| Stale AI work | Abort document-bound requests on a switch. Re-read Markdown before accepting a rewrite. | Stale selection regression and existing rewrite tests |
| Two tabs writing notes | Serialize updates per visit, compare revisions on the server and retain conflicting copies beside the document. | Two browser tabs using the notes endpoint |
| Backend test uses masked secret | Restore the saved key only for matching ID, backend kind and endpoint. | Matching and changed endpoints |
| Incomplete streams | Require an explicit completion event. | Truncated response test |
| Cleared Activity reappears | Ignore late updates to removed exchanges. | Running trace regression and browser test |

## Evidence map

The [user guide](user-guide.md#evidence-map) describes the six views. React Flow loads on demand. Each graph focuses on one passage, source or section. The map derives relationships from the manuscript, saved notes, citation checks and figure records. It does not modify Markdown. No model request is required to open it.

The structure view follows actual headings and assessment labels. It does not infer prerequisite mastery or pedagogical coverage. The preflight view groups current findings. An empty list does not certify the document for publication. A citation check saved before reference fingerprints were added needs checking again.

## Performance and engineering

- The metadata cache checks file stamps before reading and parsing. On a local run with 500 files of 5,000 words each, warm listings took 2.1–2.8 ms, down from 72–73 ms. The cold listing took about 90 ms.
- The main compressed JavaScript chunk fell from about 852 kB to 820 kB. The evidence map is a separate chunk. Settings, Preview, Export, Figure Studio, Activity, Sources and Outline load when needed.
- Activity streams summaries to the list and loads the selected exchange on demand. Output streams as additions, with a final complete record. Finished history has a 32 MiB serialized size budget and a 400-entry limit. Running exchanges can exceed those limits.
- Citation numbering uses a reference index. Word counting and citation updates run after a short typing pause.
- Strict TypeScript checks, React Hooks lint, Prettier, generated tests, Playwright, a bundle budget and a GitHub Actions workflow are included. CI runs only once the workflow is pushed. Browser tests use temporary files, a dedicated port and the demo backend.

## Trace and publication tools

The [user guide](user-guide.md#specialist-tools) includes examples. The numbered roadmap in the original review now has an implementation at each priority.

| Area | Implementation | Boundaries |
|---|---|---|
| Computation | Shared arithmetic parser, dimensional checks, significant digits, editor decorations, live figures and expansion before Pandoc | Bounded unit vocabulary, floating-point arithmetic, no general-purpose code execution |
| Branches | Named sidecar drafts with revision checks and three-way line comparison, section selection, explicit overlap replacement and a history snapshot | Text branches share the library and assets. Large changes can collapse into one replacement. |
| Reviewers | Seven expert roles, novice questions and reverse outlining with per-role backend choice, consolidated issues and persistent reports | Grouping compares normalized wording. It can miss paraphrases. |
| Project library | Cross-chapter full-text search, source copying and reindexing, reference import and style-guide merging | Imports are snapshots. Project membership does not implicitly send other chapters to models. |
| Curriculum | Worker-based reading analysis, a React Flow concept graph, suggested refreshers, inconsistent definitions, sentence-length heatmap and the current chapter’s saved alignment | Uses explicit labels and term matching. Scores are heuristics. |
| Publication | Per-document profiles, configurable criteria, evidence, accessibility, formulas and export tooling | Profiles are browser-local. Tool availability cannot guarantee a successful export. |
| Arguments | Explicit discourse markers and cited passages within a heading in React Flow | No logical validity check |
| Notes | Inspect, merge and archive conflicting state copies with revision checks | Local IDs win. Detached annotations remain in the archive. |
| Identity | Hidden manifest follows same-filesystem renames via device, inode and birth timestamp and tracks atomic saves by name | Copy/delete moves, hard links and filesystems without stable birth times can lose continuity. |
| Offline | Separate production launch, loopback fetch policy, browser content policy, restricted model list and disabled remote downloads | External programs and manually opened links remain outside the app’s control. |

Existing style learning, editable rules and figure version history supply the personal style and diagram provenance features. Figure Studio retains source selections, data, generation requests and revisions. The evidence map connects tracked figures to their source material.

## Engineering and verification

- Extracted Markdown block alignment, measurement checks, finding helpers, figure sizing and preview, proposal presets, document header, research cards and outline planning. Document visits own a cancellation signal shared by API clients. Saves retain a separate queue so switching documents cannot cancel persistence.
- Added shared Zod contracts for document operations, history, notes, trash, Trace, paragraph and document reviews, fact checks, research and alignment. Consolidated JSON calls across checks, scholarship, library, export and figure generation. Specialized streaming, binary and conflict handling still have their own paths. Some legacy routes still rely on route-specific validation.
- Reused word counts, tokenization and figure labels for unchanged ProseMirror blocks. Project reading analysis runs in a worker. Citation numbering and some whole-document checks still traverse the document.
- Local verification included 809 Vitest tests, TypeScript, lint, a production build, the compressed bundle check, a 500-document benchmark and fourteen Playwright scenarios in offline mode. The ordinary server runs thirteen of those scenarios. Browser tests use isolated files, Demo and simulated model responses. Model quality and hosted services were not exercised.

## Learning outcome coverage

The [outcome map](user-guide.md#map-learning-outcomes) parses Markdown across project chapters. It separates word matches and current Research quotes from confirmed links. A link records the outcome wording, owning part, chapter IDs and order, audience, section path, learning stage and a fingerprint of the rendered section. Revision checking prevents concurrent updates from replacing another tab’s links. A rename, ambiguous match, edit or changed calculation can require another review. Links are section-level. A change within a section affects every link to that section. A check mark records an authoring decision and makes no claim about learner attainment.

The worked lesson uses three learning outcomes and twelve links to five distinct sections. A named History version predates the edit. A separate browser run on a copy verified all twelve links and exercised a dispatch-time change. Three formative links were flagged. Pandoc HTML export verified the 0.44 s and 2.27× results. The remaining course headings were left as outlines.

## Curriculum workflow

The editor and publication pipeline share activity counters scoped to the parent heading. The Learner walkthrough reuses outcome-link validation so reordered chapters and stale links cannot inflate the displayed coverage. Changes compares saved chapter snapshots and follows dependencies in both versions, including connections lost when a definition disappears. Checkpoint writes verify chapter state and the previous checkpoint revision. Tests cover cross-chapter dependencies, concurrent edits and the browser workflow. See the [Trace guide](user-guide.md#number-labs-and-assessments).

## Private curriculum workflow and December 30 delivery

[Guide and release screenshot](user-guide.md#private-curriculum-planning-and-cloud-approval) · [Current roadmap](roadmap.md#december-30-update)

### Information sent to a model

| Action | Application input | Release control |
|---|---|---|
| Plan private unit | Unit learning outcomes and fixed planner instructions | Named loopback model acknowledged in the current tab. No cloud fallback. |
| Research private topic | Two saved headings and fixed research instructions | A dedicated server route checks membership in the saved plan, repeated wording and blocked terms. The final prompt is checked again at the model boundary. Web-enabled Claude CLI requires a one-use approval. |
| Write and check exact phrasing | Excerpt and current editor text | The comparison runs in browser memory. No model call. |
| Ordinary model calls | Prompt, system instructions and context for the requested task | Local trust or an explicit external approval. Automatic watching stays local. |
| Public searches and scholarly requests | Query or requested URL | Separate external approval. Offline mode rejects these requests. |

Every approval belongs to one tab and the pending server operation. Cancellation, disconnection and timeout reject the operation. A second simultaneous request waits its turn and cannot reuse the first approval. The app does not control external tools after launch. In particular, a server listening on localhost can itself forward requests. Treat inference hosts, CLI configuration, browser extensions and local files as part of the trust boundary.

Private records and general records have separate API views and revision checks. They share the local document journal. Neither that journal nor Activity traces provide encrypted storage. General record downloads exclude private units. Back up the hidden document state with the same safeguards as the proprietary source.

### Authoring and engineering

- Project batches check project membership and compare every target with the proposed base before writing. They save chapter history, attempt rollback on failure and retain a reversible batch in the originating document's sidecar. Concurrent changes block reversal. Use History after abrupt machine or disk failures.
- Review decisions use per-document server state with a browser fallback. Stable heading IDs retain links to unchanged outcome text and section evidence within chapters. Duplicate and changed content still need review.
- Shared contracts validate chat, transform, composition, outline, note replies and coordinated rewrite requests. Standalone streaming and binary endpoints retain specialized response handlers.
- JavaScript labs use QuickJS WebAssembly in a worker with a time limit, memory limits and no host bindings. PowerPoint generation uses sandboxed Pandoc. LMS packages include local raster assets. QTI single-choice items are exported separately.
- Automated checks exercise a simulated local HTTP model and CLI, cancellation, restricted payloads, private note recovery, project edits and reversal, native slides, archive contents and learner attempts. Browser accessibility checks target the release warning and a sample LMS page. Provider research quality, assistive technology and specific LMS installations require separate evaluation.

December 30 local verification passed TypeScript, ESLint, build, 822 tests in 53 suites, 17 normal browser scenarios and all 18 offline browser scenarios. The normal run skips the offline-only check. The initial JavaScript measured 825,409 bytes compressed against an 870,000-byte limit. The 500-document benchmark completed successfully.
