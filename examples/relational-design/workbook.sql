-- Open a practice copy first. Run a section at a time. Add comments for predicted and actual output.
PRAGMA foreign_keys=ON;
PRAGMA foreign_keys;
-- U1 L1. Filter by name. Follow the woodcut's ID to its maker.
SELECT work_id,title,medium,artist_id FROM artwork ORDER BY work_id;

-- U1 L2. How many artists have submitted work? Compare distinct maker IDs with all artists.

-- U2 L1. Find artists who have no works, then those with no profile.

-- U2 L2. Check the curator's proposals against these existing rows.
SELECT * FROM placement ORDER BY show_id,label;

-- U3 L1. Build the five tables in a separate, empty :memory: session.
-- Return to the practice file and re-enable foreign keys before U3 L2.

-- U3 L2. Rehearse the booking change between these statements.
BEGIN;
-- Insert Orbit, relabel it, withdraw Night Ferry and verify all three effects here.
ROLLBACK;

-- U4 L1. Produce the wall list, missing-work list and all-artist report.

-- U4 L2. Save the loan extension separately. Include a valid fixture, rejection tests and a rollback rehearsal.
PRAGMA foreign_key_check;
