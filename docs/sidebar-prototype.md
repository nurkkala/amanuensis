# Sidebar prototype: one next step and a map

In January 2027 we tried a sidebar that recommends one thing to do next and shows how the current section connects to the rest of the document. We set the prototype aside on 2027-01-01 and kept the existing sidebar. This page records its aim, its two maps, and what trying it taught us. Nothing described here is in Amanuensis today.

The code is under the Git tag `prototype/next-step`.

## The problem

In one topic of the sample course, the current sidebar offers about eight actions of similar weight. An author has to work out three things before choosing one: what each action does, whether it uses AI, and whether it changes the text. Nothing says which action would move the document forward.

## The aim

An author should be able to make progress by pressing one button. The prototype chose that button from the state of the document:

| Situation | What the sidebar offered |
| --- | --- |
| The author is typing | Nothing |
| The document is empty | Start with an outline |
| Text is selected | Suggest new wording |
| The section contradicts another | Show the other passage |
| The review found a likely mistake | **Fix it** or **Leave it**, one mistake at a time |
| The section has not been checked | Check this section |
| The section is done | Check the next section |

The first matching row applied, except that a mistake inside the selected text came before new wording. A bar above the button counted the sections checked so far. One box below took any other request. Every other tool stayed in **Help → Browse all tools**.

![The prototype sidebar: a count of sections checked, one button, a small map, and a request box](images/sidebar-prototype.png)

## The maps

Keep these two maps. They show an author where a section sits in the document without opening a tool, and they are the part of the prototype to bring back first.

**The small map follows the cursor.** The current section is in the middle. Sections it builds on are above it, and sections that use its ideas are below. Each solid arrow carries the term the two sections share, such as *candidate key*. Where no term is shared, a dashed arrow shows the previous or next section in reading order. Clicking a box moves the cursor to that section.

**The full map shows every direct connection of one section.** It opens in a window. Clicking a box centers the map on that section and moves the document behind it.

![The full map for "Put candidate keys on trial," with one section above it and eight below](images/section-map.png)

Both maps come from the terms that each section defines and uses. Amanuensis finds those terms on the computer, without AI. In the code, `src/lib/sectionMap.ts` chooses the sections and `src/components/SectionMap.tsx` draws them.

## What we learned

1. **Rearranging the choices did not reduce them.** The first version moved actions into menus and still felt like too much.
2. **Most review notes do not deserve an interruption.** One review of a short section by a local model left 17 notes. None was marked as a mistake.
3. **A model can underrate a real error.** In one run, a false statement planted in the text came back as an ordinary suggestion. "Checked" can mean only that the AI read the section.
4. **Graphs belong in plain view.** Moving them into a menu felt like losing them.
5. **A link should open what it promises.** "Open the full map" first led to the Learning pathway tool and its list of 71 sections.

## Open questions

1. Could the small map join the current sidebar without the rest of the prototype?
2. Should the map color each section by its state, such as checked, changed, or unfinished?
3. How should the full map draw a section with many connections? Arrows to the second row now pass behind the first.
4. Could one map show the whole document, grouped by unit and lesson?
5. Once learning outcomes have IDs, should the map show outcomes as well as sections?
