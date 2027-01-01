# Amanuensis user guide

Amanuensis is a writing desk with an expert reader beside you. As you write, it reads along, suggests improvements, checks facts against the web, finds supporting evidence, and drafts or rewrites text when you ask. It is built for scientific, technical, engineering and training material, and it works for creative writing too.

The editor and document store run on your machine. **Claude and Codex send prompts to cloud services**, even when launched from a local command line. Web lookups also share queries externally. Before using confidential material, verify that your model runs entirely under your control, disable background research and use offline mode. The AI comes from subscriptions you already have (the `claude` and `codex` command-line tools) or from local models (Ollama, oMLX and similar). There is no pay-per-token API.

[Private curriculum planning and cloud approval](#private-curriculum-planning-and-cloud-approval)

**[Watch a guided tour](#help-and-guided-tours)** · **[Start with the writing desk](#the-writing-desk)** · [Test a lesson](#test-a-lesson-before-teaching-it) · [New tools](roadmap.md#fourteen-writing-desk-additions) · [Inspect model activity](#activity) · [Theory of Operation](thop/README.md)

Use the [writing desk](#the-writing-desk) for all documents. Start with a question or choose **Help → Browse all tools** (⌘⇧P). Older links open the same desk.

**Contents**

1. [Getting started](#getting-started)
2. [Documents](#documents)
3. [Saving, history and trash](#saving-history-and-trash)
4. [Writing in the editor](#writing-in-the-editor)
5. [Figures, tables and equations](#figures-tables-and-equations)
6. [Your Markdown stays yours](#your-markdown-stays-yours)
7. [While you write](#while-you-write)
8. [Asking for help](#asking-for-help)
9. [Outlining](#outlining)
10. [Checking the whole document](#checking-the-whole-document)
11. [Your style guide](#your-style-guide)
12. [Kinds of writing](#kinds-of-writing)
13. [Curriculum tools](#curriculum-tools)
14. [Research](#research), [Evidence map](#evidence-map), [Specialist tools](#specialist-tools) and [Offline writing](#offline-writing)
15. [Your library](#your-library)
16. [References and citations](#references-and-citations)
17. [Chat](#chat)
18. [Previewing](#previewing)
19. [Exporting](#exporting)
20. [Activity](#activity)
21. [Tokens, cost and limits](#tokens-cost-and-limits)
22. [Settings and AI backends](#settings-and-ai-backends)
23. [Keyboard shortcuts](#keyboard-shortcuts)
24. [Files and Pandoc](#files-and-pandoc)
25. [Troubleshooting](#troubleshooting)

---

## Getting started

From the project folder:

```sh
npm install      # first time only
npm run dev
```

Then open **http://localhost:5173**. Stop it with Ctrl-C.

By default every AI job runs on the `claude` command-line tool, using your Claude subscription, so make sure you're logged in to it (`claude` in a terminal, then `/login` if asked). To use something else, see [Settings and AI backends](#settings-and-ai-backends).

## Help and guided tours

Open **Help** in the top bar. **User guide** and **Theory of Operation** open as illustrated HTML inside the app. Use the section list to jump within a book. On narrow screens use the section picker. Choose the other book in the header to switch. Both books and their illustrations work offline. Links to GitHub, source files and other websites need a connection.

Choose **Help → Guided tours**. With an empty library, **Take a guided tour** opens the same menu. You can also search for “guided tours” in **Browse all tools**.

Start with **Build your first course**. It opens an empty practice library and builds *Light and Shadow*, a five-minute experiment with a lamp and a paper star. The other tours use a temporary copy of *Relational Database Design*. Choose **Start here**, **Writing and revision**, **Curriculum**, **Advanced** or **Quick tours**. Search reaches every group.

**Quick tours** demonstrate one question at a time. Each begins with a situation, shows where the tool lives and highlights the control to use. To see a demonstration while reading this guide in the app, expand **Watch a demonstration** under a heading. You can also choose **Watch** beside a question in **Browse all tools**.

After **Finish**, choose **Try this on my document** to open the corresponding tool for your own writing. This choice appears when a compatible manuscript is open in Write on the writing desk. A tour opened from an existing tool can return you there. Drafting and revision shortcuts prepare an editable request. You still choose whether to send it.

To try the first tour’s steps in your own library, choose **New document**, enter a title and choose **Curriculum → Course**. Leave the description blank and select **Create**. In Write, type `/unit` on a blank line, choose **Unit heading** and enter the title. Press Enter and repeat with `/lesson` and **Lesson heading**. The desk adds the numbers. Below the lesson, write “Learning outcomes” followed by a bulleted list. Add an activity that lets students demonstrate the outcome.

![The practice desk recognizes a learning outcome beneath the first lesson in Light and Shadow.](images/first-course.png)

| If you want to… | Start with |
|---|---|
| Find a phrase without searching the sidebar | **Find and select a phrase in Write** |
| Review a passage, locate a note and confirm a claim | **Review a passage before making edits** |
| Follow the checks behind a response | **See how an answer is built** |
| Get a rewrite without duplicating text | **Revise a passage and inspect the reply** |
| Check what a model would receive | **Inspect a cloud request safely** |
| Find where a lesson first explains a key | **Follow a concept to its definition** |
| See whether students practice what you assess | **Trace a learning outcome** |
| Reorder lessons and see which prerequisites break | **Try a different lesson order** |
| Check the effects of changed evidence | **Follow a changed number through the text** |

Every tour opens with a short scenario and waits for you. **Up next** tells you what the desk will do. Choose **Next** to watch it perform that action. The gold frame identifies what to look at and the caption explains why it matters. Use **Back** to revisit a step. Select **Finish** after the last step.

Choose **End tour** in the upper right or press **Escape** at any time to return to your desk. You can resume from the last step you saw. **All tours** takes you back to the tour menu.

For hands-free playback, choose **Autoplay**. You can change the speed or **Pause** to return to manual steps. Switching tabs pauses autoplay.

A tour can show a simulated reply, an earlier draft, or a deliberate mistake. It cannot grant real model access. The tour discards the practice desk when you leave. Your real desk stays open underneath.

Progress belongs to this browser at this app address. Anyone sharing the same browser profile sees the same progress. **Resume** returns to an unfinished step. **Restart** begins again. Completing the last step marks a tour **Seen**, and you can replay it. **Updated** means the tour has changed since you watched it. Clearing site data removes that record.

## The writing desk

![The toolbar starts with Contents, Back, Forward and the view tabs. Local only is at the right edge.](images/writing-toolbar.png)

The toolbar groups **Contents**, **Back**, **Forward** and the three writing views on the left. The next controls are **Find**, **History** and **Export**, followed by **Focus mode** and the **Amanuensis panel**. The gear opens Settings. The circled question mark opens Help, where you can find both manuals, tours and the tool directory. The button at the right shows your model access policy. The toolbar wraps when space is tight.

### Retrace your steps

Jump from Contents to a lab, then follow a heading citation to its definition. Click **Back** in the main toolbar to return to the lab. **Forward** takes you to the definition again. Hover over either arrow to see the destination. Following a new link after going back clears Forward. A gray arrow means there is no stop in that direction. Finish the current revision to re-enable navigation.

The arrows also follow changes between Write, Markdown and Preview, and visits to sidebar tools. Find adds a stop when you choose **Select match**. Typing and scrolling leave the trail alone. Your edits stay in place, and revisiting a tool never resubmits a question. For earlier versions of the manuscript, open **History**.

Live Flow, Connections, learning outcomes, course pathways and the evidence map have their own arrows. Use those to retrace choices inside the open map. Closing the map ends that trail. The workspace trail lasts until you reload or switch documents.

### Start with the passage

Start in **How can I help?** at the top of the sidebar. Press **⌘K** to focus it. Choose a passage under the prompt. That one selector sets the text for your question, **Review now** and the notes shown on the writing desk. A revision shortcut uses the same choice. For example, change **This paragraph** to **This section** to see its notes and prepare a section revision. Selecting the scope alone sends nothing.

**Editorial notes** opens all annotations. The number beside it is the manuscript total. On the desk, the arrows step through the notes in your chosen passage, one at a time. Click the note count above a card to collapse it and reach the contextual suggestions below. The header buttons open **Live flow** and **Behind the scenes** on demand.

**In this passage** follows the cursor. Choosing a lesson or unit shows that heading instead. The pill beside it matches the heading in Write. Click the pill to center the heading and flash it yellow, even if another section has the same title. Use **Back** to return to your reading position.

Put the cursor in a lesson in *Relational Database Design*. Look for **Am I introducing too much at once?** in the right panel. Choose it to open **Concept load**. From a lesson heading, the heatmap starts at the teaching passage with the highest estimated load in that lesson. From a topic it stays on the topic. Select a dark tile, check the new terms, and decide whether one of them deserves a worked example. If the desk has already flagged a cluster of new terms, choose **Explore concept load** in that observation.

Move to a lab. Start with **Are my students ready for this lab?** Move to an assessment to check whether it measures the intended outcome. Select a few words to work on just that selection. A blank page offers drafting and outlining.

The desk shows at most one observation and two or three starting points. **Dismiss** clears the observation. If the desk is quiet, it may occasionally offer a tool you haven’t used. Choose **Show me an example** to watch it on a practice copy. Turn off **Occasional tool tips** at the bottom of **Browse all tools** to stop these suggestions. Passage observations remain available.

### Navigate with Contents

Click the **Contents** icon at the top left or press **⌘\\**. The drawer opens over the page. Search for a heading or words from a passage. Choose a result to close the drawer and jump to the highlighted heading. **Esc** or a click outside closes the drawer without moving your cursor.

Each heading in Contents carries the same pill as in Write. Blue marks the document structure, green marks practice, amber marks assessments, and purple marks instructor material. Gray marks named sections such as Prologue. Click the pill or title to jump to the heading.

The location at the bottom left of Write follows the cursor. For example, **U2 L2 Lab 1** means the first lab in Unit 2, Lesson 2. Click the location to toggle Contents. Choose **Documents** inside Contents to create or switch manuscripts.

When reorganizing a document, choose **Pin contents** beside Documents. The outline stays open as a resizable column while you jump between sections. Drag a heading above or below another heading at the same depth to move it with its subsections. Undo with ⌘Z.

This browser remembers the pin. Closing the column hides it for this session. Choose **Unpin contents** to return to a drawer that starts closed. Narrow windows always use the drawer and restore your pin when you widen the window.

### Find text in Write

Click the **magnifying glass** in the toolbar or press **⌘F**. Select a short phrase first to search for it immediately. Find searches the open manuscript, including headings, table cells and code examples. It skips sidebar answers and hidden heading attributes.

Try “primary key” in the sample course. Yellow highlights show all matches. The orange highlight and the location below the filters identify the current one. Use **Match case**, **Whole words** or **Headings only** to narrow the search. **Enter** or **⌘G** moves forward. Hold **Shift** to go back. The arrows wrap around the manuscript.

Choose **Select match** to work on those words in Write or ask about them in the sidebar. **Esc** closes Find without changing the selection. Markdown has its own find and replace.

### Ask about a passage

Put the cursor in a passage and press ⌘K. Look below the question before pressing Enter. **Open locally** identifies a question the desk can answer using your files. Other wording can start a model conversation. Use **Browse all tools** if you want to pick a check directly.

| What you want to know | Try asking | What to inspect |
|---|---|---|
| Writing | Is this easy to read? | Sentences of 30 words or more. Length alone cannot tell you whether a sentence is clear. |
| Readiness | Are my students ready for this lab? | Earlier definitions and exercises, new terms awaiting practice and the lesson’s outcomes. |
| Connections | Where do I introduce primary keys? | Follow a definition or use to the text. **Explore impact and other documents** widens the search. |
| Alignment | Are these learning outcomes covered? | Confirmed teaching, practice, formative assessment and summative assessment links. |
| Evidence | What supports this passage? | Saved claims and citations. A link alone does not verify a claim. |
| Impact | What depends on this lesson? | Other passages that use the lesson’s terms or rely on its confirmed links. **Change impact** compares against a saved checkpoint. |

When a reply names a heading in the open manuscript, look for its **location pill**. For example, ask “Where do I introduce primary keys?” in *Relational Database Design*. The pill beside **Put candidate keys on trial** reads **U1 · L1 · Topic 2**, just as it does in Write. Click the pill to center the heading and briefly highlight it in yellow. In saved conversations the numbers follow the current outline. A repeated title on its own has no pill because it could point to more than one passage.

Keep the check open and ask a short follow-up in the same box. Look for **Follow up locally**. Try “Why?”, “What’s still missing?” or “What should I do next?” Click in another paragraph and press ⌘K to keep asking about the original check. In Connections, “Where else is it used?” follows the current term. “What about foreign key?” switches to that term if it appears in the index. Free-form questions outside these patterns can still go to the writer model. Check the label before sending.

In *Relational Database Design*, search Contents for **Test the curator’s proposals** and open that lab in Lesson 2.2, *A work can travel*. The gallery curator chooses prints for exhibitions. In this lab, students check whether the proposed placements obey the database rules. Click **Are my students ready for this lab?** in the sidebar. This shortcut stays visible when you select text inside the lab. You can also type “Are students ready for this?” and look for **Open locally · Lab readiness** before sending. This checks what the course has taught and given students a chance to practice. It cannot measure individual mastery. The task has no explicit prerequisites. Expand **How did you check?** for the terms and their origins. The desk looks back to **From a line to a table** for clues. Expand **Supporting passages** to see where *associative table* came from. **Show connections** draws the links. Dashed lines mark inferences. A text match can miss practice described in different words or count a passing mention. Read the exercise before deciding what students need.

Ask “Where did they practice that?” and then “What about concept load?” If four or more relevant terms still await practice, the desk suggests splitting the task. Use this rule of thumb to decide where to look more closely. **Inspect outcome links** helps when the task has no confirmed practice link, a link needs review or the associated learning outcome has no confirmed earlier teaching. Check the record before adding new material.

Try writing a warm-up immediately before the lab. Give its heading the Exercise role and mention the term in the instructions. The check updates while it is open. **Preview an exercise before this task** asks the writer model to draft one using the task and surrounding context. Inspect or edit the proposal, then choose **Insert draft** or **Discard**. After insertion or undo, compare the cleared, new and remaining items. If a heading moved or changed and the passage is unavailable, select it again. **Try as a beginner** opens the separate simulation setup.

All six checks compare your edits with the findings at the time you opened the check. Ask “What changed?” to see the details. Writing, readiness and alignment track gaps. Alignment counts each missing stage separately. Connections, evidence and impact show removed and new links, even when the total stays the same. Rewording can replace one match with another. Undo compares against the same starting point. Opening another check, changing the task or term, or choosing **Include project chapters** starts a fresh comparison.

#### See how an answer is built

Click the **Live flow** branching icon beside Amanuensis. It remembers whether you left it open in this browser. Try it on *Test the curator’s proposals*.

1. Type “Are my students ready for this lab?” Look for **Open locally · Lab readiness** before you send. Dashed arrows preview the route. You can change the question first.
2. Send it and choose **Expand**. In **This request**, click **Question interpretation** to see how the desk picked the tool. Click **Lab readiness** to see its purpose. Six findings feed a single local answer.
3. Click **Earlier practice**. Compare **Defined** and **Practiced** for *associative table*. Select the term to open its connections, or click a location pill to jump to the cited passage. **No match** is a reason to look more closely. An exercise may use different words.
4. Choose **All capabilities** and click **Earlier practice** in the middle column. Follow a dashed arrow to **Explore connections**. The inspector explains the tool. Select **Open** to use it, or stay in the map and explore. You can also open the relevant guide section or tour.
5. Choose **Overview** to see every tool available for this document grouped by purpose. Choose a tool, then one of its findings or topics to highlight related tools. Use the search field or a category to narrow the view. The return arrow beside the current tool brings its connections back into focus.
6. Return to **This request**. For a second opinion, click the optional model step and **Review model access and findings**. You can exclude results, change the question or stop there. **Ask about findings** starts the request.

![The curator lab check connects the question to six local findings. The inspector compares definitions and earlier practice for each term.](images/live-flow-request.png)

**Reading the graph.** Match the colored edge of each box to the legend or select the box to read its type in the inspector. Teal identifies tools, blue identifies local analysis, orange marks content and green marks results. Purple identifies a model step. Black and yellow stripes mark external exchanges. Gray marks shared topics in the capability map. Solid arrows follow a recorded path. Dashed arrows show suggestions or relationships, including tools you could open. **Concept load** can appear twice. The blue finding counts terms relevant to this task. The teal tool opens a wider view of pacing across the course.

![The overview highlights tools related to earlier practice across the Understand and Teach categories.](images/live-flow-capabilities.png)

**Which local model would answer?** In **All capabilities**, select **Explore connections**. The wand means AI is optional. **Configured model** shows the default writer and whether this tab has confirmation. Select **Local AI** in the legend to find tools configured for a local model. The map includes tools awaiting confirmation. Model overrides can change the destination of an individual call. **This request** shows the recorded destination for each exchange.

Expand **Technical details** to see how the app looks up definitions and collects uses and requirements. The graph runs on your computer. **Ask about findings** lets the writer request one of the offered results at a time. You can review the material before asking.

**Use the legend in both directions.** Click a card to underline its color and icon in the legend. In **All capabilities**, the underline also identifies configured model destinations. Click a color or icon to highlight every matching card. The count includes any repeated cards, such as the tool shown above the overview and in its category. You can inspect another card while the group stays highlighted. Click the same legend button again or choose **Clear selection** to reset. The graph leaves your text selection alone.

**Which steps use AI?** Hover over the icon at the right of a card or select the card to see its meaning. Choose **Show AI involvement**. In **This request**, the highlighted calls show where a model participated. The count covers the exchanges still available in this diagram. The same switch in **All capabilities** highlights tools with AI actions, even if you have never used them.

| Icon | What it means |
| --- | --- |
| **Gear · Local code** | The app handles this step locally. The lab readiness check and all six findings work this way. |
| **Wand · Optional AI** | The tool has a separate AI action. For example, you can ask a model about the local findings. |
| **Solid sparkle · AI task** | The main action, such as generating a revision, uses a model when you request it. |
| **Globe with star · AI & web** | The tool offers model actions and external research. Select it to see which actions use each. |
| **Chip · Local AI** | A call to a model on a local endpoint you confirmed you control. |
| **Cloud · Cloud AI** | A call treated as external under the app’s model access rules. This includes external command-line providers. |
| **Globe · Web lookup** | An external lookup or page read. A search of your own library shows a gear. |
| **Flask · Demo** | A simulated response. No LLM ran. |

Click a recorded call to see the provider and model. Expand **Inputs and output** to read the recorded input and reply, including the server origin for HTTP models. This can reveal private manuscript text on screen. Built-in web access means the provider can look things up. The app can only draw individual web requests it observes.

**Following a model.** The compact display follows the latest exchange. Expand to see the local findings above the model calls. **Requested** means the model asked for that result. **Not requested** means it was offered and the model finished without asking for it. **Excluded** means you withheld that result for this question. These labels apply to the latest round. The same text may occur in another result. Click **Latest** to jump to the end. Select a call and **Inspect exchange** to see the recorded inputs and outputs in **Behind the scenes**. **Back** returns to the desk.

The graph shows the latest check or tracked request for this document visit. Ask “Where did they practice?” to narrow the local graph to one finding. **Conversation → Local model** with **1 model call** means the writer model answered directly. **Start order** means steps may overlap. **Read sequence** shows the order of requests for findings. Live flow shows recorded activity and local routing rules. It has no access to a model’s private reasoning. Opening and browsing the graph makes no model request.

For a guided example, open **Help → Guided tours → Writing and revision → See how an answer is built**.

#### Ask a model for a second opinion

If you see **Local model access required**, choose **Review model access** directly below the closed section. Choose **I control this model** only if you control the named server and know it runs offline without forwarding prompts. Select **Done** to return to the open question. Confirming access sends nothing. You can keep using the local checks without granting access.

1. Under **Ask a model about these findings**, open **Review available material**. Inspect the focus and every checked result. Uncheck anything the model should not receive. Read the text even when you exclude learning outcome coverage. Other results may quote the same material. Keep proprietary outcomes under local control.
2. **Maximum reads per question** limits how many different results the model may request. The default allows all checked results. Choose **Ask about findings** to send the question. The first call includes the question, focus and available result names. Each later call adds one requested result and retains the earlier ones. The model can finish early. Check the destination and outgoing preview every time. **Stop reading** cancels the investigation.
3. Use **Ask follow-up** inside this panel to include up to three recent exchanges, with up to 4,000 characters from each answer. **Start fresh** leaves those exchanges out. Changing the offered results or the findings clears the panel’s earlier answers. **Behind the scenes** shows the actual requests and reads. You decide whether to change the manuscript.

Try **Help → Guided tours → Curriculum → Check preparation before a lab** to practice the local questions and inspect the model controls without sending anything.

For a saved list of decisions, open **Review findings**. **Request a review** lets you choose a reader and either the current manuscript or all project chapters. Choose **Get suggestions** to send that scope to the writer model. Filter by status and source, open one finding, and decide whether to inspect, resolve, defer or dismiss it.

### Browse all tools

With a manuscript open in Write, choose **Help → Browse all tools** or press ⌘⇧P. Finish or discard any pending proposal first. Choose **Write** for drafting and combining passages, **Improve** for reviews, **Understand** for connections, **Verify** for evidence, **Organize** for structure or **Publish** for the final copy. Courses also offer **Teach** for pacing and practice, and **Assess** for learning outcome alignment. Search works across categories.

Choose **View as map** to open the full overview directly. Each registered tool appears once in the category columns. The selected tool also appears above its connections. A course has 51 tools. Other manuscripts have 39 because the 12 course-only tools are hidden. Individual actions such as **Compare definitions** live inside their tool. Select **Terms across documents** to read about that example. **View as list** restores your previous category and search.

![The Teach category offers questions, with links to demonstrations and the guide.](images/browse-teach.png)

Each question has a tool name and an access label. **Local code** runs on your system. **Local code · optional AI** identifies tools with a separate model action. **Model on request** marks tools whose main action uses a model. Tools with external research mention web or cloud access. Opening a tool never grants permission to send text. Use **Guide** for the relevant section of this book. Inside an analysis, expand the question for an explanation, **Show me how** and **User guide**. After three visits the explanation starts collapsed.

You can also type “Is this lesson too dense?” or “Where might a student get overwhelmed?” in the assistant. When the label reads **Open locally · Concept load**, Enter opens the heatmap. Check the label before sending other wording. If you want a discussion, try “Please explain how to spread these terms over two lessons.”

### Work through a manuscript review

Choose **Review manuscript** from **Help → Browse all tools → Improve**, check **Whole manuscript** and send your request. The reply is advice. Your draft stays as written.

1. Under the reply, choose **Work through suggestions**. For a saved review, open **Conversation history**, expand the conversation and choose **Continue conversation**. You can use the original reply without requesting another review.
2. Choose a suggestion. **Where** shows the heading and the quoted words. **Show in manuscript** centers and highlights the passage in Write. **What** describes the problem and **Why** explains its effect on the reader. You can change the **Suggested action** before asking for a revision.
3. If the quote is missing, repeated, or no longer matches, the assistant waits for you. Choose a section or highlight the intended text and click **Use selection in Write**. A section includes its own text and excludes its heading, purpose note and subsections. You can also override a match under **Choose a different passage**. Moving the cursor alone never chooses a target.
4. Choose **Discuss** to ask a question or **Preview revision** to compare wording. **Dismiss** sets the suggestion aside. If you edit the manuscript yourself, choose **Mark done**. **Reopen** brings a suggestion back. These decisions stay with the saved reply. Undoing a text edit leaves that record intact.
5. If several sections must change together, choose **Plan changes across sections**. Check what will be included before requesting the plan.

Expand **Passage to revise** for long selections. Tables, lists and emphasis are preserved. In a course, standalone **Requires** and **Prerequisites** lines appear separately and remain part of the revision request. Images appear as text labels. Older reviews may lack quotes or explanations. You can still choose the passage yourself.

The review does not make the whole manuscript the automatic target for “Apply that suggestion.” Outside this workflow, **Revise paragraph** uses the paragraph at the cursor. **Revise section** includes its subsections. Always check the passage selector before sending.

### Ask for a change

**Revise paragraph** prepares a request. Review the wording and passage before pressing Enter or clicking the up arrow. If you see **Nothing sent**, choose **Review model access**. Confirm **I control this model** only if you know the named server runs offline under your control. Choose **Done**. Your request and passage are still there. Press Enter to send when ready. Reloading clears the confirmation. Local searches and graphs work without it.

**Write** in the center. Select a phrase for **Ask**, **Revise** or **Evidence**. Select a whole section by clicking its numbered badge. **Document details** below the title opens the writing mode, purpose, audience and style notes.

**Amanuensis** stays beside the manuscript. Press ⌘K and write a request. The label below the box shows how the desk interpreted it. Check the passage selector before sending. Use Shift-Enter for another line.

Select words in Write, then click in the prompt box. The highlight stays visible while you type or use sidebar controls. Check that the passage selector says **Selection**. Click elsewhere in the manuscript to release the selection.

While the assistant writes, scroll up to reread an earlier paragraph. The reply continues to arrive without moving you. Choose **↓ Jump to latest** or scroll back to the bottom to follow it again.

| Try this | What happens |
|---|---|
| “Where do I introduce primary keys?” | A local graph connects the term to passages that define or use it. Follow a node to its section or choose **Expand**. |
| “What supports this claim?” | Inspect saved sources and existing checks for the passage. |
| “Rewrite this paragraph for a novice.” | Read each proposed change. Choose **Apply**, **Edit** or **Ignore**. |
| “Do what you just suggested.” | For a passage, review a replacement even if you moved the cursor. If the passage changed or the review covered the whole document, choose a target. |
| “Actually, combine those two lessons.” | Choose two or more lessons. **Preview merge** shows what will replace the first and remove the others. You can also combine paragraphs or sections. Intervening passages stay in place. |
| “Draft an exercise for this lesson.” | Inspect a proposed addition. **Insert draft** places it at the cursor. |
| “Would a learner know how to start this lab?” | Get an editorial answer. Ask follow-up questions in the same conversation. |

You can keep writing while a draft is prepared. It goes where you asked for it, even if text elsewhere has changed. If the paragraph it belongs beside has changed, Amanuensis asks you to choose a new insertion point and keeps the draft open.

When you return, **Last visit** can take you to your earlier passage or suggest a related lab or assessment after a lesson edit. The time updates as you write. Hover over it or focus it with Tab to see the exact local date, time and time zone. The bookmark stays in this browser. Dismiss it to keep writing. The desk checks for opposing statements and conflicting numbers locally. Compare the original words before deciding whether a difference matters.

Try “Move the explanation of candidate keys into Lesson 1 and update the affected exercises.” Review the request before choosing **Generate plan**. This includes the whole manuscript. **Refine this plan** sends the previous plan with the original manuscript and your follow-up. Choose **Apply** for each edit you want in the combined preview. Check both ends of a move before choosing **Save previewed changes**.

Two similar accepted choices can surface a suggested teaching convention. **Review convention** shows the supporting decisions and an editable rule. Choose a scope and **Save rule** to activate it. Opening or dismissing the suggestion leaves your instructions unchanged.

**Review manuscript** prepares a request for up to three improvements. Edit the question before sending. **New conversation** starts fresh. Once you have a conversation, the speech bubble at the top of the sidebar opens **Conversation history** for this manuscript. The clock in the main toolbar opens earlier drafts. Expand one and choose **Continue conversation**. Older messages remain available for reading. **Resume** reopens the most recent conversation. When the last question’s passage still matches, the editor returns to it.

A revision shows one change at a time. **Apply** immediately changes just the displayed passage. **Edit** lets you adjust the proposed wording and compare it again before you choose **Apply**. **Ignore** keeps the original. Use ⌘Z or Ctrl+Z to undo one applied edit at a time. A merge or a rewrite that needs to stay together appears as one change. You can ask for a different version before the first decision.

**Check related wording** offers a separate, whole-manuscript model request. If you accept a primary change, each related change comes up for its own decision. The conversation records applied requests. Short word substitutions can inform suggestions in **Editorial memory**. You choose which rules to save.

The desk can point out a prerequisite defined later or a term given different definitions. These observations come from the manuscript itself. Follow the link to compare the wording. **Dismiss** remembers your choice for that observation.

**What’s included?** explains what the model receives. Questions can include relevant library excerpts and up to three previous exchanges in the current conversation. Rewrites and drafts include nearby text and can include the latest reply. Document descriptions and outlines also travel with model requests. The web research checkbox applies to one question. Keep proprietary outcomes outside the manuscript in **Help → Browse all tools → Write → Plan a private unit**. See [private planning](#private-curriculum-planning-and-cloud-approval).

**Learning outcomes** at the foot of Contents opens the current lesson. Choose an outcome to see the passages that support it. The arrows from **Teaching** and **Practice** lead to the outcome. The arrows from the outcome lead to **Form** and **Sum** assessments. Numbers count confirmed links. A gap means there is no current confirmed link for that stage. The material may already exist.

Select a group to see its passages or choose **Expand graph** for individual titles. **List passages** gives a text alternative. Choose a passage to center the heading in Write and briefly highlight it in yellow. Material from other project documents opens as an excerpt. **Review links and gaps** opens the alignment matrix for the selected outcome.

Try these local requests beside your manuscript. Each graph uses the open text and saved project documents.

| Request | What to look for |
|---|---|
| “Show assessment coverage” | Choose one assessment to see every outcome it supports. Expand the list of outcomes without confirmed assessment links. |
| “Show learning pathway” | Choose a destination. Follow definitions in reading order. Dashed arrows mark mentions. Check terms that are defined late or have no definition. |
| “Show change impact” | Choose an edit since a saved checkpoint. Follow the arrows to dependent passages. A passage reached by several paths appears once in the list. |

To open a specialist tool directly, type “Open teaching materials”, “Open coordinated revisions”, “Open editorial memory”, “Open preflight” or “Open export”. Opening a tool leaves your manuscript unchanged.

Choose **Help → Browse all tools**. Search by words like “sources”, “changes”, “materials”, “project” or “preflight”. The pulse button in the sidebar opens **Behind the scenes** (⌘⌥B). Open it while a model is working to follow the response. Return to the conversation with **Back** or the same shortcut.

**To change the width of a column**, drag the line between it and the editor. Double-click the line to go back to the usual width. The widths are remembered in this browser.

The bar above the page starts with **Contents** and three document views, **Write**, [**Markdown**](#the-markdown-view) and [**Preview**](#previewing). On the right are [History](#history), [Export](#exporting), focus mode, [Settings](#settings-and-ai-backends) and the panel button.

The status bar at the bottom of Write shows your location, the word count, whether the document is saved, and whether Amanuensis is watching.

---

## Documents

**Documents → New document** asks for:

- a **title**;
- the **kind of writing**: Technical, Scientific, Engineering, Curriculum, Creative or General (see [Kinds of writing](#kinds-of-writing)); you can change it later;
- optionally, **what you're making**: its goal, audience and scope. If you fill this in, Amanuensis proposes an outline as soon as the document opens (see [Outlining](#outlining)).

Click a document in the list to open it. Documents save automatically, keep a history, and go to a trash you can restore from when you delete them: see [Saving, history and trash](#saving-history-and-trash).

Under the title, **Document details** opens three fields Amanuensis takes into account in everything it does:

- **Purpose**: what the document is for.
- **Audience**: who will read it.
- **Style notes**: anything special about this document's style. For rules you want everywhere, use [your style guide](#your-style-guide).

---

### Try the sample course

Open **Contents → Documents** and choose **New sample course** at the bottom of the list. Amanuensis opens an editable copy of [Relational Database Design](../examples/relational-design/README.md). The original stays in the repository. Choose the button again for a clean copy with a new name. Existing edits stay in the earlier copy.

1. In **Unit 1**, find **U1 L1 Lab 1** and decide which *Low Tide* to ship. **Form** marks a formative check and **Sum** marks a graded assessment.
2. Open **Learning outcomes → Expand graph**. Choose **Review links and gaps** for the full matrix. Each of the eight learning outcomes has links to two topics, an exercise, a lab and both assessments. Follow a link to the passage it supports.
3. In **Unit 2**, compare the conceptual diagram with the physical one. The gallery can now store a separate wall label for each appearance of a print.
4. Edit a lab, save and find “checkpoint” with ⌘⇧P. The copy starts with a checkpoint so you can compare your revision immediately.
5. Choose **SQLite kit** in the sidebar for the original student course and practice files. The ZIP omits instructor notes and solutions. To distribute your own revisions, use the Student edition of your edited document.

### Test a lesson before teaching it

In the sample course, open **Two artists, one name**. Choose **Am I introducing too much at once?** The selected tile takes you to **Put candidate keys on trial**. The text introduces *candidate key* and *primary key*. A third idea, *grain*, is still waiting for practice. Try asking students to state what one row represents before they test possible keys.

![Concept load for the first lesson selects the topic on candidate keys and lists the three terms awaiting practice.](images/lesson-load.png)

You can also type any of these requests in **Ask Amanuensis**. Opening a tool runs locally. The first four steps work without a model.

1. Ask for **concept load**. Select a dark tile to see the terms students have encountered and which ones still await practice. Look for a short exercise that could clear several of them. A higher score is a reason to read the passage again.
2. Open the **curriculum debugger**. Follow circular prerequisites through the named passages. Check for unused definitions, assessments scheduled before practice, and outcomes with teaching but no confirmed assessment. Check existing links before adding content.
3. Try **what-if planning**. Drag *Give every fact a home* onto *Two artists, one name* to put it first. Check the new warnings about grain and primary keys. Select either lesson to isolate its arrows and read the terms below the graph. Drag onto **Drop at end** to append to a unit. Alternatively, select a lesson card and use **Move here**. **Undo move** reverses the last move. **Reset layout** returns to the manuscript. **Save layout** keeps a local alternative. Applying the preview changes the manuscript.
4. Open **assessment quality** and compare the first exit ticket with the outcome asking students to defend a key. A check mark means you confirmed the link. Switching outcomes here only changes the comparison. Read the verbs, topic words and scoring cues. Could a learner earn full credit without defending the choice? **Request a second reading** asks a model to test that possibility.
5. Ask **simulate this lab**. Choose *Resolve the packing slip*, describe your learner and inspect the student reading. Earlier chapters and the current chapter through the task can include outcomes written in the manuscript. Check for private text and unmarked answers. **Try lab** sends the reading and profile to the selected model. It asks for a step-by-step attempt and the first unsupported instruction. Verify any claimed blocker against the reading before planning a clarification.

In this preview the dashed arrow points up because students now need grain and primary keys before the lesson that introduces them. The third warning comes from a mention of “candidate key”. The graph draws declared prerequisites. The warning list also includes inferred uses.

![Reordering the first two gallery lessons creates three warnings and an upward red arrow.](images/lesson-order-preview.png)

## Saving, history and trash

### Replay a passage

Type **replay history** beside your manuscript. Choose a section to follow it with its children. A persistent heading ID lets the replay follow renames. Without one, a renamed heading can appear to disappear. For an idea that moves across sections, enter a phrase such as “primary key”. The search matches literal wording, ignoring capitalization.

Use **Earlier**, **Later**, the slider or **Play history**. The comparison below each passage shows what changed since the previous distinct version. Replay starts with up to 30 saved versions plus the current draft. Include older versions as needed. To restore an entire document, use History.

### Saving

Your document is saved a moment after you stop typing. The status bar says where things stand: **Saved**, **Edited**, **Saving…**, or, if a save fails, **Not saved, trying again**. At the top left of the page, a small dot shows while something is unsaved, and a check mark appears briefly when it has been saved; the browser tab has the same dot before the document's title. The dot turns red if a save fails. Amanuensis keeps trying until it succeeds. ⌘S saves at once. Opening a document without editing it never changes the file.

You can switch documents without waiting for a save. The document you're leaving stays on screen and takes what you type until the next one is ready. If the last words can't be saved, they are offered when you open that document again. If the next document can't be opened, the one you were in stays open.

If you close the tab with something unsaved, Amanuensis sends a last save and also keeps the text in this browser. If that save didn't get through, a bar offers the text the next time you open the document: **Restore them**, **Compare** or **Discard**. (What you discard is still kept in History. So is the text that **Restore them** replaces, with anything you typed since opening the document.)

### When a document changes elsewhere

You can have a document open in two tabs, or edit its file in another program. Amanuensis notices within a few seconds while its window is in view.

- If you have nothing unsaved, the new text simply appears, with your cursor where it was.
- If you have unsaved edits, a bar says **This document was changed elsewhere**, and nothing more is saved until you choose:
  - **Keep mine** saves your version.
  - **Use theirs** shows the other version.
  - **Compare** shows the differences first.

Whichever you choose, the other version goes into History.

If the file is moved or deleted while you have it open, you can **Save it again** or **Close it**.

### History

The **History** button (the clock in the top bar) lists earlier versions of the document, with the time, the word count and how much it changed. Pick one to see what has changed since: additions are highlighted and removals struck through.

- **Restore this version** goes back to it. The text it replaces is kept in History first, and ⌘Z also undoes it.
- **Save a named version** keeps the document as it is now under a name, such as "Draft sent to reviewers".

Amanuensis keeps a version about every ten minutes while you write, and before anything drastic: a large deletion, a restore, a conflict, or a large rewrite you accept from Amanuensis. Older versions are thinned out: all of the last day's are kept, then one an hour for a week, one a day for two months, and one a week after that. Named versions are never removed.

### Notes, chat and research

Margin notes, fact-checks, research, chat, the sources Amanuensis found and the suggestions you dismissed are remembered with each document, so they're there when you come back. A note disappears if the text it was about is gone. Anything still running when you closed the document is marked as interrupted, so you can start it again.

When another tab saves notes or chat first, Amanuensis keeps that version and writes your conflicting copy to `.amanuensis/<document ID>/state-conflict-<session>.json` in your documents folder. The notice gives the exact path. Reopen the document to read the first tab’s notes. The copies remain separate.

### Trash

Deleting a document moves it to the trash along with its images, notes and history. **Trash**, at the bottom of the document list, shows what's there; **Restore** brings a document back and opens it. To delete for good, empty the `.trash` folder inside `documents`.

### Where it's kept

History and notes are in `documents/.amanuensis/`, in a folder for each document. Versions are ordinary Markdown files. If you back up or move `documents`, include that folder.

### Privacy and safety

Amanuensis answers only its own page on this computer; other websites open in your browser can't reach it. When it reads web pages for a local model, it refuses addresses on this computer or your local network.

The page itself is set to load only what Amanuensis's own server sends, in every mode. Whatever a document or a model's reply contains, your browser asks no other site for pictures, styles, fonts or anything else. Links still open when you click them.

---

## Writing in the editor

The editor works like a good word processor, and it saves Markdown underneath.

- **Markdown shortcuts** as you type: `## ` for a heading, `- ` for a list, `1. ` for a numbered list, `> ` for a quotation, ` ``` ` for a code block, `[ ] ` for a checklist.
- **Section numbers**: each heading starts with a small numbered label, such as **2·1**. Click it to select the whole section. See [Section numbers](#section-numbers).
- **Select whole paragraphs without dragging**: point at a paragraph and click the bar in the margin to its left. ⇧-click another paragraph's bar to select everything between; ⌘-click to add or remove one. See [Working on several paragraphs](#working-on-several-paragraphs).
- **Formatting**: select text for a toolbar with bold, italic, code, link and math, plus Amanuensis actions.
- **The slash menu**: type `/` at the start of a line or after a space to insert headings, lists, code, tables, equations, citations, images, dividers and section notes, or to call Amanuensis. Keep typing to filter; Enter to choose.
- **Math**: write inline math between dollar signs, like `$E = mc^2$`, or insert a display equation with `/equation`. Click any formula to edit it with a live preview.
- **Code blocks** have an editor of their own, with line numbers, and colors and indentation for their language. Type `/code` and choose a language, or go straight there with `/python`, `/json`, `/html` and so on. ` ```python ` and a space works too.
  - The list starts with the usual languages and formats for the web. Type to search, or choose **All languages** at the bottom to see the rest.
  - Point at a block to change its **language**, **Copy** the code or **Delete** the block.
  - Tab indents and ⇧Tab moves back. The arrow keys take you in and out, and ⌘↵ starts a paragraph under the code.
  - **Drop a file** of code or data, such as `lab.py` or `config.json`, into the text to put its contents in as a code block, up to 200 KB. The document keeps its own copy, so later changes to the file don't show.
- **Citations**: `/citation` inserts a reference from the document's reference list; it shows as a number like [1]. Citations next to each other join into one, like [1, 2]. See [References and citations](#references-and-citations).
- **Preview** shows the finished document: see [Previewing](#previewing).
- **Focus mode** (⌘.) hides everything but the page. **Dark mode** is under **Appearance** in Settings.

---

## Figures, tables and equations

### Pictures

Paste a picture, or drop a file into the text. You can also type `/image` to choose a file or link to one on the web. PNG, JPEG, GIF, WebP, AVIF and SVG work, up to 25 MB each. Pictures are kept beside your documents, in `assets/<document>/`, and go to the trash and come back with their document. Scripts in SVG files are removed.

**Pictures on the web.** Asking another site for a picture tells that site the document is open. So in [Local only](#private-curriculum-planning-and-cloud-approval) a linked picture appears as a box with its full address, and nothing is fetched. To see it, click **Show this picture**, read the address in the warning, check the sharing box and choose **Send once**. This approves that one address, and the tab stays in Local only. The picture then stays visible until you reload the page. The link in your Markdown doesn't change, so to keep a copy with the document, save the picture and drop the file in.

If you allow cloud requests, the pictures in your documents load by themselves. Either way, Amanuensis's server fetches them, without your browser's cookies. It refuses addresses on this computer or your local network, and files that aren't one of the types above.

**Pictures in Amanuensis's replies never load by themselves**, even with cloud requests allowed. A model can write any address, and the address can carry words from your document to the site it names. Check the whole address before you choose **Show this picture**.

Click a picture for its size buttons: **Small**, **Medium**, **Full** and **Natural**. Or drag the blue square in its corner. Exports use the same width.

**Alt text** describes a picture for people who can't see it. Without it, the caption is read out.

### Captions and numbers

**To delete a figure**, point at it (click it, if it's a picture) and choose **Delete** in the toolbar on it. One that can't be drawn has **Delete figure** beside the message that says why. Or click the bar in the left margin beside any figure and press Delete. ⌘Z brings it back, with its caption.

Click **Add a caption** under a picture or diagram and type. Press Enter to finish. Captions can hold Markdown, such as `*italics*` and `$x^2$`; those of drawn figures and code are plain text.

For a table, put the cursor in it and click **Add a caption** below it, or type `: ` at the start of the line under it. For code, put the cursor in the block to see **Add a caption** above it. For an equation, click it and tick **Number this equation**.

Numbers appear by themselves, and change as you move things around. They're the ones you'll see in exports. A picture with no caption and no label has no number.

**Suggest**, beside a caption's label, writes one from the surrounding text; you can change it before it goes in. **Suggest from the text** does the same for alt text. Amanuensis never sends the picture itself to a model.

### Referring to them

Type `/ref` and choose a figure, table, equation, listing or section. The text shows “Figure 3”, and keeps up when the number changes. The citation picker has a link to the same list.

- Click a reference to go to what it points at. ⌥-click to edit it.
- A reference to something that isn't there shows “Figure ??” in red.
- Sections are named by their title, or by number once you've exported this document with **Numbered sections** on.

References work through labels, such as `#fig:test-rig`. Amanuensis makes them from captions, or when you first refer to something. Click a label to change it; every reference changes with it. A label used twice is shown in red.

### Drawing a figure

Amanuensis draws three kinds of figure:

- a **diagram** shows steps, parts, messages, or states, and how they connect (in [Mermaid](https://mermaid.js.org/intro/));
- a **chart** shows numbers from a table or from data you paste;
- an **illustration** is a simple schematic drawing (in SVG).

There are five ways to start one:

- Select the text that describes it and choose **Draw a figure…**.
- Type `/draw`, then choose what to draw it from: the section, a table, or only what you say.
- Put the cursor in a table of numbers and click **Draw a chart** below it.
- Type `/chart` to choose a table, paste data, or open a CSV file.
- Type `/diagram` to write the Mermaid yourself in the document.

**Start it by hand** opens the same place without any AI.

For ideas, type `/suggest`. Amanuensis reads the document and proposes up to four figures, each with a reason and a place. **Draw it** opens the figure for you to look over. The suggestions you haven't used are there the next time you type `/suggest`.

### The figure studio

The studio opens for each new figure, and when you click **Edit** on one in the document. It shows the figure as it will look, on light or dark, and has three tabs:

- **Ask**: say what should change, such as “highlight the failure path” or “use a log scale”.
- **Edit**: change the caption, size, colors, labels, and source yourself. A chart also has its type, columns, scales, titles, and data here.
- **Compare designs**: see three designs of the same figure, and pick one.

**Requests add up.** Each one is sent with the figure as it stands and the earlier requests that led to it, so a rule such as “keep labels under three words” still holds later. A newer request wins where two disagree. If you go back to an earlier version and ask from there, the requests made after it no longer count. **Compare designs** follows your requests too. Changes you make by hand are part of the figure, and aren't in the list of requests. Amanuensis keeps the first request and the latest 11.

**To use another model for one figure**, choose it from the menu above **Change it**, **Draw it**, or **Show three designs**. It lists the backends in your Settings, and says which ones run on your computer and which send text to a service. Your choice lasts until you close the studio, and doesn't change Settings. A model other than the usual one is highlighted.

Each request and each design you pick makes a new version, and names the model that made it. Click a number under the picture, or **Back** and **Forward**, to move between them. The document changes only when you click **Insert** or **Save** (⌘↵), and ⌘Z undoes it. Amanuensis remembers the last 20 versions of a figure, so you can go back another day.

**Download SVG** saves the picture as a file. **Convert to SVG** turns a diagram or chart into a drawing whose lines and labels you can fine-tune by hand. **Go back to the diagram** (or **chart**) brings the original back.

Check a drawing before you use it. Amanuensis warns you about numbers in the labels that your text doesn't have, but it can still draw a step or a shape wrongly. Small local models draw diagrams and charts well, and illustrations roughly.

### Charts and your numbers

Every number in a chart comes from your table or your pasted data. The AI sees the column names, the number of rows, and a few example values. It chooses the design (the type, columns, scales, colors, and titles), and Amanuensis fills in the values. A title or caption with a number that isn't in your data or text is left out.

Charts can be bars (grouped, stacked, or sideways), lines, scatter plots, areas, and histograms, with error bars from a column of your own.

- Numbers may have units and separators, such as `1,200 ms`. A column should keep to one unit.
- An empty cell shows as a gap.
- A cell that isn't a number stops the chart, and you'll see which one. Correct it, or tick **Leave out cells that aren't numbers**.
- A chart needs a table or pasted data. To chart numbers from a paragraph, select it and choose **To table** first.

A chart converted to SVG can be changed only by hand, because asking the AI to redraw it could change your numbers.

### When the text changes

Amanuensis remembers the text or table each figure was drawn from. When that changes, a note appears under the figure:

- **Update…** opens the studio with the figure brought up to date. A chart takes the new numbers and keeps its design, without any AI. You decide whether to save it.
- **Keep as it is** removes the note until the next change.

For a chart, only the columns it draws count. Figures you wrote by hand in the document, and those made before the studio, have no such note.

These notes and the versions are kept beside the document, in `.amanuensis/`, and add nothing to your Markdown. A `.md` file you copy elsewhere keeps its figures and leaves the versions behind.

### Figures in exports

Figures go into Word, PDF, web page, and LaTeX exports as pictures on white. Plain text and Markdown exports keep their source, and so does a figure with a mistake in it.

### In the file

It's all ordinary Pandoc Markdown:

````markdown
![The test rig](assets/my-report/rig.png){#fig:rig width=60%}

| Length | Delay |
|--------|-------|
| 1 m    | 5 ns  |

: Delays measured {#tbl:delays}

$$ d = l / v $$ {#eq:delay}

```{.mermaid #fig:flow caption="How a request flows"}
flowchart LR
  A[Browser] --> B[Server]
```

```{.chart #fig:delay caption="Delay by length"}
type: bar
x: Length
y: Delay
---
Length,Delay
1 m,5 ns
2 m,10 ns
```

```{.python #lst:mean caption="Taking the mean"}
def mean(xs): return sum(xs) / len(xs)
```

See [@fig:rig; @fig:flow], [@tbl:delays], [@eq:delay] and [@sec:methods].
````

---

## Your Markdown stays yours

Amanuensis opens Markdown and Pandoc files and saves only what you change. A paragraph, list or table you haven't touched is written back exactly as it was, including its line breaks and spacing. When you do edit a block, Amanuensis keeps its style (bullet characters, `_` or `*`, code fences, wrapped lines) and doesn't add backslashes to prices, `snake_case`, `&` or `[ ]`.

Text typed straight after a formula or a citation stays apart from it. Pandoc doesn't read `$x$7` as a formula, and `@key7` cites something else, so the file has `$x$&#55;` and `@{key}7`. The editor shows both as you typed them.

A file that mixes Windows and Unix line endings keeps each as it is. A block you edit is saved with Unix ones.

Files must be UTF-8. Amanuensis lists a file in another encoding, such as Latin-1, but refuses to open it or save over it, since that would damage accents and other characters. The message names the file. Save it as UTF-8 in another editor, then open it again.

### The Markdown view

Choose **Markdown** at the top of the page (⌘/) to see the file itself and edit it: the front matter, the hidden purpose notes, the figures' source, everything. It opens at the place you were writing, and **Write** takes you back to the place you've moved to.

- What you type is saved exactly as you type it, with the same autosave.
- When you go back to **Write**, ⌘Z there undoes everything you changed in the Markdown at once.
- Headings, emphasis, links, citations, math and the front matter are in color, and `{…}` attributes and hidden notes are fainter than your words.
- Code blocks are colored and indented as their own language, such as Python, SQL or JavaScript, when the first line names it (```` ```python ````). Type ` ``` ` at the start of a line to choose from a list; the block is closed for you. You can also drop a code or data file here.
- **Point at a heading and click the arrow** in the left margin to fold its section away, and again to open it.
- **⌘F** finds and replaces. ⌘G goes to the next match.
- ⌘B and ⌘I put `**` and `*` around the selected words, or take them off. Enter in a list starts the next item.
- ⌥-drag selects a column, ⌘-click adds another cursor, and ⌘D selects the next place with the same words.
- Tab indents the line or the selected lines, and ⇧Tab moves them back. Press Esc, then Tab, to move to the buttons.
- The panel and Amanuensis's suggestions work on the formatted document, so they wait until you go back.

### Citations

Every Pandoc form works: `[@key]`, `[see @key, p. 4; @other]`, `[-@key]` to leave out the author, and `@key` in a sentence. Type one and it becomes a citation when you close the bracket. Click a citation to edit it. A citation in red has no matching entry in your references.

### Footnotes

Type `/footnote` to add a numbered footnote: the cursor moves to the new note at the end of the document, ready for its text. Typing `[^1]` in your text also refers to note 1. Point at a footnote number to read the note; click it to go there.

### Labels and attributes

In `{#opening .unnumbered section-role=Prologue}`, `#opening` is a stable reference ID, `.unnumbered` exempts the heading from numbering, and `section-role=Prologue` supplies its label. Write hides this line when the role label already conveys the information. Markdown keeps all three attributes. Duplicate ID warnings remain visible.

Pandoc attributes such as `{#sec:intro}`, `{#fig:setup width=80%}` and `{.python #lst:mean}` are kept on headings, images, equations and code blocks. See [Figures, tables and equations](#figures-tables-and-equations).

### Pipes in tables

A formula or code in a table cell can contain a pipe, as in `$|x|$` or `` `a|b` ``. Amanuensis splits the row where Pandoc does, so these stay whole. Inside code and math a backslash before a pipe is part of the text: `` `a\|b` `` shows the backslash, here and in exports. Anywhere else in a cell, Amanuensis writes a pipe you type as `\|`.

A table with text beyond its last column appears as source, since that text has no column to go in. Correct the row in the source, and it becomes a table again when you next open the document.

### Raw Markdown

Anything else (HTML, comments, LaTeX, `:::` blocks, definition lists, grid tables, line blocks) appears as its source, in small type. You can edit it in place, and it is saved exactly as you type it. Press ⌘↵ to leave a raw block, or type `/raw` and choose **Raw Markdown** to start one. Text between `:::` lines is edited as usual.

### Front matter

Fields Amanuensis doesn't use, such as `author`, `bibliography` or `tags`, stay in the file with their order and comments. So do extra details of your references, such as the journal or DOI. If the front matter isn't valid YAML, Amanuensis tells you under the title and leaves it as it is; changes to the title, settings and references aren't saved until you correct it in the [Markdown view](#the-markdown-view).

---

## While you write

### Editorial notes

With watching enabled, opening a manuscript starts a paragraph-by-paragraph review. It uses Demo or a confirmed local **Watcher**. If you see **Confirm local Watcher access**, choose **Review model access**. Confirm only a model you control. Confirmation starts the review even before you type.

Amanuensis reads near your cursor first. Move elsewhere and it will give nearby paragraphs priority after the current one. It skips headings, code blocks and tables during background review. Click **Editorial notes** beneath the prompt to open all annotations. Its badge counts notes. The progress bar counts paragraphs read, including those with no suggestions. If you close the sidebar, progress and controls move below Write. Reopening the same saved document with the same model reuses completed work.

![An active review shows Pause and Cancel beside Editorial notes and a progress bar for the manuscript.](images/editorial-progress.png)

In this example the Watcher is reading the first of three paragraphs. **Pause** appears while a review is running or queued. If you see **Watching off**, choose a scope and **Review now** to start a single pass. A short review may finish before you need the controls.

- **Pause** holds your place. **Resume** continues. **Cancel** ends the current request and stops background reading until you resume watching. Completed notes stay available. After an error, choose **Retry**.
- For a fresh reading, choose a scope beneath the prompt and click **Review now**. This works even with **Watching off**. Selecting a few words limits the target to those words. The local reviewer also receives context, including preceding text. Editing ends a manual pass so it cannot leave notes on stale text.
- **Annotations** opens the findings. To try it on a practice copy, take the tour **Review a passage before making edits**.

Click the background or quoted text of a suggestion or claim to select the exact words and center them in Write. You can also Tab to the quotation and press Enter. Use **Back** to return. Clicking a control, replying or dragging to copy words from the card leaves your reading position alone. A scope you chose explicitly stays in place as you inspect notes. Choose **Selection** to ask about just the marked words.

The reviewer can leave two kinds of notes.

- **Suggestions**, underlined in the text and listed under **Annotations**: clarity, correctness, concision, terminology, structure, evidence and more. Each card explains why. **Make this change** applies the change; **Dismiss** removes it, and Amanuensis won't suggest the same thing again. Hover over a card to see the passage it refers to; click underlined text to see its card. **Reply** lets you disagree, ask why, or ask for other wording: Amanuensis answers on the card, and may change its suggestion or agree to withdraw it. The conversation is kept with the document's other notes. When a change would take out a link, citation, formula or the like, the card names it under **Missing from the new text** first. A suggestion about words that occur more than once in the paragraph, or that are only part of a formula or citation, says so and leaves the change to you.
- **Factual claims** for you to check. Opening a document and using **Review now** do not start web research. For edits, automatic checks require the fact-check setting and permission to ask for external access. Each external request needs approval. A checked claim gets a verdict (Supported, Partly supported, Disputed, Refuted or Unverifiable), sources with short quotes, and suggested wording where needed. **Use this wording** replaces the claim; **Cite** next to a source adds it to your references and inserts a citation. A claim checked without finding a source is always Unverifiable. If a search couldn't run, for example because **Local only** blocked it, the note says so instead of giving a verdict, unless your library has something to judge by. A page is listed once, with every passage quoted from it, so the number of entries is the number of separate pages. Once a source is cited, its entry shrinks to one line marked **✓ Cited**; click that to see the passages again. ⌘Z, or deleting the citation, brings the whole entry back. Citing a source again in the same spot adds nothing; elsewhere in the document, it gets the same number.

If you already know a claim is correct, choose **I confirm this claim** beside **Check this claim** in the card or in the Evidence map. **Author confirmed** records your decision and time in the document’s notes without contacting a model or searching the web. It removes the outstanding question from **Review findings**. It adds no citation or independent verdict. The claim remains under **Annotations** and **Evidence map → All**. Choose **Undo confirmation** to reopen it. Editing the marked words clears the confirmation.

The bottom of every card says which AI produced it, for example "Suggested by Claude Code CLI · claude-opus-5-6". A claim found by one AI and checked by another names both. Research, document reviews, alignment checks and outline proposals are labeled the same way.

At the lower right, the card says how long ago it was made, such as "a minute ago". Point at that for the exact date and time, in your time zone. A claim that has been checked gives both times. Chat replies, rewrites, figure versions and the details in Activity show it too. Research, reviews, chat replies and figures made before Amanuensis kept the time don't have one.

As you write, **Watching on pauses** waits for punctuation or for you to move on from the edited paragraph. If you change the text under review, Amanuensis discards the outdated answer and reviews the new wording after a pause.

**What you decide stays decided.** Changes you accept from a card don't set off another review. When you edit a paragraph that has already been reviewed, the next review comments only on the sentences you changed, plus outright errors in the rest. No review will undo a change you accepted, rework its wording as a matter of taste, or repeat a suggestion you dismissed. For a fresh look, choose the paragraph in the passage selector and click **Review now**. Your decisions still hold there. They're kept with the document's other notes.

**Editorial notes** shows what the Watcher is doing, including when it is waiting for permission or paused. The same controls stay with you in the full annotations list. Use **Resume** to continue a paused review. To change when reviews run, click the watching control in the status bar to cycle through these modes.

- **Watching on pauses** (the default): as described above.
- **Watching actively**: reviews every changed paragraph after each pause, even mid-sentence, and checks more claims. Uses the most AI time.
- **Watching off**: nothing runs unless you ask.

You can always ask directly: **Review paragraph** in Annotations (⌘⇧↵), or select text and choose **Check** to fact-check it (⌘⇧F).

---

## The writing workspace

Open **Review findings** from **Help → Browse all tools → Improve**.

**Review findings** brings together checks, annotations, evidence warnings, reading dependencies, alignment gaps and model reports. Findings with a known location appear in manuscript order. Reports without a unique heading may have no jump target. A model report is a snapshot. Rerun it after substantial edits. Resolve, defer or dismiss an item to share its status with other browsers connected to the same local server. Changes refresh on focus and every five seconds. Use the status filter to reopen it. These decisions leave the manuscript and the underlying checks alone. Unique findings follow matching wording. Duplicates retain a position key. Changed wording can reopen an issue.

### Ask, draft or revise

Press ⌘K and [ask for a change](#ask-for-a-change). Check the passage and model before sending. A section includes its subheadings. Lesson and Unit appear inside recognized curriculum headings. For a project review, see [Ask about a passage](#ask-about-a-passage).

### Combine paragraphs or lessons

1. Ask “Combine these paragraphs” or “Combine these lessons”. Include any special instructions in the same request.
2. Choose the passages. They can be separated by material you want to keep. Lessons include nested activities.
3. Choose **Preview merge**. Check the wording, citations, headings, formulas and learning outcomes. **Apply** puts the result at the first selected location and removes the other selected passages. Material between them stays in place. Undo reverses the merge.
4. Recheck affected learning outcome links after merging lessons.

## Asking for help

Select text and use **Ask**, **Revise** or **Evidence**. The first row also includes formatting. Choose a rewrite, conversion or figure directly from the rows beneath it. Press ⌘K to write your own request. Begin with “Draft” for new material at the cursor.

![Selecting a whole section in a course adds two section actions to the bottom of the toolbar.](images/selection-toolbar.png)

### Working on a rewrite

Read each proposed change in the sidebar. **Apply** changes the manuscript immediately, **Edit** lets you adjust the wording and **Ignore** skips it. Undo reverses an applied edit. To refine the proposal, type a request such as “keep the second sentence”. Check citations, links, figures and equations before accepting. [Ask for a change](#ask-for-a-change) explains how the target is chosen.

### Working on several paragraphs

Point at any paragraph, list, table or figure and a bar appears in the left margin.

- **Click** the bar to select that paragraph.
- **⇧-click** another to select everything from the first to that one.
- **⌘-click** to add or remove one, anywhere in the document.

Neighboring paragraphs become an ordinary selection, with the usual toolbar. Paragraphs that aren't neighbors are shaded. Their toolbar shows **Improve**, **Ask…** (⌘K) and two rows of rewrite actions. Amanuensis reads them together and shows a new version of each, with **Replace** and **Ignore** beside it. The text between them isn't touched. **Copy** and **Delete** work on all of them too, and Esc lets them go.

**Review document** (in Annotations) reads the whole document as an expert reviewer would and lists its strengths and prioritized issues in the Research tab.

---

## Outlining

The outline is simply your document's headings. A section you've planned but not written is a heading with a short **section note** saying what it's for. You can outline before you write, while you write, or long after.

### Section numbers

Each heading has a label showing its number or role. The numbers follow the headings, so they change when you add, move or remove a section.

In curriculum material the label names the part: **Unit 2**, **U2·Lesson 1** for that unit's first lesson, and **U2·L1·Topic 3** for that lesson's third topic. The name comes from how deep the heading is, whatever its title says, so every heading right under a unit is a lesson. Headings below your last level get a number alone. If two of your [levels](#change-the-levels) start with the same letter, the short form uses as many letters as it needs to tell them apart.

**Click a label** to select the whole section, with its subsections, figures and notes. The last row of the selection toolbar adds **Draft from its purpose** and **Break into subsections**. Click again, or anywhere in the text, to let go. ⇧-click another label to select everything between; ⌘-click to add or remove a section. Delete removes a selected section and everything in it (⌘Z undoes it).

**Titles don't need “Unit 2:” in front**: the label says it, and [exports](#exporting) add it. If some have it, the Outline tab offers to remove them all; ⌘Z puts them back. References in the text, such as “see Lesson 1.3”, stay as you wrote them.

**Numbers you keep in titles**, such as “Lesson 1.3: Volumes” or “2.4 Methods”, are checked against the outline. If one doesn't match where its section is, for instance after you've moved it, the Outline tab offers **Fix the numbers**. That corrects the titles and the references to them in the text, and ⌘Z undoes it. “Lesson 2” in the second unit is fine if lessons are counted within each unit, or straight through from first to last.

**Right-click a heading or its label** in the editor, or right-click the label in the outline. With the cursor in a heading, you can also press **Shift+F10**. Choose a role and click **Apply role**. Prologue, Preface, Introduction, Orientation, Appendix, Reference and custom roles all stay outside the numbering sequence. **Section** is the fallback for a plain unnumbered heading. Choose **Automatic numbering** to return a heading to the sequence.

In the sample course, **Prologue** and **Orientation** introduce the gallery before **Unit 1**. Numbered sections use blue, supplementary material gray, instructor notes purple, practice green and assessments amber. Hover over a label for its meaning. **Instructor Note** also excludes the heading and its subsections from student editions. Changing that role can make material visible to students.

The editor saves roles in Markdown, for example `# Getting ready {.unnumbered section-role=Orientation}`. Numbers are calculated. [Curriculum exports](#exporting) include role names alongside the numbered headings when **Names and numbers of parts** is enabled. For other documents, turn on **Numbered sections** to include section numbers.

### The Outline tab

The **Outline** tab shows the document's sections as a live tree. For each section you see its [number](#section-numbers), its title, its note, and its length ("to write" for empty sections). The section the cursor is in is highlighted.

- **Click** a title to go there; **double-click** to rename it.
- **Tick the box** beside a section to select it with everything in it. Tick as many as you like, neighbors or not, and ⇧-click to tick everything between. A box with a dash means only some of the section's parts are selected. The bar above the list then offers:
  - **‹** and **›** to change their level.
  - **Ask…** to say what you want done with them together, such as "make these consistent".
  - **Combine** to make one section of 2 or more. The result takes the place of the first, and the others go.
  - **Delete**, which removes them and everything in them (⌘Z undoes it).
  - **×** (or Esc) to clear the ticks. Clicking in the text clears them too.
- **Click a number** to select that one section in the editor, with its toolbar.
- **Click a note** (or "Add a note on its purpose") to edit it. Clear **Show purpose statements** at the top to hide the notes and see only the titles.
- **Drag** a section to reorder it. Its text and subsections move with it, and if it is ticked, so do the other ticked sections. Drop it on the line at the bottom to move it to the end.
- **Change a section's level** with **‹** (out) and **›** (in), which appear when you hover over it. Its subsections go with it, and in curriculum material the names follow: a lesson moved out becomes a unit.
  - **›** makes it part of the section before it.
  - **‹** makes it a neighbor of the section it was in. Any sections that came after it there become part of it, so drag it to the end first if you don't want that.
- Hover over a section for more actions:
  - **✦ Draft** writes the section from its note and the sections around it, as a proposal you accept or discard. If the section already has text, the draft continues it.
  - **＋ Break into subsections** proposes subsections for it.
  - **Delete** removes the section and everything in it (⌘Z undoes it).

At the top of the tab:

- **What's missing?** compares the document with its purpose and kind of writing and suggests sections it lacks, each with a reason and an **Add** button that puts it in the right place.
- **Suggest order** proposes a better order for the sections, as a list of moves you apply one at a time.
- **Rethink** proposes a complete outline that incorporates what you've already written. Sections you already have are marked **already in the document**, and only the new ones are added. Existing sections aren't moved, renamed or removed.

### Proposing an outline

In an empty document, the Outline tab asks what you're making. Describe its goal, audience, scope and rough length, and paste in notes if you have them. Amanuensis proposes sections, each with a note on its purpose, shaped by the kind of writing: units, lessons and topics for curriculum, the usual structure of a paper for scientific writing, scope, requirements, design and verification for engineering, and so on.

Before anything goes into the document you can edit the proposal: rename sections, rewrite their notes, change their levels with ‹ and ›, and untick ones you don't want.

You can also **ask for changes**: type a request in the box under the proposal, such as "merge units 2 and 3" or "add a lab after each concept section", and click **Revise** (or press Enter). Amanuensis revises the proposal, starting from your edits and leaving out anything you unticked. Repeat as often as you like. When you're happy with it, click **Add … sections**.

The same happens automatically if you fill in "What are you making?" when you create a document. `/outline` in the editor breaks the section at the cursor into subsections, or opens the Outline tab if there are no headings yet.

### Section notes

A section note sits under its heading as a faint line marked **Purpose**. Click it to edit it, or use `/note`. Notes are **hidden from readers**: they're saved as comments in the Markdown (`<!-- intent: … -->`), so they don't appear when the document is rendered, printed or converted with Pandoc. Amanuensis reads them, though, and judges each section against its purpose.

---

## Checking the whole document

Some problems only show when you compare one part of a document with another. The **Checks** tab lists them.

**Repeated passages** come first: a section, paragraph or figure that is in the document more than once, as happens when you insert several versions of an answer from the chat. Copies are recognized even when one has been edited or its figure redrawn. **Compare** shows them side by side with their figures; **Keep this one** removes the others, and ⌘Z brings them back. Nothing is removed unless you choose. Amanuensis looks for these all the time, without any AI: the status bar shows how many there are, and a message appears when one has just been added.

**Slips** are found on your machine without any AI, and the list stays current as you write:

- acronyms used before they're explained, explained twice or never used again;
- one term spelled several ways, such as “e-mail” and “email”, and British spelling mixed with American;
- units, numbers, percentages and dates written in different ways, or metric units mixed with imperial;
- skipped heading levels, sections with the same title, and headings that mix sentence case and title case;
- references to sections, figures or tables that don't exist, and links within the document that lead nowhere;
- repeated words and leftover placeholders;
- in engineering documents, requirements that can't be tested, and unclear use of “shall”, “must” and “may not”.

Long sentences, long paragraphs, empty sections and unexplained acronyms are listed under **Minor notes**. Code, math, links and quotations are left alone. Creative writing gets only a few of these checks.

**Check document** (the button in the Checks tab, or `/consistency`) also asks the Writer to compare the sections. It looks for:

- contradictions: two places that give different numbers, dates, rules or definitions;
- promises in the text that no section keeps, and conclusions the document doesn't support;
- one thing that goes by several names.

Amanuensis reads the document in parts and compares related statements a few at a time, so this works on long documents and with small local models. It takes longer than a paragraph review. A smaller model may miss some problems, so a clean result isn't a guarantee.

For each finding:

- Click a place to go to it. Point at a finding to see all its places marked in the text.
- A button such as **Use “email” (two changes)** fixes every place at once. Point at the button first to see what would change. ⌘Z undoes the whole fix.
- **Ignore** hides the finding until you open the document again. **Always ignore** hides it in this document for good; you can bring it back under **Ignored findings** in the style guide.
- When an AI names two terms for one thing, **Always write “…”** adds your choice to the document's style guide.

A finding from the AI disappears when you change the text it quotes.

---

## Your style guide

The style guide tells Amanuensis how you, or your organization, write. Open it with **Style guide** in the Checks tab, or from Settings.

- **Every document** applies everywhere. **This document** adds to it or overrides it, and you can switch off single entries from the general guide.
- **Conventions**: spelling, serial comma, headings, contractions, person, voice, units and percentages.
- **Preferred terms**: the word to use and the ones to avoid, separated by commas.
- **Glossary**: terms, what acronyms stand for, and their meaning.
- **Rules**: anything else, in your own words, such as “Introduce every table with a sentence.”

Most conventions and all preferred terms are checked in the Checks tab as you write. Rules, person and voice also need judgement, so the AI follows them when it reviews, rewrites and drafts. To keep requests short, it's sent only the terms that occur in the passage at hand.

**Learn from this document** reads the open document and lists the habits it finds. Tick the ones you want, then choose **Add**. **Export** saves the guide as a text file you can read, edit and share, and **Import…** reads one back, either adding to your guide or replacing it.

### Learning from your choices

When you dismiss the same kind of suggestion three times, Amanuensis offers a rule in Annotations: “You keep dismissing suggestions about the passive voice. Stop making them?” Choose **Add rule**, **Only in this document** or **No**. It does the same when you accept the same change of wording three times. Nothing is added unless you say so.

To do this it keeps a count for each kind of suggestion and each short word swap, on your machine only. See and delete them under **What Amanuensis has noticed** in the style guide for every document.

The style guide is saved in `data/style.json`, the counts in `data/learning.json`, and a document's own guide in `.amanuensis/<document>/style.json` in the documents folder.

---

## Kinds of writing

The kind of writing changes what Amanuensis looks for. Switch it under the title at any time.

| Kind | For | What Amanuensis attends to |
| --- | --- | --- |
| **Technical** | Documentation, guides, API references | Precision, one term per concept, defined acronyms, numbered steps, units on every quantity |
| **Scientific** | Papers, reports | Claims calibrated to the evidence, statistics in context, reproducible methods, traceable facts |
| **Engineering** | Specifications, design documents | Atomic, verifiable requirements; consistent SHALL/SHOULD; units and tolerances; explicit assumptions and failure modes; untestable words like "fast" |
| **Curriculum** | Curricula, courses, units, lessons, workshops | Measurable outcomes; alignment of outcomes, teaching, practice and assessment; prerequisites; cognitive load; labs that work as written; good quiz questions |
| **Creative** | Fiction, essays | Your voice above all; imagery, rhythm, pacing, dialogue; only real-world facts get checked |
| **General** | Anything else | Clarity, flow and concision |

---

## Curriculum tools

### Levels

Curriculum material is a hierarchy: a **curriculum** has **courses**, a course has **units**, a unit has **lessons**, and a lesson has **topics**. You can skip levels you don't need, and [change the levels](#change-the-levels) to match how you work.

One document can hold any part of it. Say which with **This is a…** under the title, or when you create the document.

Keep the document title in metadata. Its immediate children start at **Heading 1**. In a course, the Prologue, Orientation, units and Reference are peers. Selecting the Prologue stops at the next H1. An unnumbered role leaves the first unit at **Unit 1**.

| Document | H1 | H2 | H3 |
|---|---|---|---|
| Course | Unit | Lesson | Topic or lesson activity |
| Unit | Lesson | Topic or lesson activity | Topic activity |
| Lesson | Topic or lesson activity | Topic activity | Further detail |

The [number](#section-numbers) beside each heading shows its level by depth. Amanuensis also keeps track of what each part is, to know which sections need outcomes and what an assessment covers. It marks the sections it proposes, and recognizes titles like “Unit 2: Networking”. To change what a section is taken for, such as an assessment, point at it in the **Outline** tab and click the flask. The marks are saved as Pandoc classes on the heading (`# Networking {.unit}`), and readers don't see them in exports.

If headings use another word for a level, such as “Module 2: Networking” where your levels say Unit, the Outline tab points it out. **Change to Unit** changes the headings and the references to them in the text (“see Module 2”), and ⌘Z undoes it. If you'd rather keep “Module”, choose **Edit levels…** and rename the level, or **Leave it**.

### Change the levels

With a curriculum document open, go to **Settings → Curriculum levels**. You can rename, add, remove and reorder levels (from 2 to 8), and choose which one the learning outcomes belong to. **Reset** brings back the usual five.

- The levels apply to all your curriculum documents, and Amanuensis uses your words for them in outlines, drafts and checks.
- Renaming a level doesn't touch your files. A section labeled `{.unit}` keeps that label and shows the new name. If titles spell out the old name (“Unit 2: Networking”), the Outline tab offers to change them.
- Sections whose level you remove keep their label in the file but show no level. Add the level again to bring them back.

### Learning outcomes

Outcomes belong to lessons, unless you choose another level in Settings. A unit's or course's outcomes are those of its lessons, so you write each one once.

**Learning outcomes** (`/outcomes`) drafts 2–5 measurable outcomes for the lesson the cursor is in (“By the end of this lesson, you will be able to…”) and puts them at its start.

### Assessments

An assessment has a purpose and a type:

- **Formative** assessments happen during learning, to give feedback. They aren't graded.
- **Summative** assessments come at the end of a lesson, unit or course, to judge whether the outcomes were met.

Type `/assessment` and choose what it's for, its purpose and its type: **Quiz**, **Exam**, **Practical**, **Assignment**, **Project**, **Case study**, **Presentation**, **Portfolio**, **Discussion**, **Peer review**, **Self-assessment**, **Exit ticket**, or **Other…** to name your own. For a unit or course, it draws on the outcomes of all the lessons inside. Summative assessments come with a rubric or a pass mark, and quizzes with answers and explanations.

The heading is marked with its purpose (`{.assessment .formative}`), which shows in the Outline tab. You can mark your own assessments there too.

### Labs

**Make it a lab** (`/lab`) turns the section into a hands-on exercise: goal, time, prerequisites and setup with versions, numbered steps with expected output, how to check your work, and troubleshooting.

### Check alignment

**Check alignment** (`/alignment`, or the button in Annotations) lists each lesson's outcomes in the Research tab, and shows where each is taught, practiced, assessed formatively and assessed summatively.

- ✓ means it's covered; click it to go there. ✕ means it's missing. The summative assessment may be in the lesson's unit or course.
- An outcome that isn't measurable (“understand…”, “know about…”) comes with a better wording and a **Use this** button.
- Exercises and assessments that serve no outcome are listed separately, followed by suggestions in order of priority.
- If a lesson states no outcomes, Amanuensis infers them from its content and says so.

Select text in a course to see **Learning outcomes**, **Assessment…** and **Make it a lab** together on the selection toolbar.

---

## Specialist tools

Choose a tool in **Browse all tools** with a manuscript open. Everything here works on the local files. **Run selected reviews** sends your current manuscript to each chosen model, including any unsaved text. Check the model choices before running a panel.

### Authoring and teaching tools

Use **Browse all tools** to search by name or question. Switching tools does not apply a draft. Check the model selector before requesting an AI response. Demo provides sample responses for testing.

#### Write

**Revisions** lets you ask for several connected changes at once. Try “Introduce dispatch overhead earlier, revise the photo example, and update the exit ticket.” The writer receives the current manuscript body split into numbered sections. A section includes its heading and stops at the next heading. Review each rationale and proposed replacement. An empty replacement deletes that section's text. Choose **Apply** to add an edit to the preview, **Edit** to adjust its Markdown first or **Ignore** to leave the section alone. Use the menu to revisit decisions. Review the combined changes and related passages. **Save previewed changes** saves a History version and updates this manuscript. The plan is retained. If the manuscript changes, generate a new plan. For the default plan, linked chapters appear only in impact analysis.

**Project revisions** appears inside Revisions after you join a project. Enter the request in the main revision field, expand Project revisions and choose **Plan across files**. This sends each chapter body, section path and document ID to the selected writer. Review each replacement, inspect the combined changes and confirm the number of files to save. The server checks all selected files before writing. **Reverse last batch** is available in the originating manuscript while all affected files still match. History keeps individual originals. There is no filesystem-wide atomic transaction. After a disk failure or interruption, check History before continuing.

**Reusable sections** use a standalone `<!-- reuse: dispatch-example -->` marker under the heading of each copy. Give related copies the same key. Project revisions lists backlinks. Choose **Use as source** to preview the body in the other marked sections, preserving each heading. Check relative links and citations. Copies update only when you apply the changes.

**Memory** saves editable instructions at document, project or global scope. Project membership comes from **Project**. Open **Supporting editorial decisions** to see accepted edits and infer a teaching convention from them. Check the supporting examples before saving a rule. Use project scope for course-specific instructions. Choose a suggestion or type a rule, check the scope and use **Save rule**. Enable, disable or remove saved rules individually. Active rules enter the style context for model requests. More specific instructions take precedence. This is prompt guidance, so review what the model produces.

**Materials** sends the chosen lesson or section to the writer. Generate a lab, formative or summative assessment, rubric, slide deck, instructor guide, handout or question bank. Edit and save the Markdown, download it, or append it to an edition. Use **Download PowerPoint** with Pandoc 3.6.1 or newer. For a starter ZIP, label code fences with a language and file name such as `javascript file=starter.js`. Mark instructor sections and inspect the files before sharing. **Preview refresh** compares a changed lesson's proposed resource with the existing copy. Saving the refresh keeps the original. Check any generated code before running it. A moved or changed lesson can flag a resource for review.

**Graded question bank** in Materials accepts YAML with a learning outcome, difficulty, prompt, choices and a one-based correct choice number. Use the example variants to compute different answers from the same formula. Test answers locally, filter by difficulty and download a QTI 2.1 item package for instructors. The package includes correct responses. Check the import and scoring in your LMS.

#### Explore

**Canvas** organizes tagged lessons by unit. Use headings such as `# Foundations {.unit}` and `## Schedules {.lesson}`. Choose **Preview persistent heading IDs** and apply the diff before confirming links. Pandoc IDs let newly linked lessons and evidence follow heading changes within a manuscript. Wording, audience or chapter-order changes can still require another review. Existing links without IDs use their original paths. After adding IDs, open **Outcomes → Attach heading IDs** before moving sections to upgrade matching confirmed links. Select a lesson to see its prerequisites. Drag it before a lesson or into a unit, or use the placement buttons. Inspect prerequisites and the diff. **Save layout** keeps a draft without applying it. An AI-generated unit uses the outline and your brief. **Revise unit** opens a coordinated revision request against the current manuscript.

Time estimates assume 175 words per minute, 25 minutes per lab and 10 minutes per assessment. A line such as `Duration: 35 min` sets the duration for an activity or the total budget for a lesson. These defaults are estimates. Adjust the budget to your teaching context.

##### Follow a concept across documents

Open **Explore connections**. Choose a term and follow **Explore impact and other documents**. You can also open **Terms across documents** directly.

Try this in *Relational Database Design*.

1. Type `key` in **Find concept**. The graph groups candidate key, primary key, foreign key and composite key. The standalone word *key* has no explicit definition in the sample. A shared word suggests a relationship worth exploring.
2. Select **foreign key**, then **Passages**. Follow **Defines** to *Which table carries the reference?* or **Uses** to a later discussion. Select a passage to read it. **Open in Write** jumps to its heading, even in another document.
3. Choose **Impact**. Start at **foreign key** and follow the arrows backward to see which other concepts and passages might need revision. In this course, a change could reach *transaction* through both *associative table* and *schema*.

![Concept impact graph with two paths from transaction to foreign key](images/atlas-impact.png)

Read each arrow from its starting node toward the arrowhead.

| Arrow | Meaning |
|---|---|
| Section → Defines → concept | The section gives a recognized definition. |
| Section → Uses → concept | The section mentions the term. |
| A → Requires → B | A is a section that lists B as a prerequisite, or a concept taught in that section. |
| A → Mentions → B | The definition of A mentions B. This dashed link is inferred. |
| A → Shares term → B | The name of A ends in B. This dashed link groups related names and is excluded from dependency traversal. |

Use **Why these connections?** for the source of each link. **Check introduction order** lists missing definitions and early mentions, including previews in learning outcomes. These are prompts for review. A preview can be deliberate. **Impact** follows requirements and definition mentions, showing the shortest paths for up to 16 related concepts and listing affected sections below.

**Scope** narrows the search to a lesson, unit or other section and its subsections. A document is one manuscript file. A project's reading order comes from its member documents. A chapter can be a heading within a book. Connections uses the actual section titles. **Index library** includes other local manuscripts and makes no assumptions about their relative reading order. Reindex after changes to other files.

To make a connection explicit, put `Foreign key means a reference to a key in another table.` or `Foreign key: a reference to a key in another table.` on its own line. Add `Requires: primary key, cardinality` to a section that needs those concepts. Connections recognizes simple plurals and selected bold definitions. It skips fenced code. Search and graph navigation use no model. If definitions differ, **Compare definitions** sends the selected definitions, titles and manuscript context to the configured writer under the usual release controls.

Type **live calculations** to open Experiments. Try a program with `tasks: 2` and `total: tasks * 6` on separate lines. In your manuscript, use `Try {{tasks}} jobs.` in an exercise, `Result = {{total}}` in the answer key and `{{total|number}}` for a numeric chart value. Move the slider to four tasks. **Live manuscript** shows the updated lines, including the result of 24. Ordinary code stays literal. **Reset sweep** returns to the program. **Use this value** updates the program in the tool. Only applying the manuscript preview saves those variables to the document.

**Experiments** runs the variable language in a dedicated browser worker with a timeout. It supports arithmetic expressions, named variables and units. The separate **Programming lab** runs synchronous JavaScript in a QuickJS WebAssembly worker. Implement `solve`, enter JSON test cases with primitive inputs and expected answers and click **Run tests**. No host APIs are provided. The worker limits runtime and memory. Save your code and cases with **Save lab**. Python and shell scripts are unsupported. Select an input and output, sweep values, select **Use this value**, and compare the answer key with the expected value in base units. The processor example illustrates equal-duration jobs scheduled in waves. Its timeline includes idle capacity in the final wave. Its formula assumes divisible work. These estimates can differ. **Save experiment** stores the program and settings. **Preview manuscript variables** proposes replacing the variable block and shows how dependent passages recalculate.

#### Review

Type **contradictions** for a local list of conflicting numbers and opposed statements. **Compare meanings** asks a model to look for conflicts that use different terminology. This includes the whole manuscript and its context. The desk hides pairs whose excerpts fail to match the specified passages uniquely. Read both excerpts and check whether they apply under the same conditions. A quotation can be accurate while the interpretation is wrong.

**Debug** checks for missing or late prerequisites, unlinked activities, outcome gaps, changed links, timing concerns and calculation errors. A topic mentioned in an introduction can produce a warning. Choose **Local repair** or **Restructure** and edit the proposed request before sending it. Correct invalid formulas in Variables. Expand **Concept load** to review unfamiliar term density, prerequisite depth and spikes. Preview an inferred requirement or request a refresher. **Reverse outline** pairs intent notes and learning outcomes with paragraph openings. Ask for comparison by instructional function or evaluate two repair strategies before drafting a plan.

**Profiles** lets you create a reader, select several readers, choose a stopping point and compare simulated attempts. Inspect the student text before sending. Each attempt uses the profile, task, earlier chapters in project order and student text up to the stopping point. It omits the normal outline and editorial context. Model responses can still draw on pretrained knowledge. Treat them as hypotheses for classroom testing. Completed comparisons are saved with this manuscript. The optional carry-forward setting includes up to four prior responses by the same profile at earlier stops whose student text still matches. Simulated mistakes can persist until a later explanation addresses them.

Type **editorial roundtable** to open Debate. Choose the reading, select roles and optionally give each a different model. Even a section discussion includes manuscript context. One reviewer’s words can reach another provider. Check each external request. After the opening discussion choose a challenger and respondent, then **Hear both sides**. These two calls are separate from the opening round. Write your own conclusion and choose **Save decision locally**. The decision joins the transcript without another model request. If you subsequently submit the transcript for more discussion or revisions, it can include that decision.

**Debate** requests independent critiques from the chosen reviewers. Each then responds to the first round. A moderator groups related arguments and distinguishes differences in emphasis from disagreement. Enter a challenge and choose **Ask** beside an individual reviewer to continue a saved discussion. With two reviewers this takes five model calls. A follow-up challenge can include the prior discussion. Reviewers receive manuscript text. The moderator receives the discussion. Choose **Prepare revisions** to convert a decision record into a request for a plan.

#### Publish and back up

**Editions** produces Instructor, Student, Self-paced, Accelerated, Accessible and LMS versions. Mark private sections with `{.instructor}` or `{.solution}`. The filter excludes the marked heading and all its children in learner editions. Mark optional topics with `{.optional}` to omit them from accelerated delivery. Self-paced mode adds reflection prompts and includes `{.self-paced}` sections. Accessible mode adjusts heading levels and exposes existing image descriptions. Optional AI adaptation sends filtered text with the usual document context. Inspect the preview for unmarked answers, accidental disclosures, missing descriptions and incorrect formatting. Accessibility requires human review.

Every edition except Instructor leaves out answers in these forms:

- Sections, `:::` blocks and code fences marked `.instructor`, `.teacher`, `.solution`, `.answer` or `.key`, such as `::: {.solution}`.
- Sections titled as answers, such as “Answer key”, “Quiz answers”, “Solution 2” or “Instructor notes”. A title such as “Solution architecture” stays.
- Text labeled at the start of a line, such as `**Answer:** b`, including inside a list or quotation. Under a label of its own, such as `**Answers**`, the list or paragraph that follows goes too.

An answer line left blank for students, such as `Answer: ____`, stays. Code samples stay whole even when they contain words such as “answer”. HTML comments outside code are removed from every edition.

Amanuensis lists passages above the preview when it cannot tell whether they hold an answer, and asks before you download that edition or a set of starter files. Mark a passage in the manuscript to leave it out. The list cannot catch every disclosure, so read the preview as well. Copies saved earlier are checked again when you download them, but their text does not change. Regenerate them to apply the current rules.

The LMS download is an IMS content package containing a manifest and one sanitized HTML page. It bundles supported local raster images. Remote images, SVG, interactive assets, grade reporting and SCORM tracking are excluded. Import graded items separately from Materials. Verify compatibility in the intended LMS before distribution. Other editions download as Markdown. **Save edition** records a snapshot. Regenerate it after editing the source.

**Persistence.** Back up the Markdown and the hidden `documents/.amanuensis/` directory together. Each manuscript's plans, profiles, materials, experiments, layouts, editions, discussions and document rules are stored in its `production.json`. Also back up `data/editorial.json` and `data/projects/` for global and project rules. **Download records** exports a private JSON copy including instructor material and rules. Private units are excluded from that download and remain in the local sidecar. Keep it separate from student downloads. If another tab has saved a newer version, copy your pending edits, reopen the tool and reconcile the changes.

**Changes** compares the current course with a saved checkpoint. It matches changed numeric table cells by section, column headers and unique first-column labels. Ask for **evidence propagation**. Follow **Repeats** arrows to occurrences of the old value and **May affect** arrows to likely conclusions. These include comparisons naming the row and conclusions following a match. Tick individual matches in the current manuscript and choose **Preview selected corrections** to check them together. Rewrite conclusions by hand. This search uses text cues. It cannot establish causation or infer arbitrary mathematical relationships. Use Variables for derived values. The figure refresh queue opens tracked diagrams with changed or missing sources in Figure Studio. After revising a figure, use **Compare with the saved figure** to see both versions before applying the change.

### Choose a review tool

Use **Review findings** to work through findings across the manuscript. Open **Annotations** for passage-level suggestions. **Evidence map** lets you follow a claim back to its sources. Use **Browse all tools** to compare versions, coordinate work across chapters and connect a review to a revision. A research paper might use Variables for repeated measurements, Reviewers for a statistical critique, then Branches to try a revised discussion. A technical manual might use Project to share terminology and Reading to find terms introduced too late.

Open **Branches** to try an alternative draft or **Outcomes** for curriculum evidence. Reviewer reports are available through **Browse all tools**. Confirming a link is local.

### Map learning outcomes

Open **Browse all tools** and search for **Outcomes**. Each row represents a stated learning outcome. Each column shows one stage of learning. Select a cell to read its passages.

- **Gap** means no current link has been confirmed. **Review** means there is a candidate with shared vocabulary. A check mark counts confirmed links.
- Expand a section to inspect the actual text. Search across chapters to find other evidence. **Confirm** associates the section with the selected stage. **Unlink** removes the association and leaves the text intact. Edit each link in the manuscript that states the outcome.
- **Run AI alignment review** sends the current manuscript to the configured reviewer. The latest report can suggest a passage when a stated outcome and its quote still match. A quote with multiple matches needs manual review. **Draft with AI** opens an editable proposal for the selected stage.
- Filter by missing stage or design warning. For example, a task that asks learners to recall a definition may fall short of an outcome that asks them to diagnose a problem. The warnings use wording and section order. Check them against the task.
- Reopen the outcome links after revising material. Affected links move to **Recheck** and stop counting toward coverage. Inspect the passage and reconfirm it, or remove the old link and connect the new material. A changed outcome may need fresh links. The map also lists parts without stated outcomes and unlinked activities.

Use a bulleted or numbered list under **Learning outcomes**, or lead into it with “By the end of this lesson, you will be able to:”. Give sections distinctive names. Use `{.practice}` on a practice heading or start its title with “Lab” or “Exercise”. Mark assessments in **Outline**. The map uses the configured outcome level and the reading order from **Project**. Confirmations are stored in `coverage.json` beside the document’s other records. Back up the hidden folder with your Markdown.

**Worked example.** In *Parallel Computing*, open *Concurrency and Parallelism*. Follow the speedup outcome from the eight-photo calculation to the lab, exit ticket and deployment task. The four-core batch takes 0.4 seconds before dispatch. With 40 ms of dispatch it takes 0.44 seconds. The concurrent one-core baseline is 1 second, for a speedup of 2.27×. In a test copy, changing `dispatch` to `100 ms` changes those results to 0.5 seconds and 2×. Only the exit ticket uses dispatch, so its three links need another look. The other eleven lessons are still outline entries.

### Explore connections

Choose a tool in **Browse all tools**. Each graph starts with the selected item on the left. Follow a labeled line to a related item on the right. Use **More links** to browse groups of four.

- **Reading** opens on the first section with a concept link. Choose a term to see the section that defines it and other places that use it. Dashed lines flag terms used before their definition. **Show connected section** takes you back from an isolated heading.
- **Outcomes** shows **Show outcome graph** below the matrix. Select a stage in the graph to inspect its passage or look for evidence. Dashed lines mark gaps and links awaiting review.
- **Learner** shows prerequisites for the selected section when terms are detected. Add prior concepts to distinguish familiar terms from missing or later definitions. Selecting a definition moves the stopping point.
- **Changes** offers **Show impact graph** under edits with related sections. Select a section to preview its text and see how it connects to the edit. Indirect connections pass through another section.
- **Variables** offers **Trace variable**. Select an input, then follow **Feeds** to a calculation or **Appears in** to a line of manuscript text. In Parallel Computing, follow dispatch to adjusted and then adjustedGain.

### Number labs and assessments

In Outline, mark the activity type and assessment purpose. In Markdown, use a title such as `### Reconstruct a schedule {.lab}`. The editor, outline and published output supply the number. Leave the number out of the title.

| Heading attributes | Write | Outline, Preview, print and export |
|---|---|---|
| `{.lab}` | U1 L1 Lab 1 | Lab 1.1.1 |
| `{.exercise}` | U1 L1 Exercise 1 | Exercise 1.1.1 |
| `{.practice}` | U1 L1 Practice 1 | Practice 1.1.1 |
| `{.assessment}` | U1 L1 Assessment 1 | Assessment 1.1.1 |
| `{.assessment .formative}` | U1 L1 Form 1 | Form 1.1.1 |
| `{.assessment .summative}` | U1 L1 Sum 1 | Sum 1.1.1 |

Each kind starts at 1 within its parent. Nest a lab under the first topic to get **U1 L1 T1 Lab 1** in Write and **Lab 1.1.1.1** in the finished document. Activities leave the topic sequence intact. Use `{.unnumbered}` for a manually numbered heading.

### Walk through a course

In **Learner**, choose where to stop. Check which terms the text has introduced and which confirmed learning activities the reader has reached. Enter prior concepts separated by commas to see which questions remain. Try writing separate paragraphs such as `Requires: Queue, Thread`, `Queue: an ordered collection.` and `Misconception: Each thread needs its own core.` The walkthrough uses wording and section order. It cannot measure mastery.

The optional **Ask AI as this reader** sends the profile, prior knowledge and project text through the selected section to your configured writer. The response appears in Research.

### Trace changes across chapters

Open **Changes → Save checkpoint** before revising. This stores the saved chapters and outcome links alongside the current document. Return from the same document after editing. Inspect each direct change and follow suggested connections to other passages, including those in later chapters. Check inferred relationships against the text. **Update checkpoint → Replace checkpoint** sets the new baseline for future comparisons.

### Compare two drafts

In **Branches**, give the draft a name and edit its Markdown. Choose **Save branch**. You can now close Branches, edit the main manuscript as usual and reopen the branch from the dropdown.

The comparison uses the manuscript at the time you started the branch, the current manuscript and the branch. Select individual changes or the non-overlapping changes under one heading. Check **Exact lines** for changes to formatting, spacing and front matter. An overlap needs an explicit choice. Selecting it replaces the displayed current passage with the branch version. Save the branch before choosing **Merge selected changes**. History keeps the previous manuscript. The branch remains available.

Branches share the manuscript’s images and library. They store Markdown and their starting text in the document’s hidden folder. Include that folder in backups. Unsaved branch edits live only in the open dialog.

### Use measurements in prose and figures

In **Variables**, choose **Try example**, or enter these lines without a surrounding YAML header.

```yaml
serial: 120 ms
time: 35 ms
speedup: serial / time
```

Choose **Save variables** and write `The speedup was {{speedup}}×.` The editor shows the computed value alongside the expression. Preview and formatted exports show “The speedup was 3.43×.” Markdown retains the formulas and stores the definitions under `variables` in the front matter.

- Use `{{speedup:5}}` for five significant digits. The default is three. Trailing zeroes are omitted.
- Use `{{time|number}}` for a bare value in a data column. Here it is 0.035 because times are converted to seconds.
- Use parentheses and the four arithmetic operators. Add and subtract compatible quantities. Division cancels matching units. The [unit list](../shared/quantities.ts) includes time, length, mass, voltage, current, power, frequency and storage. Compound dimensions retain their unit symbols.
- Formulas also work in tables, equations and chart, illustration and Mermaid fences. Inline code and ordinary fenced code stay literal. A backslash before the opening braces prevents expansion. Unknown variables, cycles and incompatible sums need correction before formatted export.

### Compare reviewers

Select the roles in **Reviewers** and choose a backend for each one. The writer is the default. Use **Novice** for reader questions and **Reverse outline** to compare the work each paragraph does with the intended structure. Include your intended outline or section notes in the manuscript for that comparison. Reports run one at a time and are saved in **Research**. The panel groups matching section and issue wording and lists differing suggestions together. Reviewers can be wrong. Demo produces example reports.

### Read across chapters

In **Project**, enter the same project name in each manuscript and give each a chapter number. Save each membership. Return to any member and search the indexed sources in all the chapters. Inspect a passage, copy a file to **Sources**, import references with new IDs, or merge another chapter’s style guide. Local terms take priority. Imports are independent, so a later change to another chapter cannot silently rewrite this one. Clear the project name to leave.

In **Reading**, select a shaded section to see its words per sentence, source text and concept links. The graph uses definitions written on their own lines, such as `Threads: independent sequences of execution.` Add `Requires: Threads, Processes` to declare dependencies. Click a connected node to visit the defining section. The analysis suggests refreshers for early uses and identifies inconsistent definitions, missing declared prerequisites, long sections and abrupt sentence-length changes. Chapter numbers determine reading order. Run a curriculum alignment review to include the latest teaching and assessment gaps for the current document.

### Recover another tab’s notes

If two tabs edit notes concurrently, reopen the document to load the latest saved state. Go to **Notes** and expand the other copy. **Merge and archive** adds missing entries and keeps the current version of matching IDs. Annotations must still match the text. **Archive only** leaves current notes alone. Both actions retain the original copy with an `.archived` suffix under the document’s hidden folder.

## Private curriculum planning and cloud approval

Every tab starts in **Local only**. A page reload clears confirmation even if Ollama is still running. **Confirm AI** means the local writer needs your confirmation. Open **Local only** or **Review model access**. Use **Check connections** to check whether your configured services are reachable. If the list failed to load, use **Retry settings**. Choose **I control this model** only if you control the listed endpoint and know it runs offline without forwarding prompts. **AI confirmed** applies to this tab. Confirming alone does not send a pending question.

The server blocks ordinary cloud generation, chat, external searches, web page retrieval, linked pictures and image downloads for exports in this mode. You can still choose **Show this picture** for a single [picture on the web](#pictures), which asks for its own approval. Automatic paragraph monitoring runs only with Demo or a trusted local watcher. To use general cloud tools, click **Local only** and allow individual approvals. A striped black and yellow warning shows the destination and prompt or query. Read it, check the sharing box and choose **Send once**. Escape cancels. An approval expires after two minutes on screen. Reload the page to clear access. A multi-step review can trigger several approvals. When one action needs several at once, such as **Find papers** asking four services, they appear one after another and each needs its own decision.

![One-time cloud release with a striped border. The author can inspect the lesson Concurrency and the topic Load balancing, open the full prompt or cancel.](images/cloud-approval.png)

The screenshot uses simulated services and sample documents. The **Lesson** and **Topic** rows show the entire curriculum payload for this request. **Inspect the full model prompt** reveals the fixed research instructions and both titles.

Local control is a property of the entire system. Before trusting a model, confirm that inference runs on your hardware, forwarding and cloud features are disabled, and your organization's network controls are in place. Only named Ollama or OpenAI-compatible models on loopback are eligible. A local proxy can still forward prompts. The app cannot inspect the server behind a port. A CLI running on your computer can use cloud inference. The warning covers application prompts and queries. Provider tooling can add instructions and make additional web requests. It does not cover browser extensions, manually opened links, external tools or their telemetry. For disconnected writing use [offline mode](#offline-writing).

1. Under **Settings**, configure a named local model. Click **Local only** in the toolbar and confirm control of that exact model and address.
2. Open **Write → Private unit**. Enter the unit name and proprietary learning outcomes here. **Save privately** before changing views. Optionally list restricted names and terms, one per line. The server checks the selected public headings against this list using case-insensitive whole words. The list stays local. The private record lives in the document's unencrypted local sidecar, separate from manuscript text and ordinary model context. Protect local backups, traces and the browser as you would the original material.
3. Choose **Plan lessons** or add lessons manually. Rewrite lesson and topic titles as short, generic public subjects. Remove distinctive terminology, internal names and identifiers. Save again.
4. In the normal online app, keep **Local only** selected. Choose **Research** for one topic. This isolated exception uses Claude CLI with web search and fetch tools. The server builds a fresh prompt from the two saved headings. It rejects extra fields and some repeated wording. Only you can determine whether the titles disclose sensitive meaning. Cancel and rename if in doubt.
5. Open the saved brief alongside your editor. Treat coverage questions and references as leads. Verify publication details and claims against the original sources, record citations, close the sources and write your own explanation and examples. Tick **I checked this source** for each reference you verified and use **Save reading notes** to keep your own observations in the private record. The brief has no insertion command.
6. Under **Check for shared wording locally**, paste a short source excerpt. **Compare and clear excerpt** finds exact runs of at least eight words in the current editor text. The comparison runs in browser memory and clears the input. Review any matches and cite appropriately. It cannot check unprovided sources, ideas or paraphrases. A clean comparison cannot certify originality.

## Offline writing

After installing dependencies, run `npm run offline` and open [the offline editor](http://127.0.0.1:8788). Check for **Offline** in the toolbar. Close other instances that use the same documents before starting. This command builds the app and launches a separate server. It leaves your saved settings unchanged.

Offline mode disables automatic watching, subscription CLIs, external searches, scholarship integrations, remote image downloads, backend tests and settings writes. It permits Demo and configured loopback HTTP models. PDF generation is disabled because engines may download packages. Use HTML and print locally instead. The mode controls Amanuensis requests. A separately running model server, browser extension or external application has its own network permissions.

## Evidence map

Open a document in **Write** mode and choose **Evidence map** in the top bar. Select an entry on the left. Click a connected card to see its source, quote or explanation. Use the arrows to move between links, and **Go to text** or **Go to target** to return to the manuscript. Pan by dragging the background and zoom with the controls.

- **All** connects passages to citations, claims to fact-check sources, research to findings, and tracked figures to the text or table behind them.
- **Review** filters for missing references, unchecked citations, changed wording and other evidence that needs attention.
- **Sources** shows the passages that use each reference or source. Search for a citation key or a phrase from a quote.
- **Structure** shows each heading’s immediate children and the evidence in that section.
- **Argument** connects paragraphs beginning with “Claim”, “Conclusion”, “Therefore” or “Thus” to preceding cited passages and markers such as “Premise”, “Because”, “However” and “Objection” under the same heading. These links are reading prompts.
- **Preflight** groups findings, evidence needing review, missing image descriptions, missing figure captions and formula errors. It also checks the installed export tools. Choose a publication profile and adjust its criteria. Preferences are saved per manuscript in this browser. Select a located finding to visit its first occurrence. Run **Checks** for a more detailed review.

The map reads existing records locally. **Check claim** and **Check @key** start new checks using your configured services. A link to a table or figure establishes a cross-reference, not agreement with a number. When you edit a checked claim, the previous sources may remain available for comparison. Check the new wording before relying on the result.

To start an empty map, select a sentence and press ⌘⇧F, add a citation, or create some headings.

## Research

**Research** (toolbar, ⌘⇧E, or the box at the top of the Research tab) looks for evidence about the selected passage, or the paragraph at the cursor. You can add a specific question. You get findings with sources and quoted evidence, plus sentences written in your document's voice that you can **Add to paragraph** or insert as a **New paragraph**.

Sources Amanuensis has shown you collect in the **Sources** tab, where you can [add them to your references](#references-and-citations). It also draws on [your library](#your-library) when the document has one.

---

## Your library

Each document has a library: the PDFs, specifications, standards, notes and transcripts you're working from. When there's something in it, Amanuensis looks there first, before the web, and tells you which file and page it used.

### Add your sources

Open the **Sources** tab. Under **Library**, drop files on the dashed area, or choose **Choose files**. For a transcript or an email, choose **Paste text**, give it a name and paste.

Amanuensis reads PDF, Word (.docx), Markdown, HTML and plain text, up to 60 MB a file (10 MB for text files), 2,000 pages a PDF and 100 files a document. Long PDFs show their progress; you can keep writing.

If a file can't be used, the reason appears with it:

- **A scan** has pictures of pages and no text. Run it through text recognition (OCR) and add the result.
- **A password-protected file** needs to be saved without the password first.

### Find something

Type in **Search the library…** to see matching passages with their page numbers. It searches for words, not meanings, so use the terms the source would use. Technical terms work however they're spaced: `ISO 9001`, `Vdd` and `10 kΩ` also find `ISO9001`, `V DD` and `10kΩ`.

Choose a file's title or a passage to read the page. **Previous**, **Next** and the page menu move through the file, and **Open the PDF here** opens the original at the same page.

Word, Markdown and HTML files have no fixed pages, so Amanuensis gives the section instead.

### Quote and cite

- **Quote**: select words on a page, then choose **Quote**. They go in at the cursor in quotation marks (or as a block quote if long), with a citation.
- **Cite this page**: puts a citation at the cursor.
- **Cite**, beside a file: cites the whole source.

The first time you cite a file, Amanuensis adds it to the document's references, or uses the reference you already have if the title or DOI matches. To connect them yourself, choose the gear beside the file and pick a **Reference**. Check the author and date of a new reference: Amanuensis leaves them blank, because what PDFs say about themselves is often wrong.

### Let Amanuensis use it

There's nothing to turn on. Fact-checks, research, chat, drafting (**Ask…**, **Expand**, **Add example**, **Continue writing**) all use the library. **Improve**, **Simplify**, **Formalize**, **Shorten**, **To LaTeX** and **To table** don't, since they only reword what you wrote.

- On cards, library sources say **Your library** with the page. Choose the title to read it there.
- In chat, page citations are links to the page. Turning **Web** off doesn't turn the library off.
- To talk about one file, choose the gear beside it, then **Ask about this source**. Choose × above the chat box to go back to everything.

On cards, and in the list of sources under a chat reply, a quotation is shown only if those words really are on the page. If a chat reply puts quotation marks around words the source doesn't contain, a note under the reply says so. Text you have drafted isn't checked this way, so check any quotation in it yourself.

### Reading and storing library files

- Text taken from a PDF can lose superscripts and table columns: 10⁻³ may read as 10-3. For a critical figure, choose **Open the PDF here** and look.
- For a question about a whole file, Amanuensis reads a selection of passages, not every page of a long one.
- Files stay on your computer, in `.amanuensis/<document>/library/` inside your documents folder. The passages that match a question are sent to the AI you've chosen, so with a cloud AI, don't add anything you aren't allowed to share with it. With a local model they never leave your computer.
- **Remove** (behind the gear) deletes Amanuensis's copy, not your original. Citations in the document stay.

---

## References and citations

Open the **Sources** tab to add references, find papers and check your citations. References are saved in the document itself, in the form Pandoc uses, so `pandoc --citeproc` can format them in any citation style.

### Add a reference

One box takes everything. Type or paste, then press Enter:

- **A DOI, arXiv number, PMID, ISBN or link.** Amanuensis looks up the authors, date, journal and the rest. You can paste several at once.
- **BibTeX, RIS or CSL-JSON.** Paste the entries and choose **Import**, or use **Import a file…** for a .bib, .ris or .json file.
- **A topic, title or author.** Choose **Find papers** to search Crossref, OpenAlex, PubMed and arXiv together. Open **Abstract** to read one, then choose **Add & cite** to cite it at the cursor, or **Add** to keep it for later.

**From Zotero…** picks references from your Zotero library. Zotero must be open on this computer, with *Allow other applications on this computer to communicate with Zotero* turned on in its advanced settings.

If a reference is already there, Amanuensis doesn't add it twice. It fills in the details if all you had was a link.

Lookups can be wrong or incomplete, especially for books and web pages. Check the authors and date before you publish.

### Cite

Choose **Cite** beside a reference to cite it at the cursor. While writing, type `/` and choose **Citation**: search your references, or add a new one in the same box.

### Look after your references

Each reference shows how often it's cited. Open **Cited once** (or **Cited three times**) to see the sentences, and choose one to go to it.

- **Not cited** marks references the text doesn't use. The **not cited** button at the top shows only those.
- A red box lists citations that have no reference. Choose one to go to it.
- **Edit** changes any field. If you change the citation key, the citations in the text change too.
- **Copy BibTeX** copies one entry. **Export .bib** downloads them all.
- The bin removes a reference. If it's cited, you choose between **Remove reference only** and **Remove reference and citations**. **Undo** brings the reference back; undo in the text (⌘Z) brings the citations back.

### Check citations

**Check citations** compares each sentence that cites something with what the source says. **Check**, beside a reference, does the same for that one. Results appear in the **Research** tab, problems first:

- **Supported**: the source says this.
- **Partly supported**: it says something weaker, narrower or different in detail.
- **Not supported**: it says otherwise, or is about something else.
- **Can't tell**: what could be read doesn't settle it.

Every verdict except **Can't tell** comes with a quotation, and Amanuensis makes sure those words really are in the source. Choose your sentence on the card to go to it.

Look at the line under the quotation. **Compared with the abstract only** means the full paper couldn't be read, so a detail may be in the paper even if the verdict is **Can't tell**. A title alone is never enough for **Supported**.

**Retracted** and **Concern raised** mark papers with a retraction or an expression of concern in Crossref's or PubMed's records. The mark links to the notice where there is one. It appears when you look a paper up or check it, so run **Check citations** again before you publish.

A check is a reading aid, not proof. Read the source yourself for anything important.

### Papers as evidence

Claude Code and Codex search the web themselves. For local models, Amanuensis also looks for papers when the topic calls for it, and gives the model their abstracts along with the web results. Change this in Settings under **Also search scholarly papers**: **When the topic calls for it**, **Always** or **Never**.

### What a reference lookup shares

- Looking up a reference sends its identifier to the service that holds the record. Finding papers sends your search words. Your name, email and document aren't sent to them.
- Checking citations sends your sentence, its paragraph and the source text to the AI you've chosen.
- Services limit how often they can be asked. arXiv can take ten seconds or more, and OpenAlex allows about 100 searches a day. If one doesn't answer, you get results from the others and a note.

---

## Chat

Press ⌘K and ask a question. The scope menu follows the selection or cursor unless you choose another scope. Check **What’s included?** before sending. A question that shows **Open locally** runs on your files. For model conversations, the configured writer answers. **Request web** can add an external research step. [Privacy and safety](#privacy-and-safety) explains when approval is required.

Scroll up to read earlier messages while a reply arrives. Use the jump to the end button to catch up. Start a new conversation to change subjects. You can reopen a thread from conversation history.

### Replacing what a reply rewrites

When a reply starts with one matching heading, **Preview section replacement** compares the proposed body with the text up to the next heading. This catches edits that only remove material. Read the struck-through passages before choosing **Apply**. Use **Edit** to change the wording first. The heading, its attributes, the opening purpose note and any subsections stay in place. **Close** leaves the manuscript unchanged. If the text already matches, **Already in the document** appears without an insert button.

Use **Preview changes** when a reply contains matching passages, or **Preview a revision** to work from a suggestion. Inspect each change before applying it. If the assistant cannot safely identify a target, select the intended passage and ask for a revision.

### Changing the outline

Use Contents to move a section by dragging its heading. To review a larger change, [open the outline](#the-outline-tab) or ask for coordinated revisions. Check the affected headings before saving.

---

## Previewing

The editor shows headings, figures and equations as you write. To see the document as a reader will, choose **Preview** at the top of the page (⌘⌥P). Margin marks and purpose notes are gone, citations are written out in your citation style, and the reference list is at the end. **Write** goes back to where you were.

- **Look** and **Citation style** are the choices that [Export](#exporting) offers. What you pick here is remembered for the document and used there too.
- Preview opens at the section you were reading, and saves your latest edits first.
- **Print…** prints what you see. **Export…** makes a file.
- If something can't be shown as written, such as a citation with no reference, a line at the top says so.

A preview is the page that Export makes under **Web page**. Word and PDF files have the same content, divided into pages. Like exporting, it needs [Pandoc](https://pandoc.org/installing.html).

---

## Exporting

Click **Export** (the box with an upward arrow in the top bar) to turn the document into a finished file. Amanuensis saves your latest edits first, and the file goes to your browser's downloads.

| Format | What you get |
| --- | --- |
| **Word** | A `.docx` with real headings, captions, footnotes, tables and editable equations |
| **PDF** | Typeset pages with page numbers and bookmarks |
| **Web page** | One HTML file with everything inside it; it works offline |
| **LaTeX** | A `.tex` file, or a `.zip` with its images when it has any |
| **Plain text** | The words, with simple equations written in Unicode |
| **Markdown** | The document itself, or a `.zip` with its images when it has any |

Exporting uses [Pandoc](https://pandoc.org/installing.html) 3 or newer, a free converter you install once (on a Mac with Homebrew: `brew install pandoc`). Markdown works without it. The download button beside **Export** saves the Markdown in one click.

### Choices

- **Look**: **Clean report**, **Academic manuscript** (Times, 12 pt, widely spaced) or **Training handout** (sans serif, colored headings and tables). For Word, **Use your own Word template…** takes any `.docx` and uses its styles, margins, headers and footers.
- **Citation style** (when the document has citations): APA, IEEE, Chicago, Nature, Vancouver, ACM, Harvard or MLA. **Add a style…** takes a `.csl` file; [zotero.org/styles](https://www.zotero.org/styles) has thousands. The reference list goes at the end, under a “References” heading unless you've written one there.
- **Title at the top**, with an **Author** (separate several with `;`) and a **Date**.
- **Names and numbers of parts** (curriculum material) puts “Unit 2: ” or “Lesson 2.1: ” in front of each heading. It's on unless you turn it off.
- **Table of contents** and **Numbered sections**. Word fills in the table of contents when you open the file: choose Yes when it offers to update the fields.
- **Include purpose notes** shows the hidden notes on what each section is for. It's off unless you turn it on.
- **Download images from the web** appears when the document links to images on other sites. Turn it off and they're shown as links instead. Downloading contacts those sites, so Amanuensis first asks you to approve the full list of addresses. In **Local only** nothing is downloaded: the images become links, and the dialog says so.
- **Paper**: US Letter or A4.

Your choices are remembered for each document.

### How PDFs are made

The dialog says what will make the PDF. If you have Typst, Tectonic, XeLaTeX or WeasyPrint, you can choose between them; otherwise Amanuensis uses Chrome, Edge, Chromium or Brave, in the background and without going online. The browser gives the closest match to the look you chose. If a document trips up Typst or LaTeX, Amanuensis uses the browser instead and tells you.

### Things to check

After an export, the dialog lists anything that didn't come out as written: a citation with no reference, an equation that couldn't be converted, a missing image, a reference to a figure that isn't there. The file is still made; fix what matters and click **Export again**.

### Numbers and references

Figures, tables, equations and listings have the numbers you see in the editor, and references to them become links (see [Figures, tables and equations](#figures-tables-and-equations)). With **Numbered sections** off, a reference to a section uses its title.

### What an export can and can't use

Export writes the whole document, including instructor sections and answers. For a copy to give to students, use **Editions**.

Only images in the document's own images folder can go into an export. Scripts and raw LaTeX in a document are left out, simple HTML such as `<br>` and `<sub>` is converted, and settings in its front matter can't make Pandoc read other files, so it's safe to export a document someone sent you.

---

## Activity

The **Behind the scenes** pulse button beside Amanuensis (⌘⌥B) opens the activity log. It shows every exchange between Amanuensis and its AI models and tools, as it happens. It's useful for understanding what Amanuensis is doing, why something is slow, or what exactly it asked.

- Exchanges are grouped by what you did: a paragraph review, a fact-check, a rewrite, an outline proposal.
- For each you can see the exact command that was run, the instructions and prompt sent to the model, the format its answer had to follow, its raw output (streaming in while it works), the final result, how long it took and how many tokens it used.
- For local models it also shows the web searches and page reads that Amanuensis did on the model's behalf.
- The pulse button lights up during requests.
- **Follow** jumps to each new exchange; the corners icon makes the view fill the window; drag the line between the list and the details to resize them (double-click it for the usual size); the bin deletes every entry.
- **Delete one entry** with the × that appears when you point at it, or with the Delete key while it's selected. An entry still in progress can't be deleted. Deleting entries doesn't change your token and cost figures.

Activity keeps up to 400 exchanges in memory. Older finished exchanges expire when the history reaches 32 MiB.

---

## Tokens, cost and limits

In the writing desk, open **Behind the scenes → Usage** for token counts, costs and limits.

- **Subscriptions**: each limit, how much is used, and when it resets. These cover everything on your account, including work outside Amanuensis. Claude reports its figures with each answer, so they're as of your last request here, and appear after the first one. Codex is asked every 15 minutes, which uses none of your allowance; **Refresh** asks at once.
- **Tokens, requests and cost** for today, 7 days, 30 days, or everything, with a chart by provider and tables by model and by kind of work.
- **Would have cost** is what the same work would cost at API prices. You don't pay it: your subscriptions cover it, and local models are free. Claude Code reports its own figure. For Codex, Amanuensis uses OpenAI's list prices, and says so when it doesn't know a model's price; a + after an amount means that some work isn't in it.
- **Paid API spending** is always $0.00, because Amanuensis doesn't use paid APIs.

Requests that were stopped early, such as a review of a paragraph you went on editing, are counted without their tokens, because the tools don't report them. The counts are kept in `data/usage.jsonl`, with none of your text. Delete that file and restart Amanuensis to start again.

---

## Settings and AI backends

Open **Settings** with the gear icon or ⌘,.

### Jobs

Amanuensis does four kinds of work, and each can use a different backend:

| Job | What it does | Advice |
| --- | --- | --- |
| **Watcher** | Reviews paragraphs as you pause | Runs often: a fast or local model is a good fit |
| **Researcher** | Fact-checks and finds evidence | Benefits most from a strong model with web search |
| **Writer** | Rewrites, drafts, outlines, chats, reviews the document | Benefits from a strong model |
| **Figures** | Draws and changes diagrams and illustrations, and designs charts | A stronger model makes fewer mistakes |

**Figures** starts as **Same as Writer**, and follows the Writer until you choose something else. The Writer still suggests figures, writes captions when you click **Suggest**, and draws the diagrams in chat replies.

With Claude Code or Codex doing the figures, each request goes to that service with the passage it draws from, the text around it, and the document's title, description, style notes, and outline. For a chart, it includes the column names and a few example values. The rest of the document isn't sent.

### Backends

| Backend | Uses | Web search |
| --- | --- | --- |
| **Claude Code CLI** | Your Claude subscription, via the `claude` command | Its own |
| **Codex CLI** | Your ChatGPT subscription, via the `codex` command | Its own |
| **Ollama** | Local models, such as `gemma4:12b` | Done for it by Amanuensis |
| **Local server** | oMLX, LM Studio, vLLM or llama.cpp on this machine or your network | Done for it by Amanuensis |
| **Demo** | Canned responses, for trying the interface | None |

Each backend has a **Test** button and a model menu. If you choose **Its own default** for Claude Code or Codex, Amanuensis uses the model set in that tool's own configuration, and shows its name. The model menu lists what each one has: for Ollama and local servers, the models on the server; for Codex, those in its own menu; for Claude Code, the latest of each family (`fable`, `opus`, `sonnet`, `haiku`), since it can't list its models. Choose **Another, by name…** to type any other.

Amanuensis never uses pay-per-token APIs. If your shell has `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` set, they're removed before `claude` or `codex` runs, so those tools always use your subscription. The local-server backend refuses any address that isn't on this machine or your local network.

**Local models and the web.** Ollama and local servers can't browse, so Amanuensis researches for them: the model suggests search queries, Amanuensis searches and reads the top pages, and the model works only from those excerpts. Sources it never saw are dropped. Choose the search service under **Search**: Wikipedia (the default, no key needed; scholarly papers are searched too when the topic calls for it), SearXNG (self-hosted), Brave Search or Tavily (these need a key). A key is kept only for the service you entered it for, so changing the service clears it.

**Local models and speed.** With Gemma 4 12B on a Mac, a paragraph review takes about 6 seconds, and a fact-check (with three web pages of evidence) or an alignment check about 16. The Activity tab shows where the time goes.

**Letting a local model think.** Some local models (Gemma 4, Qwen 3) can reason before they answer. That is off by default: in testing it made Gemma 3–10 times slower for the same answers, and on long fact-checks it could reason in circles for minutes without answering. To try it, turn on **Let the model think** in the Ollama backend's settings.

### Watching

- **Mode**: off, on pauses, or active (see [While you write](#while-you-write)).
- **Pause before reviewing**: how long to wait after you stop typing (1–10 s).
- **Fact-check claims automatically**: turn off to check claims only when you ask.

Settings are saved in `data/settings.json`, readable only by you. Keys are masked whenever they're shown in the browser.

---

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `/` | Slash menu: blocks, equations, figures, citations, outline, and Amanuensis |
| ⌘F | Find in the manuscript in Write, or find and replace in Markdown |
| ⌘G / ⌘⇧G | Next / previous match while Find is open |
| ⌘K | Focus the writing composer |
| Click, ⇧-click or ⌘-click the bar left of a paragraph | Select one paragraph, a run, or several apart |
| ⌘J | Continue writing |
| ⌘⇧↵ | Review the paragraph at the cursor |
| ⌘⇧E | Research the selection or paragraph |
| ⌘⇧F | Fact-check the selection |
| ⌘↵ | Accept the open proposal |
| Esc | Close the open proposal |
| ⌘S | Save now |
| ⌘. | Focus mode |
| ⌘/ | Markdown view, and back to writing |
| ⌘⌥P | Preview, and back to writing |
| ⌘\\ | Toggle Contents or the document library |
| ⌘⌥B | Behind the scenes, and back to the previous view |
| ⌘⇧P | Open Help → Browse all tools in Write |
| ⌘, | Settings |

On Windows and Linux, use Ctrl in place of ⌘.

---

## Files and Pandoc

Documents are plain Markdown files in the `documents` folder of the project (set `AMANUENSIS_DOCS` to keep them elsewhere). You can edit them with any other tool; Amanuensis picks up the changes.

Each file starts with YAML front matter:

```yaml
---
title: "Git branching workshop"
mode: curriculum
purpose: "A half-day workshop that teaches junior developers branching and pull requests"
audience: Junior developers who can commit and push
style-notes: British spelling
references:
  - id: pro-git
    type: webpage
    title: Pro Git, 2nd edition
    URL: https://git-scm.com/book
---
```

The body is Markdown with `$…$` and `$$…$$` math, `[@key]` citations, and hidden section notes. These are the conventions Pandoc uses, so besides [Exporting](#exporting) from Amanuensis you can run Pandoc yourself:

```sh
pandoc documents/my-doc.md --citeproc -o my-doc.docx
```

Alongside your documents, the folder holds `assets/` (images), `.amanuensis/` (history, notes, libraries) and `.trash/`. Back them up together.

**Print…** in [Preview](#previewing) prints the finished document. Printing from your browser (⌘P) while you write gives a clean printout without the interface or section notes.

---

## Troubleshooting

**"Can't find the `claude` command" (or `codex`).** Install the tool and make sure it's on your PATH, then press **Test** in Settings.

**The `claude` backend fails with a login error.** Run `claude` in a terminal and log in, then try again.

**Ollama: "model is not pulled".** Run `ollama pull <model>`, for example `ollama pull gemma4:12b`, or pick an installed model in Settings.

**A ⚠ in the status bar about an AI or its model.** The AI chosen for one of the jobs can't be reached, or its model isn't installed. The message says which and what to do; click it to open Settings. It's checked when Amanuensis opens, when you change settings, and when you come back to the window.

**"This is too long for…"** A local model can only take in so much at once, and some servers silently drop the beginning of anything longer. Amanuensis estimates the length and stops instead. Work on a shorter part, choose Claude or Codex for that job, or give the model more room: for Ollama models that keep to a set size, start Amanuensis with `AMANUENSIS_OLLAMA_CTX` set to a larger number, such as `AMANUENSIS_OLLAMA_CTX=65536 npm run dev`. (Ollama's MLX models, such as Gemma 4 on a recent Mac, already use all the room they have.)

**Local server: "needs an API key".** oMLX and some other servers require a key; enter it in the backend's settings.

**Suggestions stopped appearing.** Check the status bar: watching may be off. Also check that the paragraph reads as finished; in "on pauses" mode, half-written sentences are left alone.

**Something is slow or fails.** Open Behind the scenes (⌘⌥B) to see the exact request, the model's raw output and any error.

**A document changed unexpectedly.** ⌘Z undoes edits while the document is open, and [History](#history) has earlier versions. Deleted documents are in the **Trash**.
