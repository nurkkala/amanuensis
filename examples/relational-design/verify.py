"""Run with python3 verify.py. All writes are to disposable databases in memory."""
from pathlib import Path
import re
import sqlite3
import unittest

ROOT = Path(__file__).resolve().parent

class Gallery(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript((ROOT / "gallery.sql").read_text())
        self.assertEqual(self.rows("PRAGMA foreign_keys"), [(1,)])

    def rows(self, sql):
        return self.db.execute(sql).fetchall()

    def test_lesson_examples(self):
        scratch = sqlite3.connect(":memory:", isolation_level=None)
        self.addCleanup(scratch.close)
        course = (ROOT / "course.md").read_text()
        blocks = list(re.finditer(r"^```sql\n(.*?)^```", course, re.M | re.S))
        self.assertEqual(len(blocks), 19)
        ddl_start = course.index("{#ddl .lesson}")
        ddl_end = course.index("{#dml .lesson}")
        for block in blocks:
            sql = block.group(1)
            db = scratch if ddl_start < block.start() < ddl_end else self.db
            with self.subTest(line=course.count("\n", 0, block.start()) + 1):
                if sql.startswith("-- Expected failures"):
                    for statement in sql.splitlines()[1:]:
                        with self.assertRaises(sqlite3.IntegrityError):
                            db.execute(statement)
                else:
                    db.executescript(sql)
                self.assertFalse(db.in_transaction)
        self.assertEqual(self.rows("SELECT COUNT(*) FROM placement"), [(5,)])

    def test_practice_scripts(self):
        before = list(self.db.iterdump())
        for name in ("workbook.sql", "instructor/labs.sql"):
            self.db.executescript((ROOT / name).read_text())
            self.assertFalse(self.db.in_transaction)
            self.assertEqual(list(self.db.iterdump()), before)

    def test_copy(self):
        with sqlite3.connect((ROOT/"gallery.sqlite").as_uri()+"?mode=ro", uri=True) as source:
            self.addCleanup(source.close)
            self.assertEqual(list(source.iterdump()), list(self.db.iterdump()))
            self.assertEqual(source.execute("PRAGMA integrity_check").fetchall(), [("ok",)])
            self.assertEqual(source.execute("PRAGMA foreign_key_check").fetchall(), [])

    def test_counts(self):
        self.assertEqual(self.rows("""SELECT e.show_id, count(p.work_id) FROM exhibition e
          LEFT JOIN placement p USING(show_id) GROUP BY e.show_id ORDER BY e.show_id"""),
          [(101,3),(102,2),(103,0)])
        self.assertEqual(self.rows("SELECT COUNT(*),COUNT(DISTINCT work_id) FROM placement"),[(5,4)])

    def test_constraints(self):
        for sql in [
            "INSERT INTO profile VALUES (1,'Again')",
            "INSERT INTO profile VALUES (99,'Missing')",
            "INSERT INTO placement VALUES (101,11,9)",
            "INSERT INTO placement VALUES (101,15,1)",
            "INSERT INTO placement VALUES (103,15,0)",
            "INSERT INTO placement VALUES (103,15,1.5)",
            "INSERT INTO placement VALUES (103,15,'other')",
            "INSERT INTO artwork VALUES (16,'New','Ink',NULL)",
            "UPDATE artwork SET artist_id=99 WHERE work_id=11",
            "DELETE FROM artist WHERE artist_id=1",
            "INSERT INTO artist VALUES (5,'X','JO@example.org')"
        ]:
            with self.subTest(sql=sql), self.assertRaises(sqlite3.IntegrityError):
                self.db.execute(sql)

    def test_cascade(self):
        self.db.execute("DELETE FROM exhibition WHERE show_id=101")
        self.assertEqual(self.rows("SELECT count(*) FROM placement"),[(2,)])
        self.assertEqual(self.rows("SELECT count(*) FROM artwork"),[(5,)])
        self.db.rollback()
        self.assertEqual(self.rows("SELECT count(*) FROM placement"),[(5,)])

    @unittest.skipUnless((ROOT/"instructor/loan.sql").exists(),"Instructor extension")
    def test_loans(self):
        self.db.executescript((ROOT/"instructor/loan.sql").read_text())
        self.assertEqual(self.rows("PRAGMA foreign_key_check"),[])
        for sql in ["INSERT INTO loan VALUES(5,99,3,'2027-11-01',NULL)",
                    "INSERT INTO loan VALUES(5,11,3,'2027-11-01',NULL)",
                    "INSERT INTO loan VALUES(6,12,1,'2027-01-02','2027-01-01')"]:
            with self.assertRaises(sqlite3.IntegrityError):
                self.db.execute(sql)
        self.assertEqual(self.rows("""SELECT b.borrower_id, count(l.loan_id) FROM borrower b
        LEFT JOIN loan l ON b.borrower_id=l.borrower_id AND returned IS NULL
        GROUP BY b.borrower_id ORDER BY b.borrower_id"""),[(1,1),(2,1),(3,0)])

if __name__ == "__main__":
    unittest.main()
