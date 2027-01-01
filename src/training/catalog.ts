import { ids, tools, tourFor, type CapabilityId } from "../lib/capabilities";
type Target = { selector: string; contains?: string };
type Action =
  | { kind: "write"; value: string }
  | { kind: "pick" | "click" | "type" | "choose"; target: Target; value?: string }
  | { kind: "warning" };
export type Step = { preview: string; title: string; text: string; target: Target; actions: Action[] };
export const groups = ["Start here", "Writing and revision", "Curriculum", "Advanced", "Quick tours"] as const;
export type Tour = { group: (typeof groups)[number]; id: string; version: number; title: string; steps: Step[] };
const find = (selector: string, contains?: string): Target => ({ selector, contains });
const click = (selector: string, contains?: string): Action => ({
  kind: "click",
  target: find(selector, contains),
});
const type = (selector: string, value: string): Action => ({ kind: "type", target: find(selector), value });
const choose = (selector: string, value: string): Action => ({ kind: "choose", target: find(selector), value });
const step = (
  preview: string,
  title: string,
  text: string,
  where: string | Target,
  ...actions: Action[]
): Step => ({
  preview,
  title,
  text,
  target: typeof where === "string" ? find(where) : where,
  actions,
});
const write = (value: string): Action => ({ kind: "write", value });
const pick = (title: string): Action => ({ kind: "pick", target: find(".slash button", title) });
const ask = (q: string) => type("#workspace-ask", q);
const send = click(".desk-send:not(:disabled)");
const finder = [click('[popovertarget="help-menu"]'), click("#help-menu button", "Browse all tools")];
const query = '[aria-label="Search tools"]';
const sequence = '[aria-label="Lesson sequence"]';
const lab = "Resolve the packing slip";
const lesson = "Give every fact a home";

// Keep IDs stable. Bump a tour's version when its content or sequence changes.
export const tours: Tour[] = [
  {
    id: "first",
    group: "Start here",
    version: 2,
    title: "Build your first course",
    steps: [
      step(
        "",
        "Can we make a bigger shadow?",
        "Imagine teaching a five-minute science class with a lamp, a paper star and a wall. We’ll start with an empty desk and build one lesson, a learning outcome and a quick experiment.",
        ".sidebar .new-doc",
      ),
      step(
        "Open New document and name the course.",
        "Name the course",
        "Light and Shadow is the title of the whole course. It belongs above the first unit. The cards below tell the desk what kind of document we’re writing.",
        '.modal input[placeholder="Title"]',
        click(".sidebar .new-doc"),
        type('.modal input[placeholder="Title"]', "Light and Shadow"),
      ),
      step(
        "Choose Curriculum and set the level to Course.",
        "Choose a structure",
        "The Course setting puts units at the top of the outline, with lessons inside them. We’ll leave the optional description empty so we can write the course by hand.",
        ".newdoc-level",
        click(".mode-card", "Curriculum"),
        click(".newdoc-level button", "Course"),
      ),
      step(
        "Choose Create to open a blank page.",
        "Start on the first line",
        "The course title is in place. On a blank line, a slash opens a list of commands. We’ll use one to tell the editor that the next line names a unit.",
        ".page .ProseMirror",
        click(".modal-actions .btn-primary", "Create"),
      ),
      step(
        "Type /unit to find the Unit heading command.",
        "Find the right kind of heading",
        "The menu narrows as you type. A Unit heading gives this part a place in Contents and a number that follows it if you rearrange the course.",
        ".slash",
        write("/unit"),
      ),
      step(
        "Choose Unit heading and type “Making shadows”.",
        "Add a unit",
        "The desk supplies the unit number. We only typed the name. A unit groups related lessons. This one will hold a single experiment.",
        ".ProseMirror h1",
        pick("Unit heading"),
        write("Making shadows"),
      ),
      step(
        "Press Enter and use /lesson to add the lesson title.",
        "Give the lesson a question",
        "The lesson now sits inside Unit 1. Its title asks a question the class can answer by moving the star. What should learners be able to do afterward?",
        ".ProseMirror h2",
        write("\n/lesson"),
        pick("Lesson heading"),
        write("How can we make the shadow bigger?"),
      ),
      step(
        "Add “Learning outcomes” and one bullet below the lesson.",
        "Describe what success looks like",
        "The desk recognizes a list after Learning outcomes. Predicting the result gives us something observable to check. Use a dash and a space to start a bullet.",
        ".ProseMirror ul",
        write("\nLearning outcomes\n- Predict how moving the star toward the lamp changes its shadow."),
      ),
      step(
        "Leave the list and add an experiment.",
        "Give learners a way to test it",
        "We used Enter twice to leave the list. The lamp and wall stay put so the class can test one change. Asking for a prediction first connects the task to the outcome.",
        find(".ProseMirror p", "Trace the shadow"),
        write(
          "\n\nTrace the shadow on the wall. Predict what will happen, then move the star closer to the lamp. Does the new shadow reach beyond the outline?",
        ),
      ),
      step(
        "Open Learning outcomes to check the new course.",
        "Check what the desk recognized",
        "The outcome belongs to the lesson. “Missing confirmed links” means we haven’t linked the experiment to it yet. Try Trace a learning outcome to see how those links work.",
        ".desk-outcome",
        click(".contents-toggle"),
        click(".course-index"),
      ),
    ],
  },
  {
    id: "desk",
    group: "Start here",
    version: 6,
    title: "Find your way around the desk",
    steps: [
      step(
        "",
        "Meet the gallery",
        "Two prints have the same title. Which one should the courier take? We’ll find the lab that asks students to solve this puzzle, then see how the assistant follows us there.",
        ".ProseMirror h1",
      ),
      step(
        "Open Contents from the top left.",
        "Open the outline",
        "Contents opens over the page. Pin it to keep it alongside your manuscript while reorganizing lessons. We’ll leave it unpinned for a quick jump.",
        ".contents-header",
        click(".contents-toggle"),
      ),
      step(
        "Search Contents for “Resolve the packing slip”.",
        "Find a passage",
        "The search field in Contents now contains the lab title. The matching result is inside Unit 1. You can also search for words in the body of a passage.",
        ".contents .desk-find",
        type(".desk-find input", lab),
      ),
      step(
        "Open the matching lab in Write.",
        "Jump straight to the lab",
        "The drawer closes. Write centers the lab and flashes yellow. The location at the foot of Write follows the cursor. Click it to reopen Contents.",
        ".current-location",
        click(".contents nav button", lab),
      ),
      step(
        "Use Back in the top toolbar.",
        "Return to your starting point",
        "Back returns to the passage you left. Your writing stays intact. Hover over Forward to see where it will take you.",
        ".topbar .navigation-arrows",
        click('.topbar button[aria-label="Back"]'),
      ),
      step(
        "Use Forward to revisit the lab.",
        "Continue from the lab",
        "Forward restores the lab. A new jump from an earlier stop starts a different path. Inside a map, its own pair of arrows follows the cards you inspect.",
        ".current-location",
        click('.topbar button[aria-label="Forward"]'),
      ),
      step(
        "Reopen Contents from the location and pin it.",
        "Keep the outline in view",
        "The colored pills match Write. Green marks practice and amber marks assessments. Pinning keeps the outline open for repeated jumps. The divider adjusts its width.",
        ".contents .leaf.current",
        click(".current-location"),
        click(".contents-pin"),
      ),
      step(
        "Unpin Contents and close the drawer.",
        "Go back to writing",
        "Unpin returns to the temporary drawer. Close it with the ×, Escape or a click outside. A pinned outline returns after a reload until you unpin it.",
        ".contents-toggle",
        click(".contents-pin"),
        click(".close-contents"),
      ),
      step(
        "Look at how the assistant follows the passage.",
        "Work from the passage",
        "The lab offers a readiness check and a beginner’s perspective. A lesson would offer help with pacing instead. Help → Browse all tools opens the full directory.",
        ".desk-starters",
      ),
      step(
        "Open the circled question mark, choose Browse all tools and search for assessment.",
        "Find a specialist tool",
        "Search by what you want to do. Here, searching for assessment shows several ways to check what learners can demonstrate.",
        ".desk-finder",
        ...finder,
        type(query, "assessment"),
      ),
    ],
  },
  {
    id: "write-find",
    group: "Start here",
    version: 1,
    title: "Find and select a phrase in Write",
    steps: [
      step(
        "",
        "Which key did I mean?",
        "The gallery course mentions primary keys in many places. We’ll find one occurrence in the manuscript and select it for a closer look.",
        '[aria-label="Find in manuscript"]',
      ),
      step(
        "Open Find and look for primary key.",
        "Find in the manuscript",
        "The magnifying glass and ⌘F open the same search. The count includes headings, tables and code. The location below the filters identifies the current passage.",
        ".write-find",
        click('button[aria-label="Find in manuscript"]'),
        type(".write-find input", "primary key"),
      ),
      step(
        "Move to the next occurrence.",
        "Follow the orange highlight",
        "Orange marks the current match. Other matches are yellow. Press Enter to go forward or Shift and Enter to go back.",
        ".ProseMirror .write-current",
        click('.write-find button[title^="Next match"]'),
      ),
      step(
        "Select just the matching words.",
        "Keep the passage in focus",
        "Select match closes Find and selects the phrase in Write. You can type a replacement or ask a question about this selection. Escape closes Find with the original selection intact.",
        ".desk-input",
        click(".write-find .select-hit"),
      ),
    ],
  },
  {
    id: "live-flow",
    group: "Writing and revision",
    version: 5,
    title: "See how an answer is built",
    steps: [
      step(
        "",
        "Which checks support an answer?",
        "A lab asks students to judge the curator’s proposals. We’ll follow the checks that tell us whether they have practiced enough, without sending the lab to a model.",
        ".flow-toggle",
      ),
      step(
        "Go to the lab and switch on Live flow.",
        "See the possibilities",
        "Dashed arrows show tools available for this passage. Moving from a lesson to a lab changes the suggestions.",
        ".live-flow",
        click(".contents-toggle"),
        type(".desk-find input", "Test the curator"),
        click(".contents nav button", "Test the curator"),
        click(".flow-toggle"),
      ),
      step(
        "Ask whether the class is ready.",
        "Preview the route",
        "The question points to Lab readiness. This preview changes as you type. Nothing has run yet.",
        ".live-flow",
        ask("Are my students ready for this lab?"),
      ),
      step(
        "Run the local check.",
        "Follow the solid arrows",
        "Six findings feed the answer, including definitions and earlier practice. Each box opens the supporting detail.",
        find(".live-flow", "Earlier practice"),
        send,
      ),
      step(
        "Inspect earlier practice.",
        "Read the evidence",
        "A definition alone doesn’t show that learners practiced a skill. Read which terms have earlier exercises. If you later ask a model about these findings, the graph will show the specific results it requests.",
        ".live-flow .live-detail",
        click(".live-flow button", "Earlier practice"),
      ),
      step(
        "Expand the diagram.",
        "Compare the findings",
        "This request shows the question, the local rule and the tool that ran. The inspector compares definitions and practice. Underlines in the legend identify the selected card’s color and icon. A dashed arrow offers another tool you can explore.",
        ".lf-inspector",
        click(".live-flow .live-caption button", "Expand"),
      ),
      step(
        "Switch to All capabilities.",
        "Find related tools",
        "The middle column shows what Lab readiness can report. Select a finding to see related tools. Solid arrows highlight findings in this request.",
        ".lf-columns",
        click(".lf-tabs button", "All capabilities"),
      ),
      step(
        "Trace earlier practice across the tool map.",
        "See the bigger picture",
        "The overview groups the available tools by purpose. Highlighted tools can help you investigate practice. Browsing the map never sends a question to a model.",
        ".lf-overview-tip",
        click(".expanded .react-flow__node button","Earlier practice"),
        click(".lf-filters button","Overview"),
      ),
      step(
        "Highlight the tools that use AI.",
        "Separate possibilities from activity",
        "A wand marks optional AI. The gear marks local code. Hover over an icon or select a card to see its meaning. Lab readiness ran in local code. In This request, the same switch highlights recorded calls and distinguishes local AI from cloud AI. You can return to this map from Help → Browse all tools → View as map.",
        ".lf-report",
        click(".lf-focus"),
      ),
      step(
        "Select Optional AI in the legend.",
        "Pick out one kind of card",
        "The wand selects every card with an optional model action. The count includes the selected tool shown again above the categories. Choose another icon or color to switch groups. Choose the same one again to clear it.",
        ".lf-legend",
        click(".lf-symbols button", "Optional AI"),
      ),
      step(
        "Inspect Explore connections.",
        "Which model would answer?",
        "The graph runs on your computer. Configured model shows which writer could answer a follow-up. In your own document, Review model access lets you check a local connection. This tour uses simulated replies.",
        ".lf-inspector .lf-model-access",
        click(".lf-category button", "Explore connections"),
      ),
      step(
        "Expand Technical details.",
        "See what the writer could read",
        "The local index separates definitions from uses and requirements. Ask about findings lets a model request one offered finding per round. Opening these details sends nothing.",
        ".lf-inspector details",
        click(".lf-inspector summary", "Technical details"),
      ),
    ],
  },
  {
    id: "revision",
    group: "Start here",
    version: 3,
    title: "Revise a passage and inspect the reply",
    steps: [
      step(
        "",
        "Start with the opening",
        "Two prints match a packing slip. Could the opening ask the reader to decide which to send? We’ll try a revision, keep the original and inspect the model exchange.",
        find(".desk-starters button", "Revise section"),
      ),
      step(
        "Choose Revise section to prepare the request.",
        "Check the local model",
        "Nothing has been sent. This tab needs your confirmation before using a local model. The tour uses a simulated one.",
        ".desk-permission",
        click(".desk-starters button", "Revise section"),
      ),
      step(
        "Open Review model access.",
        "Decide who controls it",
        "Only confirm a server you control and know operates offline. The practice model here lives entirely inside the tour.",
        ".privacy-dialog[open]",
        click(".desk-permission button"),
      ),
      step(
        "Confirm the simulated model and return to the draft.",
        "Read before sending",
        "Confirmation leaves the wording and scope intact. Edit the request if you like. Press Enter or use the arrow to send it.",
        ".desk-input",
        click(".privacy-dialog button", "I control this model"),
        click(".privacy-dialog button", "Done"),
      ),
      step(
        "Send the practice request and compare the reply.",
        "Compare the wording",
        "The scripted reply asks a question earlier. Is that worth the extra words? You can refine an edit, apply it or discard it.",
        ".desk-revision .diff-view",
        send,
      ),
      step(
        "Ignore the edit and locate the activity button.",
        "Keep the original",
        "Ignore leaves the opening alone. Apply saves one change, and Edit lets you adjust it first. The activity button shows the exchanges behind the proposal.",
        ".desk-activity",
        click(".desk-revision button", "Ignore"),
      ),
      step(
        "Open Behind the scenes to inspect the exchange.",
        "Look behind the scenes",
        "Check the model, timing, prompt and response here. This exchange was scripted. Real exchanges can contain sensitive manuscript text.",
        ".bs-d-head",
        click(".desk-activity"),
      ),
    ],
  },
  {
    id: "concepts",
    group: "Writing and revision",
    version: 3,
    title: "Follow a concept to its definition",
    steps: [
      step(
        "",
        "Will readers recognize a primary key?",
        "A lab expects readers to choose a key. Before adding another explanation, find the first definition and check what the lab assumes.",
        ".desk-input",
      ),
      step(
        "Type a question about primary keys.",
        "Ask about a term",
        "Where did we introduce primary keys? This kind of question can open a local graph without consulting a model.",
        ".desk-input",
        ask("Where do I introduce primary keys?"),
      ),
      step(
        "Open the local graph for primary key.",
        "Read the arrows",
        "Follow each arrow from a passage to the concept. Defines marks an explanation. Uses marks a passage that relies on it.",
        ".companion .atlas-map",
        send,
      ),
      step(
        "Find the location beside the heading in the answer.",
        "Read a heading citation",
        "The pill beside “Put candidate keys on trial” matches Write. It puts the definition in Unit 1, Lesson 1, Topic 2. Click a pill to jump to the highlighted heading.",
        ".companion .desk-graph p .heading-cite",
      ),
      step(
        "Expand the graph to see the surrounding passages.",
        "See more passages",
        "Expand the graph for a wider view. Look for the definition in Put candidate keys on trial.",
        ".modal .atlas-map",
        click(".desk-graph button", "Expand"),
      ),
      step(
        "Follow a Defines arrow back to the text.",
        "Return to the words",
        "Choose the passage on the graph. Read the definition in context before changing any examples that depend on it.",
        find(".ProseMirror h3", "Put candidate keys on trial"),
        click(".modal .atlas-map button", "Put candidate keys on trial"),
      ),
    ],
  },
  {
    id: "outcomes",
    group: "Curriculum",
    version: 3,
    title: "Trace a learning outcome",
    steps: [
      step(
        "",
        "Start with one lesson",
        "Students must defend their choice of a key. We’ll trace that promise from the Learning outcomes button in Contents to the lab where they practice it.",
        ".contents-toggle",
      ),
      step(
        "Open Learning outcomes from Contents.",
        "Check the promise",
        "This outcome asks students to defend a primary key. Look for more than an exercise that asks them to name one.",
        ".desk-outcome",
        click(".contents-toggle"),
        click(".course-index"),
      ),
      step(
        "See which activities connect to this outcome.",
        "Read the evidence",
        "Teaching and practice point into the outcome. Form and Sum lead to formative and summative assessments. Counts represent confirmed links.",
        ".companion .atlas-map",
      ),
      step(
        "Expand the graph to see individual passages.",
        "Open the full graph",
        "Expand the graph to see the individual passages behind each count. Follow the practice link for the packing slip.",
        ".modal .atlas-map",
        click(".desk-graph button", "Expand graph"),
      ),
      step(
        "Follow the practice link to the lab.",
        "Check the activity",
        "Here is the lab. Would a response that names a column without defending the choice satisfy the outcome?",
        find(".ProseMirror h3", lab),
        click(".modal .atlas-map button", lab),
      ),
    ],
  },
  {
    id: "order",
    group: "Curriculum",
    version: 2,
    title: "Try a different lesson order",
    steps: [
      step(
        "",
        "Can we teach decomposition earlier?",
        "You want to move Give every fact a home to the start of the course. Try the move in a preview and see which terms students would meet too late.",
        ".desk-input",
      ),
      step(
        "Type “what-if planning” in the assistant.",
        "Make a working copy",
        "Ask for what-if planning. The canvas lets you experiment with a sequence while the manuscript stays unchanged.",
        ".desk-input",
        ask("what-if planning"),
      ),
      step(
        "Open the lesson sequence.",
        "Find the prerequisites",
        "Each column is a unit. Arrows run from the lesson that defines a term to a lesson that needs it.",
        sequence,
        send,
      ),
      step(
        "Filter the graph to Give every fact a home.",
        "Isolate a dependency",
        "Choose Give every fact a home. The lesson depends on grain and primary key, both introduced by Two artists, one name.",
        sequence + " details",
        choose(sequence + " select", lesson),
      ),
      step(
        "Select that lesson for a trial move.",
        "Move the lesson earlier",
        "Drag a lesson onto its neighbor, or select its card as shown here. Place before will move it ahead of the first lesson.",
        ".prod-grid .prod-box",
        click(".prod-tile button", lesson),
      ),
      step(
        "Place it before the opening lesson.",
        "Read the consequences",
        "The red arrow points back to a lesson that now needs terms too early. The warnings also include possible dependencies from mentions.",
        sequence,
        click(".prod-tile button", "Place before"),
      ),
      step(
        "Undo the move.",
        "Undo the experiment",
        "Undo move restores the previous sequence. In your own manuscript, review the preview before applying an order you want to keep.",
        sequence + " [aria-live]",
        click(sequence + " button", "Undo move"),
      ),
    ],
  },
  {
    id: "load",
    group: "Curriculum",
    version: 3,
    title: "Spot a jump in concept load",
    steps: [
      step(
        "",
        "How much is new at once?",
        "A learner has just met several kinds of keys. Look for a demanding stretch of instruction, then check whether the next lab gives them practice.",
        ".desk-input",
      ),
      step(
        "Ask “Is this lesson too dense?” in the assistant.",
        "Look for unfamiliar terms",
        "The label below your question says Open locally. Amanuensis matched your words to Concept load. Pressing Enter opens the tool without sending anything to a model.",
        ".desk-input",
        ask("Is this lesson too dense?"),
      ),
      step(
        "Open the heatmap.",
        "Read the heatmap",
        "Read left to right. Darker tiles combine unfamiliar terms, prerequisite depth and terms waiting for practice. The score describes the text.",
        ".load-map",
        send,
      ),
      step(
        "Select the topic on candidate keys.",
        "Inspect a topic",
        "Choose the topic about candidate keys. Check what is new and which terms the next activity should revisit.",
        ".production article",
        click('.load-map [aria-label*="Put candidate keys on trial"]'),
      ),
      step(
        "Select the next lab to compare its practice.",
        "Check what practice clears",
        "Now select the packing slip lab. Compare the terms practiced here with the ones still waiting. Check the actual instructions before adding work.",
        find(".production article", lab),
        click('.load-map [aria-label*="Resolve the packing slip"]'),
      ),
    ],
  },
  {
    id: "readiness",
    group: "Curriculum",
    version: 4,
    title: "Check preparation before a lab",
    steps: [
      step(
        "",
        "Is the class ready?",
        "The gallery lab asks students to test proposed placements. Before writing more instruction, check what students have seen and practiced.",
        ".desk-input",
      ),
      step(
        "Go to the curator’s lab.",
        "Start with the task",
        "The task has no Requires line. Look for clues in the lesson that introduces the associative table.",
        find(".ProseMirror h3", "Test the curator"),
        click(".contents-toggle"),
        type(".desk-find input", "Test the curator"),
        click(".contents nav button", "Test the curator"),
      ),
      step(
        "Ask whether the class is ready.",
        "Check the scope",
        "The assistant recognizes a local check. It can use the text and saved links without asking a model.",
        ".desk-input",
        ask("Are my students ready for this lab?"),
      ),
      step(
        "Run the local check.",
        "Read the finding",
        "A matching term is a clue. Read the earlier exercise to decide whether it really prepares students for this task.",
        ".investigation",
        send,
        choose("[aria-label='Task to check']", "Test the curator"),
      ),
      step(
        "Ask where students practiced the material.",
        "Stay with the lab",
        "A follow-up uses the same task, even if you have moved the cursor. Try asking about concept load or which outcome the task supports.",
        ".desk-recheck",
        ask("Where did they practice that?"),
        send,
      ),
      step(
        "Compare the findings with the opening check.",
        "See what changed",
        "We haven’t edited the course yet. After a change or undo, this comparison shows what appeared or disappeared. The same question works for the other five checks.",
        find(".desk-recheck", "opening check"),
        ask("What changed?"),
        send,
      ),
      step(
        "Find the model access notice below the findings.",
        "The check worked without a model",
        "A second opinion is optional. The notice names the local model that needs confirmation. You can keep using the local checks without granting access.",
        ".investigation .desk-reader-controls",
      ),
      step(
        "Open Review model access.",
        "Check who controls the model",
        "The practice model is simulated. In your own work, confirm only a server you control and know runs offline without forwarding prompts.",
        ".privacy-dialog[open]",
        click(".investigation .desk-reader-controls button", "Review model access"),
      ),
      step(
        "Confirm the practice model and limit it to two results.",
        "Decide how much to share",
        "Confirming access opens the question for review. Inspect the available material and choose Ask about findings when ready. We’ll stop here without sending anything.",
        ".investigation .desk-reader select",
        click(".privacy-dialog button", "I control this model"),
        click(".privacy-dialog button", "Done"),
        choose(".investigation .desk-reader select", "2"),
      ),
      step(
        "Show the connections.",
        "Follow the evidence",
        "Dashed lines mark inferences. Follow a passage to verify the match. You can preview a warm-up separately or write it yourself.",
        ".investigation .atlas-map",
        click(".investigation summary", "Show connections"),
      ),
    ],
  },
  {
    id: "lab",
    group: "Curriculum",
    version: 2,
    title: "Try a lab as a beginner",
    steps: [
      step(
        "",
        "Can a beginner start the lab?",
        "Imagine a student has read only the material before the gallery lab. Inspect that reading and see what a simulated beginner would do with the ambiguous packing slip.",
        ".desk-input",
      ),
      step(
        "Type “simulate this lab” in the assistant.",
        "Choose a learner’s perspective",
        "Ask the desk to simulate a lab. The model should attempt the instructions with the material available up to that task.",
        ".desk-input",
        ask("simulate this lab"),
      ),
      step(
        "Open the simulator and select the packing slip lab.",
        "Pick the lab",
        "Select Resolve the packing slip and give the learner a starting profile. Check whether the profile assumes too much.",
        ".production textarea",
        send,
        choose(".production label select", lab),
      ),
      step(
        "Expand the reading available to the learner.",
        "Inspect the reading",
        "Open the student reading. Later lessons and marked answer keys are excluded. Look for unmarked solutions or sensitive content before sending.",
        ".production details pre",
        click(".production details summary", "Inspect student"),
      ),
      step(
        "Run the simulation with a scripted reply.",
        "Review the attempt",
        "This reply is scripted for training. In a real attempt, verify the first claimed blocker against the text before revising the lab.",
        ".production article",
        click(".production button", "Try lab"),
      ),
    ],
  },
  {
    id: "assessment",
    group: "Curriculum",
    version: 2,
    title: "Check assessment quality",
    steps: [
      step(
        "",
        "Is naming a key enough?",
        "The lesson asks students to defend a choice. Check whether an assessment could give full credit to someone who only names a column.",
        ".desk-input",
      ),
      step(
        "Type “assessment quality” in the assistant.",
        "Ask what the assessment measures",
        "Open assessment quality to compare the reasoning in an outcome with the work the learner must submit.",
        ".desk-input",
        ask("assessment quality"),
      ),
      step(
        "Open the assessment comparison.",
        "Verify the pairing",
        "Choose an assessment and a learning outcome. A check mark identifies a confirmed link. Switching the comparison leaves links unchanged.",
        ".production label select",
        send,
      ),
      step(
        "Look at the reasoning each task requires.",
        "Compare the verbs",
        "Defending a choice calls for evidence. Could someone earn full credit by simply identifying a key? Use these verb matches as starting points.",
        ".production .prod-grid",
      ),
      step(
        "Locate the optional second reading.",
        "Make your own judgment",
        "The local analysis stops here. Request a second reading would send this comparison and manuscript context to your selected model.",
        find(".production button", "Request a second reading"),
      ),
    ],
  },
  {
    id: "return",
    group: "Start here",
    version: 2,
    title: "Pick up where you left off",
    steps: [
      step(
        "",
        "Return to a lesson",
        "You left the packing slip lab two hours ago. The course has reopened at the beginning. We’ll use Last visit to find your place. Hover over the time in your own desk for the exact date.",
        ".desk-thought time",
      ),
      step(
        "Return to the last passage in this sample.",
        "Recover your place",
        "Return to passage finds the lab again. The desk can also suggest a later activity to revisit after you change a definition.",
        find(".ProseMirror h3", lab),
        click(".desk-thought button", "Return to passage"),
      ),
    ],
  },
  {
    id: "memory",
    group: "Writing and revision",
    version: 2,
    title: "Review a teaching convention",
    steps: [
      step(
        "",
        "Spot a recurring edit",
        "In this practice copy two edits replaced objective with learning outcome. The desk suggests a convention. You decide whether to keep it.",
        find(".desk-thought button", "Review convention"),
      ),
      step(
        "Open Review convention and inspect the supporting edits.",
        "Check the examples",
        "Review the two earlier choices. Were they specific to this course or should the same wording apply to other courses?",
        ".production article",
        click(".desk-thought button", "Review convention"),
        click(".production summary", "Based on"),
      ),
      step(
        "Check which documents the rule would affect.",
        "Set a boundary",
        "The rule is editable. Leave the scope at Document to limit it to this manuscript. Only saved rules accompany future writing requests.",
        '[aria-label="Rule scope"]',
      ),
    ],
  },
  {
    id: "plan",
    group: "Writing and revision",
    version: 3,
    title: "Coordinate edits across sections",
    steps: [
      step(
        "",
        "One idea, two edits",
        "You want the opening decision to carry into the course. Prepare a coordinated plan, compare two proposed changes and keep only the one you like.",
        ".desk-input",
      ),
      step(
        "Request changes to the lesson and its exercises.",
        "Give the change a purpose",
        "Ask for a change that touches two parts of the course. The desk recognizes the wider scope and prepares a plan locally.",
        ".desk-input",
        ask("Move the opening question into lesson 1 and update the affected exercises."),
      ),
      step(
        "Open the plan request and narrow its scope.",
        "Refine the brief",
        "Here we narrow the request to the prologue and orientation before generating a plan. Review the selected model and scope first.",
        '[aria-label="Revision request"]',
        send,
        type(
          '[aria-label="Revision request"]',
          "Ask which print to release in the opening. Revisit the decision in the field kit.",
        ),
      ),
      step(
        "Generate two example edits for review.",
        "Read the proposed edits",
        "This scripted plan suggests a question in the opening and a prediction in the field kit. Each edit has its own reason and comparison.",
        ".production article .diff-view",
        click(".production button", "Generate plan"),
      ),
      step(
        "Apply just the opening change to the preview.",
        "Keep just one",
        "Apply puts the first change in the preview. Edit lets you adjust a change before including it. Ignore leaves it out. Saving the preview updates the manuscript.",
        find(".production summary", "Refine this plan"),
        click(".production article button", "Apply"),
        click(".production article button", "Ignore"),
      ),
    ],
  },
  {
    id: "debug",
    group: "Curriculum",
    version: 2,
    title: "Investigate a course warning",
    steps: [
      step(
        "",
        "Where might a lesson fall short?",
        "You are reviewing the course before teaching it. Find one concern, decide how much to change and see how to prepare a repair without committing to it.",
        ".desk-input",
      ),
      step(
        "Type “curriculum debugger” in the assistant.",
        "Run a local check",
        "Course checks look for missing teaching, weak connections and timing problems. Start by asking for the curriculum debugger.",
        ".desk-input",
        ask("curriculum debugger"),
      ),
      step(
        "Run the checks and find the list of concerns.",
        "Choose a lead",
        "Read a flagged issue in its teaching context. An intentional exception may need no change.",
        find(".production strong", "checks need attention"),
        send,
      ),
      step(
        "Look at the options for the first warning.",
        "Compare repair strategies",
        "Local repair asks for a small change in place. Restructure considers order and workload. Either opens a request you can edit.",
        find(".production button", "Local repair"),
      ),
      step(
        "Choose Local repair to prepare a request.",
        "Review the request",
        "The plan is still a draft. Check what the issue means before asking a model to generate edits.",
        '[aria-label="Revision request"]',
        click(".production button", "Local repair"),
      ),
    ],
  },
  {
    id: "math",
    group: "Advanced",
    version: 2,
    title: "Recalculate the course timetable",
    steps: [
      step(
        "",
        "Does the timetable still add up?",
        "The number of class meetings may change. Test one alternative and see how a single input can update both the timetable and its answer key.",
        ".desk-input",
      ),
      step(
        "Type “live calculations” in the assistant.",
        "Start with a formula",
        "Seven one-hour lessons plus a two-hour project make nine hours. See how this course keeps the written timetable in sync.",
        ".desk-input",
        ask("live calculations"),
      ),
      step(
        "Open the formula behind the timetable.",
        "Read the inputs",
        "The program defines the inputs and calculates totalHours. Choose a variable to test and an output to watch.",
        '[aria-label="Experiment program"]',
        send,
      ),
      step(
        "Select a different number of meetings.",
        "Try another value",
        "Each bar represents a possible input. Choose a different number of meetings and check the effect on the written timetable.",
        ".production .prod-bars",
        click(".production .prod-bars button:last-child"),
      ),
      step(
        "Read the recalculated line in context.",
        "Verify the answer",
        "Check the live manuscript and calculated answer key. Reset sweep returns to the original values without editing the course.",
        ".production article[aria-live]",
      ),
    ],
  },
  {
    id: "conflicts",
    group: "Writing and revision",
    version: 2,
    title: "Compare conflicting statements",
    steps: [
      step(
        "",
        "Can an artist have two identifiers?",
        "Two passages in this practice copy give opposite answers. Find them, compare their meaning and decide whether you need a second reading.",
        ".desk-input",
      ),
      step(
        "Type “contradictions” in the assistant.",
        "Investigate a disagreement",
        "In this copy, the opening and field kit disagree about whether an artist can have two identifiers. Run a local wording check.",
        ".desk-input",
        ask("contradictions"),
      ),
      step(
        "Read both conflicting passages together.",
        "Read both passages",
        "Compare the quotations. An artist could have two identifiers in different systems. Decide whether the passages refer to the same situation.",
        ".production article",
        send,
      ),
      step(
        "Locate the optional model review.",
        "Decide whether to go further",
        "Compare meanings requests a second reading of the manuscript from a model. The local comparison above used no model.",
        find(".production button", "Compare meanings"),
      ),
    ],
  },
  {
    id: "impact",
    group: "Advanced",
    version: 2,
    title: "Follow a changed number through the text",
    steps: [
      step(
        "",
        "A longer project",
        "We allowed fifteen extra minutes for a project. The table is up to date. Find a sentence that still gives students the old deadline.",
        ".desk-input",
      ),
      step(
        "Type “evidence propagation” in the assistant.",
        "Start from a checkpoint",
        "A project used to take 105 minutes. We changed its table entry to 120 minutes in this practice copy. What else needs attention?",
        ".desk-input",
        ask("evidence propagation"),
      ),
      step(
        "Open the graph of possible effects.",
        "Find the repeated value",
        "The graph connects a changed cell to text that repeats the old value and conclusions that may depend on it.",
        '.course-view [aria-label="Possible effects"]',
        send,
      ),
      step(
        "Check the old and new durations.",
        "Check the reasoning",
        "The old duration is still in the instructions. Check the units and meaning before choosing any replacements.",
        find(".course-view article", "105 → 120"),
      ),
      step(
        "Locate the checkpoint control without replacing it.",
        "Keep the comparison",
        "Updating the checkpoint replaces the baseline. Wait until you have reviewed the consequences of the change.",
        find(".course-view button", "Update checkpoint"),
      ),
    ],
  },
  {
    id: "history",
    group: "Writing and revision",
    version: 2,
    title: "Replay a passage across drafts",
    steps: [
      step(
        "",
        "When did the courier arrive?",
        "A quiet statement about shipping became a scene at the gallery door. Compare two drafts of the opening without restoring an old manuscript.",
        ".desk-input",
      ),
      step(
        "Type “replay history” in the assistant.",
        "Follow one section",
        "Replay history compares how a passage evolved. It groups unchanged versions and keeps the current draft intact.",
        ".desk-input",
        ask("replay history"),
      ),
      step(
        "Open the earlier version of the prologue.",
        "Read the first draft",
        "This sample has one earlier draft. Its first sentence gives the shipping problem without the urgency of a waiting courier.",
        find(".production article", "A print needs shipping."),
        send,
        click(".production button", "Earlier"),
      ),
      step(
        "Return to the current draft.",
        "Compare the opening",
        "The current version puts the courier at the door. Use the slider or Play history to follow a longer sequence.",
        find(".production article", "The courier is at the door."),
        click(".production button", "Later"),
      ),
    ],
  },
  {
    id: "panel",
    group: "Advanced",
    version: 2,
    title: "Convene an editorial roundtable",
    steps: [
      step(
        "",
        "Would beginners know what to do?",
        "An educator and a skeptic may see different problems in the same opening. Give them a shared question, compare their readings and make your own decision.",
        ".desk-input",
      ),
      step(
        "Type “editorial roundtable” in the assistant.",
        "Invite different views",
        "Ask for a roundtable when you want to compare interpretations of a passage before deciding what to change.",
        ".desk-input",
        ask("editorial roundtable"),
      ),
      step(
        "Open the panel and select the prologue.",
        "Set the reading",
        "Choose the prologue. The educator and skeptic can use different models. Each real reviewer makes more than one request.",
        ".production .prod-grid",
        send,
        choose(".production label select", "Two prints"),
      ),
      step(
        "Enter a question for both readers.",
        "Focus the discussion",
        "Give the panel a question that invites disagreement. This example uses scripted replies from both perspectives.",
        '[aria-label="Challenge"]',
        type('[aria-label="Challenge"]', "Does the opening give beginners enough information to choose a print?"),
      ),
      step(
        "Convene the simulated reviewers.",
        "Compare the readings",
        "Read the initial critiques and responses. Do the reviewers agree on the evidence or just the recommendation?",
        ".production .md",
        click(".production button", "Convene reviewers"),
      ),
      step(
        "Find where to challenge a reviewer or record your decision.",
        "Keep the decision yours",
        "Have one reviewer challenge another, or record your own decision. Saving a decision keeps it with the discussion and leaves the manuscript alone.",
        find(".production article", "Author decision"),
      ),
    ],
  },
  {
    id: "privacy",
    group: "Start here",
    version: 2,
    title: "Inspect a cloud request safely",
    steps: [
      step(
        "",
        "Check model access",
        "You want research on a topic without sharing private learning outcomes. We’ll inspect a simulated cloud request and turn it down. Each new tab starts in Local only.",
        ".privacy-switch",
      ),
      step(
        "Open Model access to review the boundary.",
        "Know the boundary",
        "Confirm a local model only when you control the whole deployment. Keep proprietary learning outcomes in the private unit planner.",
        ".privacy-dialog[open]",
        click(".privacy-switch"),
      ),
      step(
        "Show a simulated cloud warning.",
        "Recognize the warning",
        "Here is a simulated request to research public headings. The striped warning calls out the destination. No information leaves the tour.",
        ".privacy-dialog.police[open]",
        click(".privacy-dialog button", "Done"),
        { kind: "warning" },
      ),
      step(
        "Expand the exact prompt for inspection.",
        "Read exactly what would leave",
        "Inspect the prompt. Check for revealing paraphrases as well as copied wording. Send once would approve only this request.",
        ".privacy-dialog.police details",
        click(".police summary"),
      ),
      step(
        "Cancel the simulated request.",
        "Decline a request",
        "Cancel closes the request without sharing anything. Your real model settings and permissions have stayed unchanged.",
        ".privacy-switch",
        click(".police button", "Cancel"),
      ),
    ],
  },
];
export const readingTime = (s: Step) => Math.max(6500, 1500 + 340 * (s.title + " " + s.text).split(/\s+/).length);

// Short tours use the same category and destination as the live directory.
const situations: Partial<Record<CapabilityId, string>> = {
  draft: "The gallery story needs a transition into the first lesson. You want to propose just one new paragraph.",
  combine:
    "Two paragraphs tell the same story about a packing slip. You want to keep the useful details from each.",
  private:
    "Your school owns the learning outcomes. Only a carefully reviewed set of public topic names may leave your computer.",
  review:
    "The course is drafted. Before refining individual sentences, you want another reader’s view of the whole course.",
  checks: "You suspect you used two different spellings of a database term in distant lessons.",
  writing: "The opening story has to make sense on a first reading. Find sentences that may need a second look.",
  alignment: "Students must justify their choice of a key. Check for a confirmed assessment as well as practice.",
  dependencies:
    "You are about to change an explanation. Look for other sections that use its terms before you revise it.",
  findings: "Several reviewers have left feedback. Pick one finding to investigate or defer it for later.",
  margin:
    "You’ve returned to the gallery story after a review. You want to see which suggestions still need a decision.",
  Profiles: "An experienced developer and a first-time student may read the same SQL very differently.",
  Reviewers:
    "Two reviewers have read the gallery example. You want to compare their concerns before rewriting it.",
  path: "A student needs to understand a primary key before choosing a foreign key. You want to check the order.",
  impact:
    "You’re about to change how the gallery identifies works. Later exercises may rely on the old explanation.",
  Atlas: "You’ve split the course into separate files. You want to know which chapter first defines a key.",
  Reading:
    "The gallery lessons build on each other. A reference to an unfamiliar term could signal a missing explanation.",
  Learner: "Imagine reading the database course without prior experience. You want to find what the text assumes.",
  Materials: "Students will work on the gallery problem in pairs. You want a handout they can take away.",
  coverage:
    "Every learning outcome needs a way for students to demonstrate it. You want to see which ones still lack evidence.",
  Outcomes:
    "A lesson asks students to defend a key. You want to connect this outcome to the practice and assessment that require it.",
  evidence: "A reader asks how you know a claim in the passage is true. Start with what you’ve already recorded.",
  All: "Before submitting the course for review, you want to check its claims against their supporting material.",
  Argument: "Your conclusion recommends a particular key. You want to revisit the reasoning that led you there.",
  Sources: "A source is being revised. You want to see which parts of the course may need to change with it.",
  sources: "You remember a useful paper about databases and want to locate it before citing it.",
  research: "You want to check earlier research about the topic before repeating a search.",
  Variables:
    "Imagine a worked example that calculates storage per artwork. You want to check which values feed the result.",
  outline:
    "The story, units and lessons should appear in a deliberate sequence. Check which topics belong to each lesson.",
  Branches:
    "You’ve tried two openings to the gallery story. You want to compare the alternatives before choosing one.",
  Project:
    "You want to review the course alongside a separate companion chapter. First establish their reading order.",
  Notes: "You’ve edited course notes in two tabs. If the copies disagree, you want to recover the useful parts.",
  Preflight: "The course is nearly ready for students. You want one last check before making a copy.",
  Editions: "A lab needs an answer key for the instructor and a version that students can solve independently.",
  export:
    "A colleague wants a copy of the course. You need to decide whether they will edit it or read it as published.",
};
for (const id of ids) {
  const item = tools[id];
  if (item.tour) continue;
  const target = '[data-tool="' + id + '"]';
  const destination = item.target!;
  tours.push({
    id: tourFor(id),
    version: id === "review" ? 5 : 2,
    title: item.question,
    group: "Quick tours",
    steps: [
      step("", item.name, situations[id] ?? "", ".ProseMirror h1"),
      step(
        "Choose Help → Browse all tools, then " + item.category + ".",
        "Find the question",
        "In " +
          item.category +
          ", look for “" +
          item.question +
          "” The smaller line gives the name of the tool and tells you how it runs.",
        target,
        ...finder,
        click(".tool-categories strong", item.category),
      ),
      step("Open " + item.name + ".", item.name, item.description, destination, click(target)),
      ...(id === "review"
        ? [
            step(
              "Send the practice request for a whole manuscript review.",
              "Choose a starting point",
              "The reviewer suggests two improvements. Scroll up during a long reply to pause following it. Jump to latest takes you back. Work through suggestions lets you handle one at a time.",
              find(".desk-reply-actions button", "Work through suggestions"),
              send,
            ),
            step(
              "Open Work through suggestions.",
              "Make the suggestion your own",
              "The desk found the quoted sentence in the opening. Read what the reviewer noticed and why it matters. Change the suggested action if you like.",
              ".review-steps textarea",
              click(".desk-reply-actions button", "Work through suggestions"),
            ),
            step(
              "Show the quoted passage in Write.",
              "Check the passage",
              "These words stay highlighted when you click in the sidebar or type in the prompt. Discuss opens a question about the suggestion. Dismiss sets it aside.",
              ".review-target",
              click(".review-steps button", "Show in manuscript"),
            ),
            step(
              "Preview the first change.",
              "Decide whether to keep it",
              "The new question invites the reader to choose a print. Edit adjusts the wording. Apply saves this change immediately. Ignore leaves the original in place.",
              ".desk-revision .diff-view",
              click(".review-steps button", "Preview revision"),
            ),
            step(
              "Apply the change in the practice copy.",
              "Continue at your own pace",
              "The first suggestion is done. You can tackle the second, revisit the first or return to the conversation.",
              ".review-steps",
              click(".desk-revision button", "Apply"),
            ),
          ]
        : []),
    ],
  });
}
