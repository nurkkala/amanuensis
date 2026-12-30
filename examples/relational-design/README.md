# Relational Database Design

Two different artists named Sam Lee have each made a print called *Low Tide*. Which one should the courier take? Students start with the packing slip and finish by adding a lending desk to the Night Window gallery.

This is the canonical Amanuensis sample. [course.md](course.md) is the instructor manuscript. **New sample course** in the document sidebar creates a separate working copy with outcome links and a checkpoint. **SQLite kit** downloads the student edition, database, workbook and tour. Both actions use the files here, so editing a working copy leaves the sample intact.

## Teaching plan

Allow nine hours for beginners who have worked with spreadsheets. Each lesson has two topics, an exercise, a lab, a formative check, a graded task and instructor notes.

| Unit | First hour | Second lesson |
| --- | --- | --- |
| 1. Records | Identify the print and defend a primary key | Decompose the order sheet |
| 2. Relationships | Draw and read crow’s feet in both directions | Resolve a many-to-many relationship with an associative table |
| 3. Implementation | Build and challenge the schema with DDL | Rehearse inserts, updates and deletes with rollback |
| 4. Reports | Count works and placements, including zeros | Extend the schema for loans and defend it with tests (two hours) |

The seven short submissions are worth 10 points each. The capstone is worth 30. The instructor manuscript contains the scoring criteria. For a classroom handout, share the student ZIP only.

## The gallery

```mermaid
erDiagram
    ARTIST ||--o| PROFILE : has
    ARTIST ||..o{ ARTWORK : creates
    ARTWORK ||--o{ PLACEMENT : receives
    EXHIBITION ||--o{ PLACEMENT : schedules
```

An artist can have one profile or none. Each work belongs to one artist. A placement records one work in one exhibition. Its two foreign keys together form the primary key. A second rule prevents two works in the same show from sharing a wall label.

## Run the database

From this directory, open [gallery.sqlite](gallery.sqlite) read-only or build a fresh practice file. Use a new filename for each rebuild.

```sh
sqlite3 -readonly gallery.sqlite < tour.sql
sqlite3 -bail practice.sqlite < gallery.sql
sqlite3 practice.sqlite
```

At the SQLite prompt, run `PRAGMA foreign_keys = ON;` before any transaction on each connection. Check that `PRAGMA foreign_keys;` returns 1. Use [workbook.sql](workbook.sql) alongside the course and compare the tour with [tour.txt](tour.txt). The DDL lab uses a separate empty database.

## Instructor and maintenance files

- [Lab queries](instructor/labs.sql) and [expected output](instructor/labs.txt) support the first seven lessons. Use a practice file.
- [Lending solution](instructor/loan.sql) adds tables and data. Run it once on a fresh copy.
- `python3 verify.py` checks the distributed database against [gallery.sql](gallery.sql), executes the course examples and tests constraints, rollback and the lending extension in memory.

To revise the canonical sample, edit the tracked source here. If the schema or seed changes, rebuild the database into a fresh file, review the tour and lab outputs, and update their snapshots. Run the checks above and the [browser test](../../e2e/sample.pw.ts) before publishing.
