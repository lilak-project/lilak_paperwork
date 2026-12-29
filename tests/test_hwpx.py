"""reports: the trip forms filled — every token gone, rows as many as given, photos in.

    python3 tests/test_hwpx.py
"""
import io
import re
import sys
import unittest
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE / "backend"))
import hwpx  # noqa: E402
import values  # noqa: E402

JPEG = bytes.fromhex(  # a 1×1 picture
    "ffd8ffe000104a46494600010100000100010000ffdb004300080606070605080707070909080a0c140d0c0b0b0c1912130f141d1a1f1e1d1a1c1c"
    "20242e2720222c231c1c2837292c30313434341f27393d38323c2e333432ffc0000b080001000101011100ffc4001f000001050101010101010000"
    "0000000000000102030405060708090a0bffc400b5100002010303020403050504040000017d01020300041105122131410613516107227114328191"
    "a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a"
    "737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8"
    "d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9faffda0008010100003f00fbd3ffd9")

TRIP = {"title": "시험 출장", "start": "2026-10-18", "end": "2026-10-24", "country": "일본",
        "institution": "RIKEN", "traveller": "홍길동", "position": "선임연구원", "purposes": ["하나", "둘"],
        "itin": [{"from": "2026-10-18", "text": "출국", "note": "대중교통 및 항공"}, {"from": "2026-10-19", "to": "2026-10-23", "text": "학회"},
                 {"from": "2026-10-24", "text": "귀국"}],
        "detail": [{"from": "2026-10-18", "lines": "출국\n숙소"}, {"from": "2026-10-19", "to": "2026-10-23", "tfrom": "09:00", "lines": "학회"}]}


def text_of(doc: bytes) -> str:
    z = zipfile.ZipFile(io.BytesIO(doc))
    return "".join(z.read(n).decode("utf-8") for n in z.namelist() if re.fullmatch(r"Contents/section\d+\.xml", n))


def rows_of(xml: str, first_cell: str) -> int:
    """rowCnt of the table whose text holds first_cell."""
    for m in re.finditer(r'<hp:tbl [^>]*rowCnt="(\d+)"', xml):
        end = xml.find("</hp:tbl>", m.start())
        if first_cell in re.sub(r"<[^>]+>", "", xml[m.start():end]):
            return int(m.group(1))
    return -1


class Fill(unittest.TestCase):
    def make(self, kind, rec, photos=None):
        return hwpx.fill((HERE / "templates" / f"{kind}.hwpx").read_bytes(), values.values({**rec, "kind": kind}), photos)

    def test_plan(self):
        doc = self.make("trip_plan", {**TRIP, "needs": "필요\n둘째", "prior": [{"period": "6월", "who": "홍길동", "places": "일본/RIKEN", "purposes": "실험"}]})
        xml = text_of(doc)
        self.assertNotIn("{{", xml, "every token is filled")
        for s in ("시험 출장 관련 국외출장 계획(안)", "1. 하나", "2026년 10월 18일 - 2026년 10월 24일 (6박 7일)",
                  "10월 19일(월요일)", "~10월 23일(금요일)", "5일", "∘출국", "6:00", "~18:00", "9:00", "일본/RIKEN"):
            self.assertIn(s, xml)
        self.assertEqual(rows_of(xml, "숙박"), 1 + 3, "the itinerary has a row per entry")
        self.assertNotIn("markpenBegin", xml)
        self.assertNotIn("linesegarray", xml)

    def test_the_day_it_was_written(self):
        rec = {**TRIP, "planOn": "2026-12-28", "reportOn": "2027-02-10"}
        for kind, day in (("trip_plan", "’26.12.28"), ("trip_report", "’27.02.10")):
            self.assertIn(day, text_of(self.make(kind, rec)))
        self.assertIn("’" + values.written(""), text_of(self.make("trip_plan", TRIP)), "not given: the day it is made")

    def test_budget(self):
        rec = {**TRIP, "bFare": "1000000", "bFee": 10000, "bPerDay": "30", "bMealDay": "49.5", "bMealCut": "16.5", "bLodging": "500000", "bGrade": "나"}
        won = values.budget({**rec, "bRate": "1,400"})      # 7 days: 210 + 330 dollars
        self.assertEqual((won["bPer"], won["bMeal"]), ("$30 × 7일 = $210", "$49.50 × 7일 - $16.50 = $330"))
        self.assertEqual((won["bAir"], won["bStay"], won["bTotal"]), ("1,010,000원", "756,000원", "2,266,000원"))
        self.assertEqual(values.budget(rec)["bTotal"], "1,510,000원 + $540", "no rate: the dollars stay dollars")
        blank = values.budget(TRIP)
        self.assertEqual((blank["bTotal"], blank["bStay"], blank["bPer"], blank["bWho"], len(blank["bDays"])), ("원", "원", "", "", 4))
        self.assertEqual(values.budget({**TRIP, "bFare": "abc", "bRate": "nan", "bPerDay": "-3"})["bTotal"], "원")
        for r, days in ((rec, 7), ({**rec, "end": rec["start"]}, 1), (TRIP, 5)):
            root = hwpx.ET.fromstring(zipfile.ZipFile(io.BytesIO(self.make("trip_plan", r))).read("Contents/section0.xml"))
            tbl = next(t for t in root.iter(hwpx.T("tbl")) if "출장국가" in "".join(t.itertext()))
            trs, taken = tbl.findall(hwpx.T("tr")), set()
            self.assertEqual((len(trs), tbl.get("rowCnt")), (2 + days + 1, str(2 + days + 1)))
            for y, row in enumerate(trs):               # every place of the grid has one cell, and only one
                for tc in row.findall(hwpx.T("tc")):
                    at, span = tc.find(hwpx.T("cellAddr")), tc.find(hwpx.T("cellSpan"))
                    self.assertEqual(at.get("rowAddr"), str(y))
                    for dy in range(int(span.get("rowSpan"))):
                        for dx in range(int(span.get("colSpan"))):
                            spot = (y + dy, int(at.get("colAddr")) + dx)
                            self.assertNotIn(spot, taken)
                            taken.add(spot)
            self.assertEqual(len(taken), len(trs) * 8)

    def test_report_with_photos(self):
        doc = self.make("trip_report", {**TRIP, "actLines": "가\n나", "insights": "# 묶음\n하나\n\n# 둘째\n둘", "flightOut": "KE1"},
                        [{"data": JPEG, "w": 4, "h": 3}, {"data": JPEG, "w": 3, "h": 4}, {"data": JPEG, "w": 4, "h": 3}])
        z = zipfile.ZipFile(io.BytesIO(doc))
        self.assertEqual(z.namelist()[0], "mimetype")
        self.assertEqual(z.getinfo("mimetype").compress_type, zipfile.ZIP_STORED)
        xml = text_of(doc)
        self.assertNotIn("{{", xml)
        self.assertEqual(len(re.findall(r'<hp:pic id="19\d{8}"', xml)), 3, "three new pictures (the logos stay)")
        hpf = z.read("Contents/content.hpf").decode()
        for ref in re.findall(r'binaryItemIDRef="(image\d+)"', xml):
            self.assertIn(f'id="{ref}"', hpf, "every picture is in the manifest")
            self.assertIn(f"BinData/{ref}.jpg", z.namelist())
        self.assertIn("2026년 10월 18일 ∼ 10월 24일 (6박 7일)", xml)
        self.assertNotIn("MEMO", xml, "the form's memos are taken out")
        self.assertEqual(rows_of(xml, "숙박"), 1 + 3)
        self.assertNotIn("<hp:t>*</hp:t>", xml, "비고 without the form's footnote mark")

    def test_one_photo_is_half_wide(self):
        xml = text_of(self.make("trip_report", TRIP, [{"data": JPEG, "w": 3, "h": 4}]))
        w = int(re.search(r'<hp:pic id="19\d{8}".*?<hp:sz width="(\d+)"', xml, re.S).group(1))
        self.assertLess(w, 25000, "a lone photo takes half the cell, not all of it")

    def test_photo_size_not_a_number(self):
        xml = text_of(self.make("trip_report", TRIP, [{"data": JPEG, "w": "abc", "h": None}]))
        self.assertIn("<hp:pic", xml)

    def test_no_photos_no_rows(self):
        xml = text_of(self.make("trip_report", {**TRIP, "itin": [], "detail": []}))
        self.assertNotIn("{{", xml)
        self.assertEqual(rows_of(xml, "숙박"), 1, "no entries: the header alone")

    def test_many_photos_go_two_to_a_paragraph(self):
        """A cell cut by the page is cut between paragraphs: in one, the pictures were drawn again on every page."""
        xml = text_of(self.make("trip_report", TRIP, [{"data": JPEG, "w": 4, "h": 3}] * 5))
        n = [len(p.findall("hp:run/hp:pic", {"hp": hwpx.HP})) for p in hwpx.ET.fromstring(xml).iter(hwpx.T("p"))]
        self.assertEqual([x for x in n if x][-3:], [2, 2, 1])     # the form has two pictures of its own above

    def test_a_picture_says_its_own_size_and_kind(self):
        """One put in beside the page (the portal's MCP) has no w and h stored."""
        png = b"\x89PNG\r\n\x1a\n" + b"\0\0\0\rIHDR" + (40).to_bytes(4, "big") + (30).to_bytes(4, "big")
        wide = JPEG.replace(bytes.fromhex("ffc0000b0800010001"), bytes.fromhex("ffc0000b0800030004"))
        self.assertEqual([hwpx.dims(x) for x in (JPEG, wide, png, b"\xff\xd8\xff", b"")], [(1, 1), (4, 3), (40, 30), (None, None), (None, None)])
        z = zipfile.ZipFile(io.BytesIO(self.make("trip_report", TRIP, [{"data": png, "w": 40, "h": 30}])))
        self.assertTrue([n for n in z.namelist() if n.endswith(".png") and z.read(n) == png])

    def test_tables_are_as_tall_as_their_rows(self):
        """The form's height left on a table stretched one row over the next heading, and cut a long cell."""
        T = hwpx.T
        def heights(n):
            rows = [{"from": "2026-06-11", "text": "가" * n}]
            doc = self.make("trip_plan", {**TRIP, "itin": rows, "detail": rows, "needs": "가" * n})
            root = hwpx.ET.fromstring(zipfile.ZipFile(io.BytesIO(doc)).read("Contents/section0.xml"))
            out = []
            for tbl in root.iter(T("tbl")):
                own = sum(max((int(c.find(T("cellSz")).get("height")) for c in tr.findall(T("tc")) if c.find(T("cellSpan")).get("rowSpan") == "1"), default=0)
                          for tr in tbl.findall(T("tr")))
                out.append((int(tbl.find(T("sz")).get("height")), own))
            return out[1:4]                          # needs, itinerary, detail
        short, long = heights(5), heights(900)
        for sz, own in short + long:
            self.assertEqual(sz, own)
        self.assertLess(short[1][0], 6000)
        self.assertGreater(long[0][0], short[0][0])


if __name__ == "__main__":
    unittest.main()
