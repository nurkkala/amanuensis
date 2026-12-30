---
title: Relational Database Design
mode: curriculum
curriculum-level: course
audience: Beginners comfortable with spreadsheets. No programming experience required.
purpose: Design, diagram, build and test a SQLite database for a print gallery.
variables:
  meetings: 7
  minutesEach: 60
  projectTime: 120
  totalHours: (meetings * minutesEach + projectTime) / 60
references:
  - id: sqlite-table
    type: webpage
    title: CREATE TABLE
    author:
      - literal: SQLite
    URL: https://www.sqlite.org/lang_createtable.html
  - id: sqlite-fk
    type: webpage
    title: SQLite Foreign Key Support
    author:
      - literal: SQLite
    URL: https://www.sqlite.org/foreignkeys.html
  - id: erd
    type: webpage
    title: Entity Relationship Diagrams
    author:
      - literal: Mermaid
    URL: https://mermaid.js.org/syntax/entityRelationshipDiagram.html
  - id: sqlite-tx
    type: webpage
    title: Transaction
    author:
      - literal: SQLite
    URL: https://www.sqlite.org/lang_transaction.html
---

# Two prints called Low Tide {#opening .unnumbered section-role=Prologue}

The courier is at the door. The packing slip says **Low Tide, Sam Lee**. Two prints match. They have different makers. One goes to the spring exhibition. If you send the wrong one, a perfectly spelled shipping label will document your mistake.

You are the registrar for Night Window, a small print gallery. Your job is to replace the gallery spreadsheet with a database that can tell the prints apart, remember where each appeared and reject impossible bookings. The gallery, people and records in this course are fictional.

## Field kit {#kit .unnumbered section-role=Orientation}

Plan on seven one-hour lessons and a two-hour design project. The timetable totals {{totalHours}} hours. Work alone or in pairs. Switch keyboard and reviewer roles halfway through each lab. Each lesson contributes one artifact to your design portfolio.

| Unit | Question | Portfolio evidence |
| --- | --- | --- |
| Records | Which facts identify a thing? | Key audit and decomposed data dictionary |
| Relationships | How many links are allowed? | Two diagrams and a table of legal placements |
| Implementation | Which rules does SQLite enforce? | Build script and a reversible edit |
| Reporting and transfer | Can the design answer the gallery's questions? | Verified reports and a lending extension |

Get the **SQLite kit** from the document sidebar. Unzip it into a writable folder. Keep `gallery.sqlite` as the reference copy. It contains four artists, two biographies, five works, three exhibitions and five placements. Use a recent SQLite 3 command-line shell or a desktop SQLite editor. No server or account is required.

Open a terminal **in the extracted folder**. Choose a fresh file name each time you rebuild. These commands create a practice copy and print a tour.

```sh
sqlite3 -bail practice.sqlite < gallery.sql
sqlite3 -bail practice.sqlite < tour.sql
sqlite3 practice.sqlite
```

In the shell, run the next two statements at the beginning of **every connection**, before making any edits. The second must return `1`. The setting can differ across connections [@sqlite-fk].

```sql
PRAGMA foreign_keys = ON;
PRAGMA foreign_keys;
```

At the `sqlite>` prompt, use `.tables` to list tables and `.quit` to leave. Dot commands belong to the shell. SQL statements end in semicolons. In a graphical editor, open a copy of `gallery.sqlite`, enable foreign keys in the SQL window and run the SQL blocks there. Skip the shell commands. Use `tour.txt` to check your starting data.

Use `workbook.sql` as a starting point. Save each lab as a diagram, a short Markdown note or an SQL file with comments recording predictions and observed results. A line beginning with `--` is a SQL comment. Run deliberate failures one at a time in a practice database. Record the rejected rule, then continue. If you lose track of your changes, start a fresh copy.

**Scoring.** The first seven portfolio tasks are worth 10 points each. The lending project is worth 30. Exit tickets are ungraded. Revisit a lesson if you can produce a result but cannot explain why it occurred.

## From records to relations {#records .unit}

The shipping mistake begins with the meaning of a row. Work out what the rows describe before choosing column names.

### Two artists, one name {#identity .lesson}

<!-- intent: Use a real collision in the data to distinguish identity from description. -->

**Learning outcomes**

- Select and defend a primary key by testing candidate columns for uniqueness, completeness and stability.

#### Start with one row {#grain .topic}

An **entity** is something the gallery tracks individually. An artist and a physical print are different entities. An **attribute** describes an entity. Medium describes a print. Email describes an artist. A relational table groups rows with the same attributes. Its columns carry named values. Row order has no business meaning.

Grain means what one row represents. Say it out loud before writing SQL. In `artwork` one row means one physical print, even if several impressions came from the same block. The gallery needs to ship a particular object.

| work_id | title | medium | artist_id |
| --- | --- | --- | --- |
| 11 | Low Tide | Woodcut | 1 |
| 12 | Night Ferry | Linocut | 1 |
| 13 | Folds | Etching | 2 |
| 14 | Low Tide | Screenprint | 3 |
| 15 | Orbit | Etching | 2 |

#### Put candidate keys on trial {#keys .topic}

**Candidate key** means a minimal set of columns guaranteed to identify one row. Minimal means removing any column breaks that guarantee.

**Primary key** means the candidate the designer chooses as the table's main identifier. Other candidates can be protected with `UNIQUE` and `NOT NULL`.

Night Window assigns a permanent accession number, `work_id`, when a print arrives. A new title leaves that number unchanged. An email address can be unique by policy and still change. A generated number is called a surrogate key when its sole purpose is identity. A surrogate key alone cannot stop a registrar from accidentally entering the same object twice under two numbers.

Read the first query as “show these columns from the matching rows, sorted by work number.” Single quotes delimit a string value. The second groups equal names and keeps groups with more than one row.

```sql
SELECT work_id, medium, artist_id
FROM artwork
WHERE title = 'Low Tide'
ORDER BY work_id;

SELECT name, COUNT(*) AS people
FROM artist
GROUP BY name
HAVING COUNT(*) > 1;
```

The first query gives works 11 and 14. The second finds two people named Sam Lee. A counterexample disproves uniqueness immediately. Five distinct values in a sample cannot guarantee uniqueness tomorrow.

#### A proposed shortcut {#keys-ex .exercise}

A colleague suggests `(title, medium)` as the key. Invent one legal arrival that defeats it. Then explain why `(work_id, title)` is larger than necessary.

#### Resolve the packing slip {#keys-lab .lab}

Duration: 20 min

1. Predict the rows returned by each query above. Run them and compare.
2. Query `artist` for both Sam Lees. Return their IDs and emails. The courier calls back and says the parcel contains a woodcut.
3. Follow the matching artist number from the print to the artist. Write a replacement slip that still works if that artist changes email.
4. Submit a three-row audit of name, email and artist ID. For each, state whether the gallery promises uniqueness, whether it can be missing and what might change it.

Check your work by covering the title and email on your slip. Can a colleague still locate one print?

#### Exit ticket — One lucky sample {#keys-form .assessment .formative}

All five prices on a worksheet happen to differ. Can price identify future prints? Give a counterexample and name the key you would trust.

#### Accession policy {#keys-sum .assessment .summative}

Submit a key policy for artists and prints. State both row meanings, give the two primary keys, defend them against two changes and specify one additional uniqueness rule. Include the SQL result that exposed the original error.

#### Instructor notes — Identity {#keys-guide .instructor .unnumbered}

A second woodcut called Low Tide defeats the pair. The work ID already identifies the object. Sam Lee has IDs 1 and 3 with addresses sam.l@example.org and sam.r@example.org. Ship work 11 by artist 1. Two prints can share a price. Names are required but repeatable. Emails are required, unique by gallery policy and mutable. IDs are required in stored rows and stable by policy.

Award 2 for row meanings, 2 for keys, 2 for stability reasoning, 2 for the email constraint and 2 for collision evidence.

### Give every fact a home {#decomposition .lesson}

<!-- intent: Derive a normalized schema from update, insertion and deletion failures. -->

**Learning outcomes**

- Decompose a repeated booking sheet into relations and explain how the design prevents three data anomalies.

#### The price of repeating facts {#anomalies .topic}

Requires: Grain, primary key

**Functional dependency** means that fixing one set of values determines another. For example, `work_id` determines the title and maker. A show number determines its opening date. A label number alone determines neither.

| show_id | show | work_id | title | artist_id | contact | label |
| --- | --- | --- | --- | --- | --- | --- |
| 101 | After Dark | 11 | Low Tide | 1 | sam.l@example.org | 1 |
| 101 | After Dark | 12 | Night Ferry | 1 | sam.l@example.org | 2 |
| 102 | Water Lines | 11 | Low Tide | 1 | sam.l@example.org | 4 |

One row now represents one appearance of a print in a show. Changing one copy of Sam's email leaves inconsistent contacts, an **update anomaly**. A show without works has no natural row, an **insertion anomaly**. Removing the last booking for Water Lines erases its name, a **deletion anomaly**.

#### Split the sheet without losing the story {#normal .topic}

**Normalization** uses dependencies to decide where facts belong. Apply these checks to this sheet.

1. First normal form. Keep one value per cell. Replace a cell containing a list of work numbers with one booking per pair.
2. Second normal form. With the pair of show and work as a candidate key, move facts that depend on only one part to their own tables. Put the show name in `exhibition` and the work title in `artwork`.
3. Third normal form. Follow the chain from work to maker to contact. Store contact in `artist`, where the artist ID determines it directly. For these relations, this removes the indirect dependency on the work ID.

The smaller tables retain the IDs needed to reconstruct the sheet. This is a lossless decomposition when recombining valid rows recovers the original booking facts without inventing new ones. Later you will test that claim with a join.

#### Whose fact is it? {#normal-ex .exercise}

Place each new attribute in one table and justify the decision. Consider a print's width, a show's opening time and a curator's note about why this particular print was selected for this particular show.

#### Recover an empty exhibition {#normal-lab .lab}

Duration: 20 min

Copy the three-row sheet into a notebook. List the distinct artists, works, exhibitions and placements it implies. Circle the columns shared by the lists. Add Small Worlds as show 103 with no selections. Show where the new row goes. Then remove both After Dark bookings from your lists. Which records survive?

Run the counts below against the **full** example. Explain why a sheet of bookings alone cannot tell you the total number of registered artists.

```sql
SELECT COUNT(*) AS artists FROM artist;
SELECT COUNT(DISTINCT artist_id) AS makers_with_work FROM artwork;
```

#### Exit ticket — One change, three edits {#normal-form .assessment .formative}

Sam's email appears three times. Which dependency explains the repetition? In the new design, how many rows change when the address changes?

#### Repair an order sheet {#normal-sum .assessment .summative}

A shop records `order_id, order_date, customer_id, customer_email, product_id, product_name, quantity`. Each order belongs to one customer and contains a given product at most once. Draw the resulting tables, underline their keys and locate quantity. Give one example of each anomaly the split prevents.

#### Instructor notes — Decomposition {#normal-guide .instructor .unnumbered}

Width belongs to artwork, opening time to exhibition and the curator's note to placement. The excerpt has one artist, two works, two shows and three placements. Removing bookings leaves all independent entities. The full database has four artists and three makers with work. Artist ID determines email, so update one row.

Expect customer, product, order header and order line. Quantity depends on order plus product. Credit 4 for tables, 2 for keys and quantity, 3 for anomalies and 1 for a reconstruction path.

## Drawing and enforcing relationships {#relationships .unit}

The registrar needs a map that an installer, a curator and a programmer can all challenge. Every line should answer two questions, one from each end.

### Read a crow's foot in both directions {#drawing .lesson}

<!-- intent: Translate minimum and maximum participation into endpoints, then test them against rows. -->

**Learning outcomes**

- Draw and interpret one-to-many and optional one-to-one relationships, including minimum participation at each end.

#### Four marks, four sentences {#endpoints .topic}

Requires: Primary key

An **entity-relationship diagram** (ERD) is a picture of the things we store and the rules connecting them.

**Cardinality** means how many instances can participate. The minimum tells you whether participation is optional. The maximum distinguishes one from many.

Draw a rectangle for each entity. Give it a singular name. Put its key first and write PK beside it. Connect related rectangles with a verb such as “creates.” At each end draw a circle for zero or a bar for one as the minimum, followed toward the box by a bar for one or three branching strokes for many as the maximum. Mirror the symbols at the left end. The three strokes resemble a crow's foot.

| Right end, read toward the box | Minimum | Maximum | Say it aloud |
| --- | --- | --- | --- |
| Circle and bar | 0 | 1 | May have one |
| Bar and bar | 1 | 1 | Must have exactly one |
| Circle and foot | 0 | Many | May have any number |
| Bar and foot | 1 | Many | Must have at least one |

Stand at one artist. Ask how many works that artist may have. Put the answer beside **artwork**, at the far end. Now stand at a work and ask how many artists it must have. Put that answer beside **artist**. Night Window records one maker per print and accepts artists before their first submission.

#### Which table carries the reference? {#foreign .topic}

**Foreign key** means a column or group of columns that refers to a key in another table, or sometimes the same table. The referenced table is the parent. The row carrying the reference is the child. In a one-to-many relationship put the foreign key on the many side. Many artwork rows can repeat the same artist number.

```{.mermaid #fig:maker caption="An artist may create many works and may have a single public profile."}
erDiagram
    ARTIST ||..o{ ARTWORK : creates
    ARTIST ||--o| PROFILE : has
    ARTIST {
        int artist_id PK
        string name
        string email UK
    }
    ARTWORK {
        int work_id PK
        string title
        string medium
        int artist_id FK
    }
    PROFILE {
        int artist_id PK, FK
        string bio
    }
```

The profile is the zero-or-one case of **one-to-one**. Each profile belongs to exactly one artist. Its artist number is both its primary key and a foreign key. A second profile for the same artist would duplicate that key. No rule requires every artist to have a profile. If every artist must have exactly one bio and it has the same lifecycle, a required bio column on artist is simpler.

In this Mermaid notation a solid line shows that the parent's key helps identify the child. A dashed line means the child has its own independent identity. The endpoint marks still determine the counts [@erd].

#### Remove a mark {#drawing-ex .exercise}

Sketch the result if every artist must contribute a work before registration. Change just one symbol. Does a required artist ID on each work enforce the new minimum for artists?

#### Draw it from interviews {#drawing-lab .lab}

Duration: 25 min

1. Hide the example. Draw artist, artwork and profile with PK and FK labels. Add both relationship verbs and all four endpoints.
2. Annotate your sketch with four sentences, two per line. Include a maximum and a minimum in each.
3. Run the two queries. Match each returned artist to a circle on the sketch. Explain why the first result is also absent from `artwork`.

```sql
SELECT artist_id FROM artist
EXCEPT SELECT artist_id FROM artwork;

SELECT artist_id FROM artist
EXCEPT SELECT artist_id FROM profile;
```

`EXCEPT` returns distinct values in the first result that the second lacks. If your picture forbids a returned artist, check whether you reversed an endpoint.

#### Exit ticket — The second biography {#drawing-form .assessment .formative}

A designer gives profile its own profile number and keeps artist ID as a required, nonunique foreign key. Draw the resulting cardinality and name the missing constraint.

#### Model a print archive {#drawing-sum .assessment .summative}

A drawer may contain several prints or be empty. Every print is assigned exactly one drawer. A print may have one condition report. Each report belongs to one print. Turn those statements into a labeled crow's-foot ERD, mark every key and provide one valid and one impossible set of rows.

#### Instructor notes — Diagrams {#drawing-guide .instructor .unnumbered}

Return 4 without artwork and 3 and 4 without profiles. A mandatory first work changes the circle to a bar beside artwork. A child foreign key cannot compel a parent to have a child. The ticket permits many profiles unless artist ID is unique. For the archive use drawer ID in print and print ID as the report's shared key. An empty drawer is legal. Two reports for one print violate the rule.

Award 4 for endpoints, 3 for keys, 1 for verbs and 2 for testing the diagram against rows.

### A work can travel {#bridge .lesson}

<!-- intent: Derive an associative table by locating a fact that varies with both parents. -->

**Learning outcomes**

- Resolve a many-to-many relationship with an associative table and enforce both pair identity and local label uniqueness.

#### From a line to a table {#pair .topic}

Requires: Foreign key, cardinality

The same print can travel to different shows. A show can contain many prints. This is **many-to-many**. Draw the business rule first. Neither a print awaiting selection nor an empty future exhibition needs a partner.

```{.mermaid #fig:concept caption="Conceptual view before the gallery records individual appearances."}
erDiagram
    EXHIBITION }o..o{ ARTWORK : features
```

Where would you write a wall label? Work 11 is label 1 at After Dark and label 4 at Water Lines. A label column on artwork would overwrite history. A list of labels on exhibition would lose the pairing.

**Associative table** means a table that gives each instance of a relationship its own row. Replace the direct line with a box called placement. Draw two one-to-many lines toward it. Each placement must point to one exhibition and one artwork.

**Composite key** means a key with more than one column. Here the two foreign keys together identify one appearance.

#### Two different kinds of duplicate {#unique .topic}

```{.mermaid #fig:gallery caption="Physical design for Night Window. Every placement joins exactly one work and one show."}
erDiagram
    ARTIST ||..o{ ARTWORK : creates
    ARTIST ||--o| PROFILE : has
    EXHIBITION ||--o{ PLACEMENT : schedules
    ARTWORK ||--o{ PLACEMENT : receives
    ARTIST {
        int artist_id PK
        string name
        string email UK
    }
    PROFILE {
        int artist_id PK, FK
        string bio
    }
    ARTWORK {
        int work_id PK
        string title
        string medium
        int artist_id FK
    }
    EXHIBITION {
        int show_id PK
        string name
        string opens
    }
    PLACEMENT {
        int show_id PK, FK
        int work_id PK, FK
        int label
    }
```

The two PK marks in placement identify **one** key. `PRIMARY KEY (show_id, work_id)` prevents listing a print twice in one show. `UNIQUE (show_id, label)` reserves a label within a show. Write this second rule beside the box because a UK mark on label alone would misrepresent it. Label 1 can be reused in show 102. Work 11 can also be reused there. The gallery assumes shows are scheduled so physical conflicts are handled separately.

```sql
SELECT show_id, work_id, label
FROM placement
WHERE work_id = 11 OR label = 1
ORDER BY show_id, label;
```

#### Try a different key {#bridge-ex .exercise}

Suppose placement receives an auto-assigned placement number. What two additional uniqueness rules would you keep? Construct a duplicate that the new number alone would allow.

#### Test the curator's proposals {#bridge-lab .lab}

Duration: 25 min

Start with the five placements in the reference data. Evaluate these proposals **independently** in the order `(show_id, work_id, label)`. Mark each legal or identify the violated rule. Use `SELECT * FROM placement ORDER BY show_id, label;` and inspect the parent tables. Do not change data yet.

| Proposal | Show | Work | Label |
| --- | --- | --- | --- |
| A | 101 | 11 | 9 |
| B | 101 | 15 | 2 |
| C | 103 | 15 | 1 |
| D | 103 | 99 | 2 |
| E | 102 | 12 | 3 |

Submit the decision table and redraw the physical ERD from memory. Add the local label rule and the rule that labels are positive whole numbers. Trace work 11 through the diagram to both shows.

#### Exit ticket — An almost convincing fix {#bridge-form .assessment .formative}

The curator suggests `UNIQUE (work_id)` to prevent duplicate bookings. Which existing appearance would this forbid? Propose a narrower rule.

#### Catalogue of techniques {#bridge-sum .assessment .summative}

A work can use several techniques. Each technique can be used in many works. For each pairing record the order in which the technique was applied. A technique appears at most once per work and no two share a step on the same work. Submit the logical ERD, resolved ERD, keys and two counterexamples.

#### Instructor notes — Placements {#bridge-guide .instructor .unnumbered}

A repeats a pair, B takes a used label, C is legal, D lacks a parent and E is legal. Unique work ID would prohibit work 11's second appearance. Even with a surrogate retain both composite uniqueness rules. Expect a technique table and a work-technique table with primary key on the two IDs and unique work plus step. Two works can both start at step 1.

Award 2 for the conceptual line, 3 for the resolved relationships, 3 for constraints and 2 for counterexamples.

## Implement the rules in SQLite {#implementation .unit}

A diagram claims a rule is true. A constraint gives the database a way to reject a counterexample. Test the two against each other.

### Build the schema {#ddl .lesson}

<!-- intent: Translate each symbol in the physical ERD into a constraint and test failures in a disposable database. -->

**Learning outcomes**

- Implement a relational schema with SQLite DDL and demonstrate which invalid rows its constraints reject.

#### Create parents before children {#create .topic}

Requires: Composite key, foreign key

**Data definition language** (DDL) changes database structure.

**Schema** means the set of definitions for tables, indexes and other database objects. `CREATE` adds an object, `ALTER` changes its definition and `DROP` removes it.

In a terminal run `sqlite3 :memory:`. This opens a disposable database that lasts until you quit. Run both blocks below in this same session. You are going to build the five tables from the diagram.

```sql
PRAGMA foreign_keys = ON;
CREATE TABLE artist (
  artist_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  email TEXT NOT NULL COLLATE NOCASE UNIQUE
);
CREATE TABLE exhibition (
  show_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  opens TEXT NOT NULL
);
CREATE TABLE profile (
  artist_id INTEGER PRIMARY KEY REFERENCES artist(artist_id) ON DELETE CASCADE,
  bio TEXT NOT NULL CHECK (length(trim(bio)) > 0)
);
```

`INTEGER PRIMARY KEY` lets SQLite assign a row identifier when you omit the value. For a shared key like profile's, always supply the actual artist ID. `NOT NULL` requires a value. Empty text is still a value, so the name check also rejects strings made entirely of ordinary spaces. The sample uses case-insensitive comparison for ASCII email addresses. Dates are stored as zero-padded `YYYY-MM-DD` text. The application must validate calendar dates.

#### Constrain relationships on the child {#constraints .topic}

```sql
CREATE TABLE artwork (
  work_id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  medium TEXT NOT NULL,
  artist_id INTEGER NOT NULL REFERENCES artist(artist_id) ON DELETE RESTRICT
);
CREATE TABLE placement (
  show_id INTEGER NOT NULL REFERENCES exhibition(show_id) ON DELETE CASCADE,
  work_id INTEGER NOT NULL REFERENCES artwork(work_id) ON DELETE RESTRICT,
  label INTEGER NOT NULL CHECK (typeof(label) = 'integer' AND label > 0),
  PRIMARY KEY (show_id, work_id),
  UNIQUE (show_id, label)
);
CREATE INDEX artwork_by_artist ON artwork(artist_id);
CREATE INDEX placement_by_work ON placement(work_id);
```

Read each child column in three passes. `NOT NULL` makes the link required. `REFERENCES` demands a matching parent when enforcement is enabled. `ON DELETE` states what happens when someone removes the parent. `RESTRICT` protects an artist with work on file. `CASCADE` removes dependent placement rows when their show is deleted. Removing a placement never removes the work.

SQLite's ordinary tables use type affinity. The label check tests the stored type as well as the range. Declare both composite key columns `NOT NULL` explicitly because SQLite has historical exceptions to the usual primary-key null rule [@sqlite-table]. An index can speed up lookup. The pair key already starts with show ID, so the extra placement index starts with work ID for the reverse search.

#### Predict a failure {#ddl-ex .exercise}

Remove only `NOT NULL` from the artwork reference on paper. Which of `NULL` and `999` could then be stored when artist 999 does not exist? Explain the separate jobs of the two constraints.

#### Break the schema on purpose {#ddl-lab .lab}

Duration: 25 min

In the same in-memory session, load this miniature fixture. Inspect the column definitions, foreign keys and indexes. In the shell, try `.schema artwork` for the original definition.

```sql
INSERT INTO artist VALUES (1,'Sam Lee','sam.l@example.org');
INSERT INTO artwork VALUES (11,'Low Tide','Woodcut',1);
INSERT INTO exhibition VALUES (101,'After Dark','2027-03-05');
INSERT INTO placement VALUES (101,11,1);
PRAGMA table_info(placement);
PRAGMA foreign_key_list(placement);
PRAGMA index_list(placement);
```

Try each statement below **separately**. Each should fail. If one succeeds, inspect `PRAGMA foreign_keys;` and the relevant table definition before proceeding.

```sql
-- Expected failures
INSERT INTO artwork VALUES (12,'Folds','Etching',99);
INSERT INTO placement VALUES (101,11,2);
UPDATE placement SET label = -1 WHERE show_id = 101;
DELETE FROM artist WHERE artist_id = 1;
```

Record the four results next to the diagram marks or business rules they enforce. Finally add an optional column and remove a disposable table. Never drop a table containing data you need.

```sql
ALTER TABLE artwork ADD COLUMN notes TEXT;
CREATE TABLE scratch (message TEXT);
DROP TABLE scratch;
PRAGMA table_info(artwork);
PRAGMA foreign_key_check;
```

Expect five artwork columns and no foreign-key violations. Quit the scratch session. Your gallery file has not changed.

#### Exit ticket — Vanishing bookings {#ddl-form .assessment .formative}

If you delete exhibition 101 in the scratch database, what happens to its placement, artwork and artist? Identify the DDL clause responsible for each deletion.

#### Build a condition report {#ddl-sum .assessment .summative}

On a new practice copy, implement condition reports. Each report records a required observation for one existing work. Each work may have at most one report. Delete reports automatically with their work. Submit the DDL, one successful insert, one rejected duplicate and one rejected orphan. Show how you enabled enforcement.

#### Instructor notes — DDL {#ddl-guide .instructor .unnumbered}

The nullable reference accepts a missing value. A non-null missing parent still fails. The lab rejects an orphan, a repeated pair, a negative label and a restricted deletion. Deleting a show cascades only to its placements.

```sql
CREATE TABLE condition_report (
  work_id INTEGER PRIMARY KEY REFERENCES artwork(work_id) ON DELETE CASCADE,
  observation TEXT NOT NULL CHECK (length(trim(observation)) > 0)
);
INSERT INTO condition_report VALUES (11,'Lower edge creased');
```

Repeat 11 for the duplicate and use 999 for the orphan. Award 2 for the shared key, 2 for reference and cascade, 2 for required observation, 1 for enforcement and 3 for the tests.

### Change data without losing history {#dml .lesson}

<!-- intent: Design a bounded data change and prove both the forward and reverse effects. -->

**Learning outcomes**

- Write and verify a transaction using INSERT, UPDATE and DELETE, then justify a commit or rollback.

#### Make a reversible booking {#writes .topic}

Requires: Schema, associative table

**Data manipulation language** (DML) changes rows. `INSERT` adds, `UPDATE` revises and `DELETE` removes. `SELECT` reads rows. Some courses group retrieval with DML and others call it query language. The habit that matters is to read the intended target before you change it.

**Transaction** means a group of statements treated as one unit of work. `BEGIN` starts it, `COMMIT` makes the changes durable and `ROLLBACK` abandons the pending changes [@sqlite-tx]. Start with the full practice database, outside any existing transaction.

```sql
PRAGMA foreign_keys = ON;
BEGIN;
INSERT INTO placement (show_id, work_id, label)
VALUES (103,15,1);
SELECT * FROM placement WHERE show_id = 103 AND work_id = 15;
UPDATE placement SET label = 7
WHERE show_id = 103 AND work_id = 15;
SELECT changes() AS rows_updated;
SELECT * FROM placement WHERE show_id = 103;
ROLLBACK;
SELECT COUNT(*) AS remaining FROM placement WHERE show_id = 103;
```

The row moves from label 1 to 7. The update count is one. The final count is zero. The rollback covers the insert as well as the update.

#### Make the predicate earn your trust {#predicate .topic}

`WHERE` is the row-selection condition, also called a predicate. Without it an update or delete can affect every row. A title can identify too many works, and a work ID can identify too many placements. Test the predicate with a read before reusing it.

```sql
SELECT * FROM placement WHERE work_id = 11;
BEGIN;
DELETE FROM placement WHERE show_id = 102 AND work_id = 11;
SELECT changes() AS bookings_removed;
SELECT * FROM placement WHERE work_id = 11;
ROLLBACK;
```

Only the appearance in show 101 remains inside the transaction. The other one returns after rollback. If a constraint fails during a multi-step edit, stop and inspect your transaction. A rejected statement can leave earlier changes pending. Explicitly roll back an unfinished operation before retrying.

#### Narrow the target {#dml-ex .exercise}

A volunteer wants to rename only the screenprint titled Low Tide. Write a query that previews the affected row and a matching update. Explain what would happen if the title alone were the predicate.

#### Rehearse an exhibition change {#dml-lab .lab}

Duration: 25 min

1. On a fresh practice copy, schedule Orbit in Small Worlds at label 1. Move it to label 5. Withdraw Night Ferry from After Dark. Use one transaction.
2. Predict the three show counts. Inspect the changed rows and confirm exactly one artwork still has ID 12.
3. Roll back. Verify that show 103 is empty and row `(101,12,2)` is back.
4. Repeat on a disposable copy with `COMMIT`. Close and reopen the file. Verify the final state with a query. Record which observations prove durability.

#### Exit ticket — Half a change {#dml-form .assessment .formative}

An insert succeeded but the next update failed a label constraint. You want neither change. Which statement should you issue now? Why is deleting the last row you remember a poor recovery plan?

#### Transfer a booking {#dml-sum .assessment .summative}

Move the placement of work 13 from show 101 to show 103 at label 8 on a fresh copy. The gallery requires an explicit withdrawal and a new booking. Then change the new label to 9. Show both a rollback rehearsal and a committed run. Prove no work record was lost and no unrelated placement changed.

#### Instructor notes — DML {#dml-guide .instructor .unnumbered}

Use `WHERE work_id = 14` for the rename. Both titles match a title-only update. The lab produces counts 2, 2 and 1. Rollback restores 3, 2 and 0. Compare a sorted before-and-after list to catch unintended changes.

```sql
BEGIN;
DELETE FROM placement WHERE show_id=101 AND work_id=13;
INSERT INTO placement (show_id,work_id,label) VALUES (103,13,8);
UPDATE placement SET label=9 WHERE show_id=103 AND work_id=13;
SELECT * FROM placement ORDER BY show_id,work_id;
SELECT COUNT(*) FROM artwork WHERE work_id=13;
ROLLBACK;
```

Repeat with `COMMIT` only after the checks. Award 3 for targeted DML, 2 for transaction boundaries, 2 for rollback evidence and 3 for the reopened state and comparison.

## Ask better questions {#reports .unit}

A report can be wrong even when every row is valid. Start from a sentence describing what each output row must mean. End by checking a case that might disappear.

### Count what the curator meant {#queries .lesson}

<!-- intent: Contrast the grain of joined rows, distinct objects and groups with no children. -->

**Learning outcomes**

- Construct and validate joined SQLite reports that preserve empty groups and distinguish appearances from distinct works.

#### Follow a foreign key {#join .topic}

Requires: Foreign key, grain

A **join** pairs rows that satisfy a condition. An **inner join** keeps matching pairs. Start with placement because a wall list needs one row per appearance. A short alias such as `p` lets you qualify a column so readers know which table supplied it. Each `ON` clause follows one reference.

```sql
SELECT e.name AS exhibition, p.label, w.work_id, w.title,
       w.medium, a.name AS maker, a.artist_id
FROM placement AS p
JOIN exhibition AS e ON e.show_id = p.show_id
JOIN artwork AS w ON w.work_id = p.work_id
JOIN artist AS a ON a.artist_id = w.artist_id
ORDER BY e.opens, p.label;
```

Trace the first row by hand. Placement `(101,11,1)` finds After Dark, then work 11, then artist 1. You should get five rows. If a spreadsheet supplied only maker names, joining those names to artist instead of using IDs could pair the same print with both Sam Lees.

#### Count the missing row {#outer .topic}

**Left join** means a join that preserves every row from its left input. If there is no match, the right-side columns in the result are `NULL`. `GROUP BY` collects rows that share a value so an aggregate such as `COUNT` can summarize each group.

```sql
SELECT e.show_id, e.name, COUNT(*) AS joined_rows,
       COUNT(p.work_id) AS works
FROM exhibition AS e
LEFT JOIN placement AS p ON p.show_id = e.show_id
GROUP BY e.show_id, e.name
ORDER BY e.show_id;
```

| Show | Joined rows | Works |
| --- | --- | --- |
| After Dark | 3 | 3 |
| Water Lines | 2 | 2 |
| Small Worlds | 1 | 0 |

The empty show contributes one preserved row. `COUNT(*)` counts it. `COUNT(p.work_id)` skips the missing work ID. `WHERE` filters rows after joining. `HAVING` filters groups after aggregation. To keep empty shows while counting only low labels, add `AND p.label <= 2` to the join condition. Putting it in `WHERE` removes the empty show.

#### Find the double count {#queries-ex .exercise}

Predict both numbers before running the query. Explain why neither number alone proves every registered print has appeared.

```sql
SELECT COUNT(*) AS appearances,
       COUNT(DISTINCT work_id) AS exhibited_works
FROM placement;
```

#### Print the wall cards {#queries-lab .lab}

Duration: 25 min

1. Run the wall-list query against the original data. Filter it to Water Lines and return its two labels in order. Use the medium and artist ID to distinguish the identically titled prints.
2. Write a query starting from artwork that finds works without a placement. Use a left join and `WHERE p.work_id IS NULL`. Explain why `= NULL` cannot do that test.
3. Find prints exhibited in more than one show. Group by work ID and use `HAVING`. Compare the result with the previous exercise.
4. Submit the three queries, the returned rows and one sentence describing the grain of each result.

#### Exit ticket — An empty room {#queries-form .assessment .formative}

A report gives Small Worlds one work. Identify the probable counting expression and replace it. What happens if you then change the left join to an inner join?

#### Report to the board {#queries-sum .assessment .summative}

For **every** artist show ID, name, number of distinct works owned by the artist in our register and total placements. Include zeroes. The board expects four rows, five registered works and five placements. Explain why two totals that happen to be equal describe different things.

#### Instructor notes — Reports {#queries-guide .instructor .unnumbered}

The exercise returns five appearances and four exhibited works. Water Lines has label 1 for work 14 by artist 3 and label 4 for work 11 by artist 1. Orbit, work 15, is unplaced. Work 11 appears twice. Equality with NULL is unknown. Count the child's non-null key. An inner join drops the empty show.

```sql
SELECT a.artist_id, a.name, COUNT(DISTINCT w.work_id) AS works,
       COUNT(p.show_id) AS appearances
FROM artist a
LEFT JOIN artwork w ON w.artist_id=a.artist_id
LEFT JOIN placement p ON p.work_id=w.work_id
GROUP BY a.artist_id, a.name
ORDER BY a.artist_id;
```

Expected work and appearance pairs in ID order are (2,3), (2,2), (1,0) and (0,0). Award 3 for join paths, 2 for preserving all artists, 2 for distinct counting, 2 for verified output and 1 for explaining the coincidence.

### Capstone — The lending desk {#loans .lesson}

<!-- intent: Transfer the design to a repeatable, time-dependent relationship and defend its limits. -->

**Learning outcomes**

- Design, implement and test a lending extension that preserves history and reports open loans accurately.

#### Why a pair can stop being a key {#events .topic}

Requires: Composite key, transaction, left join

The gallery will lend prints to libraries. A borrower can borrow several works. A work can visit many borrowers over time. The same work can return to the same library. A placement-style primary key on borrower plus work would erase or block repeat visits.

An **event** records one occurrence. Give each loan its own ID. Record the work, borrower, date lent and an optional return date. A missing return date means the loan is open. A returned loan remains in the table. Never delete a row to signify return.

#### Enforce a rule on a subset {#partial .topic}

A **partial index** indexes rows that satisfy a condition. A unique partial index enforces uniqueness within that subset. For a different example, a press station may have many past operators and at most one current operator.

```sql
CREATE TEMP TABLE shift (
  shift_id INTEGER PRIMARY KEY,
  station INTEGER NOT NULL,
  operator TEXT NOT NULL,
  ended TEXT
);
CREATE UNIQUE INDEX current_operator ON shift(station)
WHERE ended IS NULL;
INSERT INTO shift VALUES (1,7,'Kai','2027-02-01'),(2,7,'Rae',NULL);
SELECT operator FROM shift WHERE station=7 AND ended IS NULL;
DROP TABLE shift;
```

Rae is current. A third open shift at station 7 would be rejected. This mechanism does not detect overlaps between two completed date ranges. For the lending project enforce at most one open loan per work and document the distinction. Use ISO calendar dates and assume valid date inputs so text order follows date order.

#### Two visits, one print {#loans-ex .exercise}

Draw two rows for the same borrower and work, one in January and one in February. Show which columns repeat. Write the business rule that separates an open loan from a closed one.

#### Prototype and challenge {#loans-lab .lab}

Duration: 45 min

Start from a fresh gallery copy. Add borrower and loan tables. Use the following test deck. Each row in the middle column is a separate event. A dash in the last column means `NULL`.

| Borrower | Work and loan date | Returned |
| --- | --- | --- |
| East Library | 11 on 2027-01-01 | 2027-01-12 |
| East Library | 11 on 2027-02-03 | 2027-02-10 |
| West Library | 11 on 2027-10-02 | — |
| East Library | 13 on 2027-10-03 | — |

Also register North Library with no loans. In a transaction, try to lend work 11 to North while West still holds it. Record the failure. Return West's copy, retry the new loan and check that the January and February records still exist. Roll back this rehearsal to restore the four-event test deck.

#### Exit ticket — Where did East go? {#loans-form .assessment .formative}

Imagine East returns its last work. A report left joins all loans and then applies `WHERE returned IS NULL`. Explain why East could disappear while North remains. How would you fix the query?

#### Commissioning review {#loans-sum .assessment .summative}

Duration: 45 min

Hand the gallery four artifacts. A peer must be able to build and inspect your extension without your help.

1. **Design, 8 points.** Draw a crow's-foot ERD including artwork, borrower and loan. Label both ends of every relationship. Mark keys and explain why the pair cannot identify a visit.
2. **Build, 8 points.** Supply a repeatable script for a fresh gallery copy. Require valid parent references and a loan date, forbid returns before checkout and allow at most one open loan per work. Preserve loan history when someone tries to delete a parent.
3. **Evidence, 8 points.** Include the four valid events and three expected failures covering a missing work, a backward date and a second open loan. Show the return and reloan rehearsal with rollback. Run `PRAGMA foreign_key_check;`.
4. **Report, 6 points.** Return every library with its count of open loans, including zero. Explain the placement of your filter. State one limitation and one improvement you would propose before production.

A complete submission includes both a diagram and executable SQL. A screenshot of a successful query cannot establish that invalid states are rejected.

#### Instructor notes — Lending {#loans-guide .instructor .unnumbered}

Each borrower and work participates in zero or many loans. A loan points to exactly one of each. The separate loan ID makes both lines non-identifying. The return condition belongs in the join so a borrower with only closed loans still contributes one preserved row. Count loan IDs.

Use `instructor/loan.sql` from the source repository for the reference build. The expected open counts for East, West and North are 1, 1 and 0. The reference index excludes returned rows. It cannot reject every historical overlap. Strong submissions distinguish the tested rule from full scheduling and include a plan to validate actual dates.

Award the design points equally across endpoints, keys, relationship labels and the repeat-visit explanation. Award two build points per stated integrity rule. Award two evidence points for the fixtures, three for failures, two for rollback and one for the integrity check. Award three report points for correct counts, two for filter reasoning and one for the limitation and proposal.

## Desk reference {#reference .unnumbered section-role=Reference}

To rebuild, use a new empty file and run `gallery.sql`. To inspect constraints, use `PRAGMA foreign_key_list(placement);`. To inspect indexes, use `PRAGMA index_list(placement);`. To check existing references, run `PRAGMA foreign_key_check;`. An empty result means the check found no violations. It does not tell you whether future writes will be checked.

Read further in [SQLite CREATE TABLE](https://www.sqlite.org/lang_createtable.html), [foreign keys](https://www.sqlite.org/foreignkeys.html), [SELECT](https://www.sqlite.org/lang_select.html), [transactions](https://www.sqlite.org/lang_transaction.html), [partial indexes](https://www.sqlite.org/partialindex.html) and [Mermaid ER diagrams](https://mermaid.js.org/syntax/entityRelationshipDiagram.html).
