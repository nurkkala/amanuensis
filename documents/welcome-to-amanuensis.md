---
title: Welcome to Amanuensis
mode: technical
audience: A new user trying out the editor
references:
  - id: bipm-si
    type: webpage
    title: The International System of Units (SI) Brochure, 9th edition
    URL: https://www.bipm.org/en/publications/si-brochure
    accessed: 2026-12-27
---

Amanuensis is a writing desk with an expert reader at your elbow. You write; it reads along, and when you pause after a paragraph it leaves suggestions in the margin and underlines the text they concern. It also checks factual claims against the web and finds evidence that strengthens your argument.

## Writing

Type `/` at the start of a line, or after a space, to insert headings, lists, code, tables, equations and citations. Markdown shortcuts work as you'd expect: `##` and a space for a heading, `-` for a list, `>` for a quotation, three backticks for code.

Mathematics is typeset with KaTeX. Write inline math between dollar signs, like $E = mc^2$, or insert a display equation with `/equation`:

$$
\hat{f}(\xi) = \int_{-\infty}^{\infty} f(x)\, e^{-2\pi i x \xi}\, dx
$$

Click any formula to edit it. Code blocks are syntax-highlighted:

```python
def mean(xs: list[float]) -> float:
    return sum(xs) / len(xs)
```

Citations are written `[@key]` in the Markdown file and appear as numbers, like this one for the SI brochure [@bipm-si]. Choose **Cite** on any source found during fact-checking or research to add it to the references.

| Shortcut | Action                                 |
| -------- | -------------------------------------- |
| ⌘K       | Ask the Amanuensis to write or rewrite |
| ⌘J       | Continue writing from the cursor       |
| ⌘⇧↵      | Review the paragraph at the cursor     |
| ⌘⇧E      | Research the selection or paragraph    |
| ⌘⇧F      | Fact-check the selection               |
| ⌘.       | Focus mode                             |

## Working with the Amanuensis

Select some text to Improve, Check or Research it, or choose **Ask…** for anything else. Proposals appear in a card under the text; nothing changes until you accept.

Try it. The next paragraph has a few problems on purpose. Click into it, add a word at the end, and wait a moment:

In order to measure latency accurately, we utilize a very fast timer. The speed of light in a vacuum is exactly 300,000 km/s, so a signal crosses a 30 cm circuit board in about 1 nanosecond.

## Choosing a backend

Open Settings (⌘,) to choose which AI does each job. You can use the Claude API, the `claude` or `codex` command-line tools on your subscription, a local model on Ollama, or any OpenAI-compatible server such as oMLX or LM Studio. For example, a fast local model can watch while Claude handles research.
