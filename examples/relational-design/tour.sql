-- These dot commands belong to the sqlite3 shell.
.headers on
.mode column
PRAGMA foreign_keys = ON;
SELECT * FROM artist ORDER BY artist_id;
SELECT * FROM profile ORDER BY artist_id;
SELECT * FROM artwork ORDER BY work_id;
SELECT * FROM exhibition ORDER BY show_id;
SELECT * FROM placement ORDER BY show_id, label;
SELECT e.name AS exhibition, p.label, w.title, w.medium, a.name AS artist
FROM exhibition AS e
JOIN placement AS p ON p.show_id=e.show_id
JOIN artwork AS w ON w.work_id=p.work_id
JOIN artist AS a ON a.artist_id=w.artist_id
ORDER BY e.opens, p.label;
SELECT e.show_id, e.name, COUNT(p.work_id) AS works
FROM exhibition AS e LEFT JOIN placement AS p ON p.show_id=e.show_id
GROUP BY e.show_id, e.name ORDER BY e.show_id;
