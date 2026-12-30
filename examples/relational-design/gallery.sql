-- Night Window Gallery. Run in an empty database with sqlite3 -bail.
PRAGMA foreign_keys = ON;
BEGIN;
CREATE TABLE artist (
  artist_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  email TEXT NOT NULL COLLATE NOCASE UNIQUE
);
CREATE TABLE profile (
  artist_id INTEGER PRIMARY KEY REFERENCES artist(artist_id) ON DELETE CASCADE,
  bio TEXT NOT NULL CHECK (length(trim(bio)) > 0)
);
CREATE TABLE artwork (
  work_id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  medium TEXT NOT NULL,
  artist_id INTEGER NOT NULL REFERENCES artist(artist_id) ON DELETE RESTRICT
);
CREATE TABLE exhibition (
  show_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  opens TEXT NOT NULL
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
INSERT INTO artist VALUES
  (1,'Sam Lee','sam.l@example.org'),
  (2,'Imani Cole','imani@example.org'),
  (3,'Sam Lee','sam.r@example.org'),
  (4,'Jo Vega','jo@example.org');
INSERT INTO profile VALUES
  (1,'Prints river maps from reclaimed wood.'),
  (2,'Works with light and folded paper.');
INSERT INTO artwork VALUES
  (11,'Low Tide','Woodcut',1),
  (12,'Night Ferry','Linocut',1),
  (13,'Folds','Etching',2),
  (14,'Low Tide','Screenprint',3),
  (15,'Orbit','Etching',2);
INSERT INTO exhibition VALUES
  (101,'After Dark','2027-03-05'),
  (102,'Water Lines','2027-06-10'),
  (103,'Small Worlds','2027-09-01');
INSERT INTO placement VALUES
  (101,11,1),(101,12,2),(101,13,3),
  (102,14,1),(102,11,4);
COMMIT;
PRAGMA foreign_key_check;
