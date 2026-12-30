-- Capstone reference implementation. Run on a fresh gallery copy.
PRAGMA foreign_keys = ON;
BEGIN;
CREATE TABLE borrower (
  borrower_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);
CREATE TABLE loan (
  loan_id INTEGER PRIMARY KEY,
  work_id INTEGER NOT NULL REFERENCES artwork(work_id) ON DELETE RESTRICT,
  borrower_id INTEGER NOT NULL REFERENCES borrower(borrower_id) ON DELETE RESTRICT,
  lent TEXT NOT NULL,
  returned TEXT,
  CHECK (returned IS NULL OR returned >= lent)
);
CREATE UNIQUE INDEX one_open_loan ON loan(work_id) WHERE returned IS NULL;
CREATE INDEX loans_by_borrower ON loan(borrower_id);
INSERT INTO borrower VALUES (1,'East Library'),(2,'West Library'),(3,'North Library');
INSERT INTO loan VALUES
 (1,11,1,'2027-01-01','2027-01-12'),
 (2,11,1,'2027-02-03','2027-02-10'),
 (3,11,2,'2027-10-02',NULL),
 (4,13,1,'2027-10-03',NULL);
COMMIT;
SELECT b.name, COUNT(l.loan_id) AS outstanding
FROM borrower b
LEFT JOIN loan l ON l.borrower_id=b.borrower_id AND l.returned IS NULL
GROUP BY b.borrower_id,b.name ORDER BY b.borrower_id;
PRAGMA foreign_key_check;

-- Rehearsal after the initial deck. The open-loan rejection is tested in verify.py.
BEGIN;
UPDATE loan SET returned='2027-11-01' WHERE work_id=11 AND returned IS NULL;
INSERT INTO loan VALUES (5,11,3,'2027-11-02',NULL);
SELECT loan_id,borrower_id,lent,returned FROM loan WHERE work_id=11 ORDER BY lent;
ROLLBACK;
SELECT COUNT(*) AS restored_events FROM loan;
