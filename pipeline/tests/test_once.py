"""Each report is counted once, even when two pulled files hold the same days."""
import os
import sys

import duckdb

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from facts import load_rows  # noqa: E402
from pull import month_files  # noqa: E402

HEAD = "unique_key,created_date,closed_date,agency,complaint_type,descriptor,bbl,incident_address,incident_zip,borough,resolution_description\n"


def row(key, day, closed=""):
    return "%s,2026-10-%02dT09:00:00.000,%s,HPD,HEAT/HOT WATER,ENTIRE BUILDING,2028510036,35 EAST 176 STREET,10453,BRONX,words\n" % (key, day, closed)


def write(folder, name, rows):
    with open(os.path.join(str(folder), name), "w") as f:
        f.write(HEAD + "".join(rows))


def test_a_part_month_beside_the_whole_month_is_left_out(tmp_path):
    write(tmp_path, "2026-10-01_2026-11-01.csv", [row(1, 2), row(2, 20)])
    write(tmp_path, "2026-10-01_2026-10-14.csv", [row(1, 2)])
    write(tmp_path, "2026-11-01_2026-12-01.csv", [])
    use, left_out = month_files(str(tmp_path))
    assert [os.path.basename(f) for f in use] == ["2026-10-01_2026-11-01.csv", "2026-11-01_2026-12-01.csv"]
    assert [os.path.basename(f) for f in left_out] == ["2026-10-01_2026-10-14.csv"]


def test_a_report_in_two_files_is_counted_once_and_the_later_file_wins(tmp_path):
    # Two files that share some days, neither inside the other.
    write(tmp_path, "2026-10-01_2026-10-20.csv", [row(1, 2), row(2, 15)])
    write(tmp_path, "2026-10-10_2026-11-01.csv", [row(2, 15, "2026-10-16T09:00:00.000"), row(3, 25)])
    con = duckdb.connect()
    _, once = load_rows(con, str(tmp_path))
    assert con.execute("SELECT count(*) FROM r").fetchone()[0] == 3
    assert once["rows_seen_twice_and_counted_once"] == 1 and once["files_left_out"] == []
    assert con.execute("SELECT closed IS NOT NULL FROM r WHERE k = '2'").fetchone()[0]
