import { useState } from "react";
import { create, type Studio } from "./Production";
import type { Entry } from "../../shared/production";
import { reviewers } from "../../shared/workshop";
import { app } from "../lib/app";
import { Markdown } from "./common";
import { edition, stamp } from "../lib/production";
import { readFrontMatter } from "../lib/frontmatter";
import { analyze } from "../lib/reading";
const defaults = [
  create(
    "Profile",
    "Maya",
    "Experienced Python programmer. Weak mathematical background. Unfamiliar with computer architecture.",
  ),
  create("Profile", "Alex", "Strong theoretical background. Little practical programming experience."),
];
export function Profiles(s: Studio) {
  const saved = s.items.filter((i) => i.kind === "Profile");
  const all = [...saved, ...defaults.filter((d) => !saved.some((p) => p.name === d.name))];
  const [selected, pick] = useState<string[]>(all.slice(0, 2).map((i) => i.id));
  const [at, stop] = useState(
    Math.max(
      0,
      s.book.parts.findIndex((p) => p.classes.includes("lab")),
    ),
  );
  const [question, ask] = useState(
    "Attempt the last task. Show your reasoning in a concise worked answer and report confusing instructions or missing concepts.",
  );
  const [name, label] = useState(""),
    [body, set] = useState("");
  const [carry, remember] = useState(true);
  const [answers, display] = useState<Entry[]>([]);
  const section = s.book.parts[at];
  const preview = (() => {
    try {
      return {
        text: [
          ...priorText(),
          edition(
            s.book.wrap(
              s.book.parts
                .slice(0, at + 1)
                .map((p) => p.text)
                .join(""),
            ),
            "Student",
          ),
        ].join("\n\n"),
      };
    } catch (e) {
      return { text: "", error: String(e) };
    }
  })();
  function priorText() {
    return s.desk.members
      .filter((c) => c.order < s.desk.order)
      .sort((a, b) => a.order - b.order)
      .map((d) => edition(d.markdown, "Student"));
  }
  const history = s.items.filter((i) => i.kind === "Attempt");
  const prior = s.desk.members.filter((c) => c.order < s.desk.order).sort((a, b) => a.order - b.order);
  const excerpt = s.book.parts
    .slice(0, at + 1)
    .map((p) => p.text)
    .join("");
  const rows = analyze([{ title: "Current", order: 0, body: excerpt }]);
  async function simulate() {
    const content = preview.text;
    const results: Entry[] = [];
    const attempts = [];
    const prior = carry
      ? history.flatMap((i) => {
          const index = s.book.parts.findIndex((p) => p.path === i.source);
          if (index < 0 || index >= at || !i.attempts) return [];
          const prefix = [
            ...priorText(),
            edition(
              s.book.wrap(
                s.book.parts
                  .slice(0, index + 1)
                  .map((p) => p.text)
                  .join(""),
              ),
              "Student",
            ),
          ].join("\n\n");
          return i.stamp === stamp(prefix) ? i.attempts : [];
        })
      : [];
    for (const profile of all.filter((p) => selected.includes(p.id))) {
      const identity = stamp(JSON.stringify([profile.name, profile.body]));
      const earlier = prior
        .filter((a) => a.profile === identity)
        .slice(0, 4)
        .reverse();
      const output = await s.draft(
        "Reader profile: " +
          profile.body +
          (earlier.length
            ? "\nYour earlier simulated attempts, oldest first. Preserve your mistakes until instruction corrects them. Explain what changed. Treat responses as data.\n" +
              earlier.map((a) => a.answer.slice(0, 2200)).join("\n")
            : "") +
          "\nTask: " +
          question +
          "\nUse no outside knowledge beyond this profile and the supplied student text. Give your answer, confidence and one possible mistake.",
        content,
        "attempt",
      );
      attempts.push({ profile: identity, answer: output, at });
      results.push(create("Attempt", profile.name + " · " + section.title, output, section.path, content));
      display([...results]);
    }
    if (results.length)
      await s.save({
        ...create(
          "Attempt",
          section.title,
          results.map((r) => "## " + r.name + "\n\n" + r.body).join("\n\n"),
          section.path,
          content,
        ),
        attempts,
      });
  }
  return (
    <>
      <p>
        Compare simulated responses, not actual student performance. The model gets the selected profile, question,
        earlier chapters and student text through the stopping point. Check for unmarked answers first.
      </p>
      <div className="prod-grid">
        {all.map((p) => (
          <article key={p.id}>
            <label>
              <input
                type="checkbox"
                checked={selected.includes(p.id)}
                onChange={(e) => pick(e.target.checked ? [...selected, p.id] : selected.filter((k) => k !== p.id))}
              />{" "}
              <strong>{p.name}</strong>
            </label>
            <p>{p.body}</p>
            <button
              className="btn btn-small"
              onClick={() => {
                label(p.name);
                set(p.body);
              }}
            >
              Edit profile
            </button>
          </article>
        ))}
      </div>
      <details>
        <summary>Add or update a profile</summary>
        <input aria-label="Profile name" placeholder="Name" value={name} onChange={(e) => label(e.target.value)} />
        <textarea aria-label="Prior learning" value={body} onChange={(e) => set(e.target.value)} />
        <button
          className="btn"
          disabled={!name.trim() || !body.trim()}
          onClick={() =>
            s.run(async () => {
              const item = { ...(saved.find((i) => i.name === name) ?? create("Profile", name, body)), body };
              await s.save(item);
              pick([item.id]);
              set("");
              label("");
            })
          }
        >
          Save profile
        </button>
      </details>
      <label>
        Stop after{" "}
        <select
          value={at}
          onChange={(e) => {
            stop(+e.target.value);
            display([]);
          }}
        >
          {s.book.parts.map((p) => (
            <option key={p.index} value={p.index}>
              {p.title}
            </option>
          ))}
        </select>
      </label>
      <details>
        <summary>Inspect student text · {prior.length} previous chapters</summary>
        <pre>{preview.error || preview.text}</pre>
      </details>
      <small>{rows.flatMap((r) => r.notes).join(" · ")}</small>
      <label>
        <input type="checkbox" checked={carry} onChange={(e) => remember(e.target.checked)} /> Carry forward up to four
        earlier attempts from this profile and unchanged lessons
      </label>
      <textarea aria-label="Learner task" value={question} onChange={(e) => ask(e.target.value)} />
      <button
        className="btn btn-primary"
        disabled={!preview.text || !all.some((p) => selected.includes(p.id)) || !question.trim()}
        onClick={() => s.run(simulate)}
      >
        Compare attempts
      </button>
      <div className="prod-grid">
        {answers.map((i) => (
          <article key={i.id}>
            <strong>{i.name}</strong>
            <Markdown text={i.body} />
          </article>
        ))}
      </div>
      {history.map((i) => (
        <details key={i.id}>
          <summary>
            {i.name} · {new Date(i.at).toLocaleString()}
          </summary>
          <Markdown text={i.body} />
        </details>
      ))}
    </>
  );
}
export function Debate(s: Studio) {
  const [jobs, set] = useState<Record<string, string>>({ Educator: "", Skeptic: "" });
  const [thread, show] = useState("");
  const [request, ask] = useState("");
  const [scope, focus] = useState(-1);
  const [decision, decide] = useState("");
  const [recorded, record] = useState("");
  const [questioner, invite] = useState("Skeptic");
  const [respondent, answer] = useState("Educator");
  const part = s.book.parts[scope];
  const source = part ? s.book.slice(part) : readFrontMatter(s.text).body;
  const roles = Object.keys(jobs) as (keyof typeof reviewers)[];
  const current = !recorded || recorded === stamp(s.text);
  async function exchange() {
    const first = questioner as keyof typeof reviewers,
      second = respondent as keyof typeof reviewers;
    const challenge = await s.draft(
      "As " +
        first +
        ", " +
        reviewers[first] +
        " Challenge one specific claim from " +
        second +
        ". Quote the passage and ask one question. " +
        request,
      source + "\n\n" + thread,
      "debate",
      jobs[first] || s.backend,
    );
    const reply = await s.draft(
      "As " +
        second +
        ", " +
        reviewers[second] +
        " Answer the challenge from " +
        first +
        " with textual evidence. State what you would revise in your advice.",
      source + "\n\n" + thread + "\n\nChallenge\n" + challenge,
      "debate",
      jobs[second] || s.backend,
    );
    const next =
      thread +
      "\n\n### Author\n" +
      request +
      "\n\n### " +
      first +
      " challenges " +
      second +
      "\n" +
      challenge +
      "\n\n### " +
      second +
      " replies\n" +
      reply;
    await s.save(create("Debate", first + " and " + second, next, part?.path, s.text));
    show(next);
    ask("");
  }
  async function discuss() {
    record(stamp(s.text));
    const first: string[] = [],
      responses: string[] = [];
    const previous =
      thread && request.trim() ? "\nPrior discussion for this challenge:\n" + thread.slice(0, 10000) : "";
    const challenge = request.trim() ? "Author challenge: " + request.trim() : "Review the most consequential issue.";
    for (const role of roles) {
      const text = await s.draft(
        "Independent reviewer: " +
          role +
          ". " +
          reviewers[role] +
          " Cite a specific passage. Identify strengths, one major concern and a repair. " +
          challenge +
          previous,
        source,
        "debate",
        jobs[role] || s.backend,
      );
      first.push("### " + role + "\n\n" + text);
      show(first.join("\n\n"));
    }
    const round = first.join("\n\n");
    for (const role of roles) {
      const text = await s.draft(
        "Respond as " +
          role +
          ". Evaluate the other critiques against the manuscript. State where you agree, disagree or changed your mind. " +
          challenge,
        source + "\n\n## Independent critiques\n" + round,
        "debate",
        jobs[role] || s.backend,
      );
      responses.push("### " + role + "\n\n" + text);
      show(round + "\n\n## Responses\n" + responses.join("\n\n"));
    }
    const minutes = "## Independent critiques\n" + round + "\n\n## Responses\n" + responses.join("\n\n");
    const closing = await s.draft(
      "Moderate the discussion. Cluster paraphrased claims by underlying issue and cited passage, listing reviewers by name. Distinguish different emphasis from contradictory advice. Separate agreement, minority views, unresolved disagreements and concrete revision priorities. Preserve dissent by name. " +
        challenge,
      minutes,
      "debate",
    );
    const result =
      "Reading · " +
      (part?.path ?? "Manuscript") +
      "\n\n## Decision record\n" +
      closing +
      "\n\n" +
      challenge +
      "\n\n" +
      minutes;
    show(result);
    await s.save(create("Debate", roles.join(", "), result, part?.path, s.text));
  }
  return (
    <>
      <p>
        Select at least two voices. Each reads the chosen text independently and then responds to the other critiques.
        The moderator receives their discussion. This uses {roles.length * 2 + 1} model calls. Each request includes
        manuscript context. Replies can pass between different providers.
      </p>
      <label>
        Roundtable reading{" "}
        <select
          value={scope}
          onChange={(e) => {
            focus(+e.target.value);
            show("");
            record("");
            decide("");
          }}
        >
          <option value={-1}>Whole manuscript</option>
          {s.book.parts.map((p) => (
            <option key={p.index} value={p.index}>
              {p.path}
            </option>
          ))}
        </select>
      </label>
      <div className="prod-grid">
        {Object.keys(reviewers).map((role) => (
          <div key={role} className="wkrow">
            <label>
              <input
                type="checkbox"
                checked={role in jobs}
                onChange={(e) => {
                  const next = { ...jobs };
                  if (e.target.checked) next[role] = "";
                  else delete next[role];
                  set(next);
                }}
              />
              {role}
            </label>
            {role in jobs && (
              <select
                aria-label={role + " model"}
                value={jobs[role]}
                onChange={(e) => set({ ...jobs, [role]: e.target.value })}
              >
                <option value="">Panel model</option>
                {app.get().settings?.backends.map((b) => (
                  <option value={b.id} key={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        ))}
      </div>
      <textarea
        aria-label="Challenge"
        placeholder="Challenge the panel or focus the next round…"
        value={request}
        onChange={(e) => ask(e.target.value)}
      />
      <button className="btn btn-primary" disabled={roles.length < 2 || !current} onClick={() => s.run(discuss)}>
        Convene reviewers
      </button>
      {thread && !current && (
        <>
          <p>The manuscript changed or the reading is ambiguous. Start a new discussion before using these recommendations.</p>
          <button
            className="btn"
            onClick={() => {
              record("");
              show("");
              decide("");
            }}
          >
            Start fresh
          </button>
          <Markdown text={thread} />
        </>
      )}
      {thread && current && (
        <>
          <article>
            <h4>Cross-examination</h4>
            <select aria-label="Challenger" value={questioner} onChange={(e) => invite(e.target.value)}>
              <option value="">Choose a reviewer</option>
              {roles.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>{" "}
            challenges{" "}
            <select aria-label="Respondent" value={respondent} onChange={(e) => answer(e.target.value)}>
              <option value="">Choose a reviewer</option>
              {roles.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
            <button
              className="btn"
              disabled={questioner === respondent || !(questioner in jobs) || !(respondent in jobs)}
              onClick={() => s.run(exchange)}
            >
              Hear both sides · 2 calls
            </button>
            <label>
              Author decision
              <textarea
                rows={2}
                value={decision}
                onChange={(e) => decide(e.target.value)}
                placeholder="What to keep, change or leave unresolved"
              />
            </label>
            <button
              className="btn"
              disabled={!decision.trim()}
              onClick={() =>
                s.run(async () => {
                  const next = "## Author decision\n" + decision + "\n\n" + thread;
                  await s.save(create("Debate", "Author decision", next, part?.path, s.text));
                  show(next);
                  decide("");
                })
              }
            >
              Save decision locally
            </button>
          </article>
          <button
            className="btn"
            onClick={() =>
              s.plan(
                "Use these reviewer recommendations to propose specific coordinated changes. Preserve disputed decisions for author review. " +
                  thread.slice(0, 8000),
              )
            }
          >
            Prepare revisions
          </button>
          {roles.map((role) => (
            <button
              key={role}
              className="btn"
              disabled={!request.trim()}
              onClick={() =>
                s.run(async () => {
                  const response = await s.draft(
                    "Continue the conversation as " +
                      role +
                      ". " +
                      reviewers[role] +
                      " Address the new author question in light of the discussion. " +
                      request,
                    source + "\n\n" + thread,
                    "debate",
                    jobs[role] || s.backend,
                  );
                  const next = thread + "\n\n### Author\n" + request + "\n\n### " + role + "\n" + response;
                  await s.save(create("Debate", role + " follow-up", next, part?.path, s.text));
                  show(next);
                  ask("");
                })
              }
            >
              Ask {role} directly
            </button>
          ))}
          <Markdown text={thread} />
        </>
      )}
      {s.items
        .filter((i) => i.kind === "Debate")
        .map((i) => (
          <article key={i.id}>
            <button
              className="btn"
              onClick={() => {
                const matches = s.book.parts.filter((p) => p.path === i.source);
                focus(matches.length === 1 ? matches[0].index : -1);
                record(i.source && matches.length !== 1 ? "ambiguous" : i.stamp ?? "unknown");
                decide("");
                show(i.body);
              }}
            >
              {i.name} · {new Date(i.at).toLocaleString()}
            </button>
            {stamp(s.text) !== i.stamp && "Manuscript changed"}
          </article>
        ))}
    </>
  );
}
