# Amanuensis code review

Original review, December 29, 2026. This records the findings before implementation. Links point to the working tree, so line numbers may move. See [implementation progress](implementation.md) for subsequent work.

Amanuensis is an unusually ambitious and well-engineered writing application. The Markdown preservation, citation checking, document history, figure generation, and integration of multiple AI backends are particularly impressive.

The biggest opportunity is making Amanuensis exceptionally trustworthy. Someone writing a textbook, research paper, or engineering specification should feel completely comfortable entrusting months of work to it.

The review covered the editor, client, server, shared libraries, export pipeline, and tests. It included targeted experiments against temporary documents.

| Check | Result |
|---|---|
| TypeScript and production build | Passed |
| Automated tests | 766 passed across 41 files |
| TypeScript/TSX codebase | ~41,300 lines |
| Main JavaScript bundle | 2.60 MB, 852 KB compressed |
| Application code modified during review | None |

## 1. Bugs to fix first

These issues were reproduced independently despite the existing test suite passing.

### Unsaved edits can disappear

[Saving](../src/lib/saving.ts#L252) · [Document synchronization](../src/lib/docsync.ts#L143)

The following sequence used the real editor and simulated save conflicts.

1. Edit document A.
2. Encounter a save conflict.
3. Switch to document B.
4. Reopen document A.
5. The unsaved draft exists in browser storage, but recovery isn't offered.
6. Another save removes the draft entirely.

The culprit is this filter.

```ts
draftsFor(id).filter((d) => d.session !== session)
```

It excludes drafts belonging to the current browser session, even after the original document has been closed.

**Highest priority.** Preserve unresolved drafts independently of the current editing session. Delete them only after confirming their contents were saved or explicitly discarded.

### Export can silently omit paragraphs

[Export front matter](../server/export/frontmatter.ts#L7) · [Editor front matter](../src/lib/frontmatter.ts#L20)

Consider this perfectly reasonable Markdown.

```markdown
---

Opening paragraph.

---

Rest of document.
```

The editor correctly treats those delimiters as horizontal rules. The HTML exporter interprets everything between them as YAML metadata. In an actual HTML export the opening paragraph disappeared, and there were **no warnings**.

Share one front-matter boundary parser across the editor, document listing, history, and export pipeline. Keep the export metadata allowlist separate.

### Fact-checking can present invented evidence

[Research tasks](../server/tasks.ts#L115)

```ts
if (!hits.length)
  return sources.filter((s) => /^https?:\/\//.test(s.url));
```

When a local model's search returns no evidence, this accepts any HTTP URL the model produces. An invented URL and quotation supplied through a mock local backend with search disabled both survived validation. This undermines one of the product's most valuable promises.

- Drop web sources when no web evidence was retrieved.
- Preserve independently verified library sources.
- Verify quotations against retrieved excerpts.
- Distinguish model knowledge from externally verified evidence in the interface.

### Charts can misrepresent scientific measurements

[Chart number parsing](../shared/chart/table.ts#L155)

The input `5 V ± 200 mV` returned `{ value: 5, error: 200, unit: "V" }`. That produces error bars **1,000 times too large**. The date `2025-01-00` was accepted as January 1.

Validate both measurement units independently, convert compatible units or reject mismatches, and validate all date components before accepting a date. For an application aimed at scientific and engineering writers, numeric fidelity deserves its own dedicated regression suite.

### Deleted documents can leave stale library results

[Library cache](../server/library/store.ts#L92) · [Trash handling](../server/docs.ts#L183)

1. Create a document and attach a searchable text file.
2. Search its library.
3. Trash the document.
4. Create another document with the same title.
5. Search again.

The new document had zero attached files and still returned a search result from the deleted document. The in-memory search index is keyed by reusable document IDs.

Invalidate indexes and cancel extraction jobs when trashing or restoring documents. Longer term, give documents permanent unique identities independent of their filenames.

### Some existing Markdown files cannot be opened

[Document listing](../server/docs.ts#L54) · [Document ID validation](../server/docs.ts#L20)

A temporary `My Notes.md` appeared in the document list but failed to open with `Invalid document id`. This affects spaces, Unicode filenames, and other common naming conventions. Support ordinary Markdown filenames through a validated filename mapping while preserving existing filesystem safety checks.

## 2. Additional correctness improvements

These emerged from code inspection and merit regression tests.

| Issue | Location | Recommendation |
|---|---|---|
| Closing an editor can discard a draft after a conflict response | [saving.ts:232](../src/lib/saving.ts#L232) | Check result.ok before dropping the draft. |
| A late research response can add sources to a different document | [amanuensis.ts:405](../src/lib/amanuensis.ts#L405) | Capture document identity and cancel obsolete requests. |
| Accepting a rewrite can overwrite newer edits inside its original selection | [amanuensis.ts:612](../src/lib/amanuensis.ts#L612) | Compare current selection contents with the original before replacing. |
| Notes and chat use last-write-wins storage across tabs | [doc-state.ts](../server/doc-state.ts) | Add revision checking or merge records using stable IDs. |
| Testing an existing backend can send its masked key | [Settings.tsx:68](../src/components/Settings.tsx#L68) | Resolve unchanged credentials server-side for the saved backend and endpoint. |
| A prematurely ended AI stream can appear successful | [api.ts](../src/lib/api.ts) | Require the explicit done event before declaring completion. |
| Clearing Activity can allow running entries to reappear | [trace.ts](../server/trace.ts) | Track a clear generation and ignore updates from earlier generations. |

## 3. Performance

### Stop rereading every document after every save

[Sidebar](../src/components/Sidebar.tsx#L19) · [Document listing](../server/docs.ts#L54)

The sidebar refreshes the entire document list after saves. The server synchronously reads every Markdown file, parses its metadata twice, and counts its words. A benchmark with 500 synthetic documents containing 5,000 words each took 81 ms for the initial listing and 72–73 ms for subsequent listings.

That work blocks the Node event loop and will increase with larger libraries. Introduce a metadata cache using the file-stamp approach already implemented in currentRev(). Update one cached record after a save.

### Reduce the initial application bundle

The production build generates a 2.60 MB main JavaScript chunk. Mermaid is already dynamically imported. Apply the same approach to Figure Studio, Export dialog, Usage dashboard, reference importers, Settings, advanced document checks, and the Markdown source editor. Establish a compressed bundle budget and track it in CI.

### Make Activity streaming cheaper

[Server traces](../server/trace.ts) · [Client traces](../src/lib/trace.ts)

Activity retains up to 400 exchanges. While a model is streaming, the server repeatedly sends the entire growing trace entry, including prompts and accumulated output.

- Send initial metadata once.
- Stream incremental text updates.
- Load full historical exchanges on demand.
- Set a total memory budget in addition to an entry-count limit.

This becomes particularly valuable when reviewing long textbooks.

### Reduce work on every keystroke

[EditorPane](../src/components/EditorPane.tsx#L142)

Every editor update renumbers citations and recalculates word counts. For book-length manuscripts, profile and incrementally update word counts, citation numbering, cross-references, heading indexes, repeated-passage detection, and figure freshness. Move heavier document-wide analysis into a Web Worker where practical.

## 4. Code clarity and architecture

### Keep the existing technology choices

React, Tiptap, ProseMirror, TypeScript, Zod, Express, Pandoc, and plain Markdown are sensible choices. There is no compelling reason for a framework migration. The architecture would benefit most from clearer ownership of state and smaller modules.

### Break up the largest files by responsibility

| File | Lines | Suggested separation |
|---|---:|---|
| [Markdown manager](../src/editor/markdown/manager.ts) | 873 | Parsing, source preservation, block conversion |
| [Amanuensis](../src/lib/amanuensis.ts) | 787 | Watcher, research, rewrites, suggestion actions |
| [Check rules](../src/lib/checks/rules.ts) | 765 | Typography, terminology, references, consistency |
| [Figure editor](../src/editor/figure.ts) | 685 | Rendering, interaction, editing, serialization |
| [Editor pane](../src/components/EditorPane.tsx) | 684 | Editor lifecycle, document header, proposals, toolbars |
| [Outline tab](../src/components/OutlineTab.tsx) | 657 | Tree, planning, restructuring, operations |
| [Assistant](../src/components/Assistant.tsx) | 649 | Chat, research, review, suggestions |
| [Figure Studio](../src/components/FigureStudio.tsx) | 629 | Workflow, preview, generation, revision |

### Introduce a document session

This is the main architectural recommendation. Document-related state is distributed across global stores, module-level variables, editor references, asynchronous requests, and timers. Give each open document a session that owns those resources.

```ts
interface DocumentSession {
  id: string;
  editor: Editor;
  sync: DocSync;
  watcher: Watcher;
  requests: AbortController;
  dispose(): Promise<void>;
}
```

Closing a document would cancel outstanding AI work, flush its state, and release resources in one predictable operation. This would address several correctness issues at once.

### Strengthen the API boundaries

Extend the existing shared Zod schemas to every API request and response. Some handlers accept loosely typed bodies, perform casts, or coerce arbitrary inputs with String(). Consolidate HTTP helpers into one typed client with consistent error handling, cancellation, and response validation.

### Add automated engineering guardrails

The existing 766 tests are a significant strength. Add Playwright integration tests, property-based Markdown round-trip tests, realistic multi-tab editing tests, large-document performance benchmarks, ESLint with React Hooks rules, Prettier or equivalent formatting, and continuous integration covering builds, tests, and representative exports.

Stricter TypeScript checks produced only two additional diagnostics, in annotations.ts and outline.ts.

## 5. Ideas to make Amanuensis more awesome-r

### A living evidence map

Build a persistent relationship between claims, citations, evidence, and the passages they support.

```text
Claim
  Parallel execution reduces runtime by 42%.
    │
    ├── Table 3                 ✓ Matches
    ├── Smith et al. (2025)     ✓ Supports
    ├── Benchmark report p. 14  ⚠ Different hardware
    └── Figure 7                ⚠ Outdated
```

When a claim changes, show which supporting evidence needs another look. Amanuensis already has much of the underlying machinery. This could become its signature feature.

### Computational documents

Let technical writers define quantities that can be reused throughout documents.

```yaml
variables:
  serial_time: 120 ms
  parallel_time: 35 ms
  speedup: serial_time / parallel_time
```

Write `The measured speedup was {{speedup}}.` and render “The measured speedup was 3.43×.”

Change a measurement, and dependent prose, tables, equations, and figures update together. Add dimensional analysis and significant-figure handling for engineering documents.

### Multiple expert reviewers

| Reviewer | Responsibility |
|---|---|
| Technical expert | Accuracy and depth |
| Skeptic | Unsupported assumptions and counterexamples |
| Statistician | Experimental design and numerical reasoning |
| Educator | Prerequisites, conceptual progression and examples |
| Copy editor | Clarity, grammar and consistency |
| Accessibility reviewer | Readability, figures and alternative text |
| Peer reviewer | Publication readiness and likely objections |

Allow different backends to perform different roles. Consolidate overlapping findings and expose meaningful disagreements.

### Git-style branching for writing

Extend history into alternative versions of a document.

```text
Chapter 4 — Parallel Computing
├── Original
├── Undergraduate introduction
├── Graduate-level treatment
├── Condensed lecture notes
└── Revised after peer review
```

Support section-level comparisons, selective merging, and accepting individual changes. This would make experimentation with AI-generated revisions considerably more comfortable.

### A curriculum knowledge graph

Track concepts across an entire course or textbook.

```text
Processes
   ↓
Threads
   ↓
Synchronization
   ├── Mutual exclusion
   ├── Semaphores
   └── Deadlock
          ↓
      Parallel algorithms
```

Identify concepts used before introduction, missing prerequisites, inconsistent definitions across chapters, learning outcomes without assessments, assessments testing material never taught, and topics receiving disproportionate coverage. Generate prerequisite refreshers or suggest changes to chapter ordering.

### A publication readiness dashboard

Combine existing checks into an actionable preflight report.

| Category | Example status |
|---|---|
| Citations | 42 of 45 verified |
| Claims | 3 unsupported |
| Figures | 2 outdated |
| Cross-references | All resolved |
| Terminology | 4 inconsistencies |
| Equations | 1 dimensional mismatch |
| Accessibility | 2 missing descriptions |
| Export | Ready |

Click any item to navigate to the relevant passage. Make criteria configurable for a journal article, textbook chapter, technical specification, or creative manuscript.

### Other ideas worth exploring

- **Project-wide libraries.** Share references, PDFs, style guides, and terminology across related documents.
- **Argument visualization.** Display premises, supporting evidence, objections, and conclusions as a navigable graph.
- **A personal style model.** Learn from accepted and rejected suggestions, with inspectable rules the author can edit.
- **Reading-level heatmaps.** Highlight sections where complexity changes abruptly.
- **Reverse outlining.** Summarize what each paragraph actually accomplishes and compare that with the intended outline.
- **Reproducible diagrams.** Track the source selections, data, generation instructions, and subsequent revisions behind each figure.
- **Offline writing mode.** Explicitly disable all external communication while retaining local editing, deterministic checks, and local models.
- **An audience simulator.** Let a simulated novice ask questions about passages that assume too much knowledge.

## 6. Recommended roadmap

| Priority | Work | Relative effort |
|---|---|---|
| P0 | Fix draft recovery and export omissions | Small–medium |
| P0 | Fix evidence grounding and chart fidelity | Small–medium |
| P1 | Document session lifecycle and cache invalidation | Medium |
| P1 | Integration tests and continuous integration | Medium |
| P1 | Metadata caching and bundle splitting | Small–medium |
| P2 | Publication readiness dashboard | Medium |
| P2 | Living evidence map | Medium–large |
| P2 | Project-wide libraries | Medium |
| P3 | Curriculum knowledge graph | Large |
| P3 | Computational documents | Large |
| P3 | Document branching and merging | Large |

**Build toward a writing environment that understands the relationships between everything in a document.** Claims depend on evidence, figures depend on data, conclusions depend on arguments, and lessons depend on earlier concepts. Amanuensis already understands many of these pieces individually. Connecting them would make it remarkably distinctive.

The original review left application code and existing document edits untouched. It used automated tests and targeted reproductions. It did not exercise every UI interaction or run live paid or subscription-backed AI requests.
