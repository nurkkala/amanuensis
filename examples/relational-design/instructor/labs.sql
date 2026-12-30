-- Run on an unchanged practice copy with sqlite3 -bail practice.sqlite < instructor/labs.sql
-- All writes in this file are rolled back.
PRAGMA foreign_keys = ON;
-- U1 L1: the two people and the correct shipping record
SELECT artist_id, email FROM artist WHERE name='Sam Lee' ORDER BY artist_id;
SELECT w.work_id,w.title,w.medium,a.artist_id,a.email
FROM artwork w JOIN artist a ON w.artist_id=a.artist_id
WHERE w.title='Low Tide' AND w.medium='Woodcut';

-- U1 L2: reconstruct the three rows from the excerpt
SELECT p.show_id,e.name,p.work_id,w.title,a.artist_id,a.email,p.label
FROM placement p JOIN exhibition e USING(show_id)
JOIN artwork w USING(work_id) JOIN artist a USING(artist_id)
WHERE a.artist_id=1 ORDER BY p.show_id,p.label;

-- U2 L1: artists missing either kind of dependent
SELECT artist_id FROM artist EXCEPT SELECT artist_id FROM artwork;
SELECT artist_id FROM artist EXCEPT SELECT artist_id FROM profile;

-- U2 L2: evaluate the five proposals against the SAME original state
WITH proposed(code,show_id,work_id,label) AS (
  VALUES ('A',101,11,9),('B',101,15,2),('C',103,15,1),
         ('D',103,99,2),('E',102,12,3)
)
SELECT x.code, CASE
 WHEN NOT EXISTS (SELECT 1 FROM artwork WHERE work_id=x.work_id) THEN 'missing work'
 WHEN NOT EXISTS (SELECT 1 FROM exhibition WHERE show_id=x.show_id) THEN 'missing show'
 WHEN EXISTS (SELECT 1 FROM placement WHERE show_id=x.show_id AND work_id=x.work_id) THEN 'repeat pair'
 WHEN EXISTS (SELECT 1 FROM placement WHERE show_id=x.show_id AND label=x.label) THEN 'label in use'
 ELSE 'legal' END AS verdict
FROM proposed x ORDER BY x.code;

-- U3 L1: see the course for the in-memory build and intended failures
BEGIN;
CREATE TABLE condition_report (
  work_id INTEGER PRIMARY KEY REFERENCES artwork(work_id) ON DELETE CASCADE,
  observation TEXT NOT NULL CHECK (length(trim(observation)) > 0)
);
INSERT INTO condition_report VALUES(11,'Lower edge creased');
PRAGMA foreign_key_check;
ROLLBACK;

-- U3 L2: lab rehearsal
BEGIN;
INSERT INTO placement VALUES(103,15,1);
UPDATE placement SET label=5 WHERE show_id=103 AND work_id=15;
DELETE FROM placement WHERE show_id=101 AND work_id=12;
SELECT show_id, COUNT(*) FROM placement GROUP BY show_id ORDER BY show_id;
SELECT COUNT(*) FROM artwork WHERE work_id=12;
ROLLBACK;

-- U4 L1: labels, absent works, repeat appearances and artist report
SELECT p.label,w.work_id,w.medium,w.artist_id FROM placement p
JOIN artwork w USING(work_id) WHERE p.show_id=102 ORDER BY p.label;
SELECT w.work_id,w.title FROM artwork w LEFT JOIN placement p USING(work_id)
WHERE p.work_id IS NULL;
SELECT work_id,COUNT(*) FROM placement GROUP BY work_id HAVING COUNT(*)>1;
SELECT a.artist_id,a.name,COUNT(DISTINCT w.work_id),COUNT(p.show_id)
FROM artist a LEFT JOIN artwork w USING(artist_id)
LEFT JOIN placement p USING(work_id)
GROUP BY a.artist_id,a.name ORDER BY a.artist_id;
-- U4 L2: see loan.sql
