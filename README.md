# Amanuensis

**Model privacy** — Tabs start in **Local only**. Confirm a named local model you control before private work. Claude and Codex are cloud services. See [private unit planning and one-time cloud approval](docs/user-guide.md#private-curriculum-planning-and-cloud-approval) to turn restricted learning outcomes into public research questions.

An AI-assisted writing desk for scientific, technical and engineering documents, and for creative work too. You write in a calm, typographically careful editor. **Amanuensis** reads along, and when you pause after a paragraph it:

- leaves **suggestions** for clarity, correctness, concision, terminology, structure and evidence. They appear underlined in the text and as cards in the margin, and each can be accepted with one click.
- spots **factual claims** and **checks them against the web**, then shows a verdict, the sources (each with a quote and its stance) and corrected wording.
- **researches** a passage on request, returning corroborating evidence, precise figures and counterpoints, with sentences you can drop in and sources you can cite.
- **rewrites, drafts and continues** text on request (Improve, Simplify, Formalize, Shorten, Expand, Add example, To LaTeX, To table, Continue writing, Ask…).
- **chats** about the whole document, with web search, and offers insertable passages.
- **reviews the whole document** structurally, as an expert reviewer in the field would.

It also:

- keeps a **library** of your own PDFs, specs and notes for each document, and cites them by page;
- finds papers, imports references (DOI, BibTeX, RIS, Zotero) and **checks each citation** against its source;
- **checks the whole document** for contradictions, inconsistent terms and broken references, and follows your **style guide**;
- numbers **figures, tables, and equations**, with cross-references;
- suggests and draws **diagrams, charts, and illustrations**, takes every chart value from your own data, and [tells you when the text behind a figure changes](docs/user-guide.md#when-the-text-changes);
- **exports** to Word, PDF, LaTeX and HTML in eight citation styles;
- changes only what you edit in your Markdown, and keeps a **history** of every document.

Open **Help → Guided tours → Start here → Build your first course** for a short, self-paced introduction on a blank page. **Help** also opens the illustrated [user guide](docs/user-guide.md) and [Theory of Operation](docs/thop/README.md) offline.

Start in the [writing desk](docs/user-guide.md#the-writing-desk). Ask a question with ⌘K, choose **Help → Browse all tools** (⌘⇧P) or follow live model calls with ⌘⌥B. [Ask about a passage](docs/user-guide.md#ask-about-a-passage) for a local check of writing, readiness, connections, alignment, evidence or impact. Use `npm run offline` for [offline writing](docs/user-guide.md#offline-writing).

Explore the [Evidence map](docs/user-guide.md#evidence-map) from the Write toolbar. See the [original code review](docs/code-review.md) and [implementation notes](docs/implementation.md) for the engineering roadmap.

[Theory of Operation](docs/thop/README.md) follows a passage through editing, saving, local analysis, model approval, and publication.

## Run it

```sh
npm install
npm run dev        # http://localhost:5173  (API server on :8787)
```

Exporting to anything but Markdown needs [Pandoc](https://pandoc.org/installing.html) 3.6.1 or newer. PDFs use Chrome, Edge, Chromium or Brave unless you have Typst, Tectonic, XeLaTeX or WeasyPrint.

For a single-process build: `npm run build && npm start`, then open http://127.0.0.1:8787.

## Choosing an AI backend

Open **Settings** (⌘,) to assign backends. Automatic watching needs Demo or a trusted local model. External prompts require approval.

| Job | What it does |
| --- | --- |
| Watcher | Reviews each paragraph as you pause. It runs often, so a fast or local model works well. |
| Researcher | Fact-checks claims and finds evidence on the web. |
| Writer | Rewrites, drafts, chats and reviews the whole document. |
| Figures | Draws and changes diagrams and illustrations, and designs charts. Uses the Writer's backend unless you choose another. |

| Backend | Notes |
| --- | --- |
| **Claude Code CLI** | Runs `claude -p` as a subprocess, so requests use your Claude subscription. Searches the web with Claude Code's WebSearch and WebFetch tools. This is the default. |
| **Codex CLI** | Runs `codex exec` (read-only sandbox, ephemeral), so requests use your ChatGPT subscription. Searches the web with `--search`. |
| **Ollama** | Local models at `http://localhost:11434`. JSON output is constrained to the schema with Ollama's `format`. |
| **Local server** | oMLX (`http://localhost:8000/v1`), LM Studio, vLLM, llama.cpp server and similar, using their OpenAI-compatible endpoint. Uses `json_schema` response format when the server supports it. Only localhost and LAN addresses are accepted. |
| **Demo** | Canned responses, for trying the interface without any AI. |

**Subscriptions and local models only.** There is no pay-per-token API backend. Before launching `claude` or `codex`, the server removes `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_PROFILE`, `OPENAI_API_KEY` and `CODEX_API_KEY` from their environment, so they always use the subscription they're logged in with. The local-server backend refuses any address that isn't on this machine or the local network.

Ollama and local servers can't browse, so for them Amanuensis does the research itself. The model plans the search queries, Amanuensis searches and reads the top pages, and the model judges the claim using only those excerpts. Sources it never saw are dropped. Search providers: Wikipedia (no key needed), SearXNG (self-hosted), Brave Search and Tavily.

Settings are stored in `data/settings.json`, which is git-ignored and only readable by you. Keys (such as a local oMLX server's key, or a Brave or Tavily search key) are masked whenever they are sent to the browser.

## Tokens, cost and limits

The status bar shows how much of each subscription is used and today's tokens; clicking it opens a dashboard by day, model and kind of work. Claude Code sends its limits with each answer. Codex is asked through `codex app-server`, which uses no allowance. Subscription work also shows what it would have cost at API prices: Claude Code's own figure, or the list prices in `server/prices.ts` for Codex (update them there when OpenAI changes them). Counts are appended to `data/usage.jsonl`, with no prompts, answers or document names.

## Activity

Open the **Activity** tab of the right-hand panel (⌘⌥B) to watch every exchange between Amanuensis and its models and tools as it happens. Exchanges are grouped by what you did (a paragraph review, a fact-check, a rewrite). Each one shows:

- the exact command line (`claude -p …`, `codex exec …`) or HTTP request,
- the system prompt, the prompt sent on stdin, and the JSON Schema the answer must match,
- the raw output, verbatim, streaming in while the model works,
- the validated result, stderr, exit code, duration, and token usage; for `claude`, the API-price cost it reports (your subscription is billed, not that).

Web searches and page reads that Amanuensis does itself for local models appear too. Activity keeps up to 400 exchanges in memory, with a 32 MiB budget for finished records. Clear empties it.

## Documents

Try [Relational Database Design](examples/relational-design/README.md), the canonical sample course. In the document sidebar, **New sample course** opens an editable copy and **SQLite kit** downloads the student materials. [Take the guided tour](docs/user-guide.md#try-the-sample-course).

Documents are Markdown files in `./documents` (set `AMANUENSIS_DOCS` to use another folder). Each has YAML front matter holding the title, the kind of writing, the audience, style notes and a CSL-style `references` list. Math is written `$…$` and `$$…$$`, and citations are Pandoc-style `[@key]`, so the files work directly with Pandoc as well as with **Export**:

```sh
pandoc doc.md --citeproc -o doc.docx
```

Images are in `documents/assets/`. History, notes, chat and each document's library are in `documents/.amanuensis/`. Deleting a document moves all of it to `documents/.trash`, and **Trash** in the document list restores it.

## Keys

| | |
| --- | --- |
| `/` | Blocks, equations, tables, citations, and Amanuensis |
| ⌘K | Ask Amanuensis to write or rewrite |
| ⌘J | Continue writing |
| ⌘⇧↵ | Review the paragraph at the cursor |
| ⌘⇧E | Research the selection or paragraph |
| ⌘⇧F | Fact-check the selection |
| ⌘S | Save now (it also autosaves) |
| ⌘. | Focus mode |
| ⌘\ | Show or hide documents |
| ⌘⌥B | Activity |

## Tests

```sh
npm test           # vitest
npm run typecheck
npm run lint
npm run test:e2e   # production build, isolated demo server and Chrome
npm run test:e2e:fast  # the same tests in four groups at once
npm run benchmark  # 500 synthetic manuscripts
```

## How it's built

- `src/`: React and Tiptap (ProseMirror). `editor/annotations.ts` keeps suggestions anchored to the text as you edit. `editor/textmap.ts` maps the model's verbatim quotes back to document positions. `lib/amanuensis.ts` is the watcher: it decides when a paragraph has settled, reviews it, cancels reviews of text that has since changed, and queues fact-checks.
- `server/`: Express. `backends/` holds one adapter per backend behind a common interface: `generateJson` (schema-validated) and `streamText`. `tasks.ts` builds review, fact-check, research, transform and chat on top of them. `research/` holds search and page reading for local models.
- `shared/schemas.ts`: zod schemas used on both sides. Each converts to a strict JSON Schema that every backend accepts (`claude --json-schema`, `codex --output-schema`, Ollama's `format`, and the `json_schema` response format).
- `src/editor/markdown/`: reads and writes Pandoc Markdown, keeping the original source of every block you haven't changed.
- `server/`, by feature: `library/` (attached files), `scholar/` (Crossref, OpenAlex, PubMed, arXiv, Zotero, citation checks), `export/` (Pandoc and PDF engines), `history.ts` and `doc-state.ts` (versions, notes and chat), `local-only.ts` and `net-guard.ts` (request checks).
- `src/lib/checks/`: the whole-document checks that need no AI.

The [authoring and teaching tools](docs/user-guide.md#authoring-and-teaching-tools) cover coordinated revisions, learner profiles, experiments, publications and backups. See the [product roadmap](docs/roadmap.md) for curriculum priorities and the nine follow-up ideas.

## License

[MIT](LICENSE)
