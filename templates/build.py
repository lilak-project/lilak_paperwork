"""Make the token templates from two finished documents (run once per new form).

    python3 build.py <plan.hwpx> <report.hwpx>

writes trip_plan.hwpx and trip_report.hwpx beside this file: the office's own documents
with their words replaced by the tokens backend/hwpx.py fills, their sample photos and
previews taken out. Run it again when the office sends a new form, then check the
output with the service (create document) before committing it.
"""
import io
import re
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
import hwpx as H  # noqa: E402

T = H.T


def paras(root):
    return list(root.iter(T("p")))


def say(p, text):
    """The paragraph's words become text (first <hp:t> keeps it, the others empty)."""
    ts = list(p.iter(T("t")))
    if not ts:
        run = p.find(T("run"))
        ts = [H.ET.SubElement(run, T("t"))]
    H._set_text(ts[0], text)
    for t in ts[1:]:
        H._set_text(t, "")


def find(root, start, after=None):
    """The first paragraph (after `after`) whose text starts with start."""
    ps = paras(root)
    i = ps.index(after) + 1 if after is not None else 0
    for p in ps[i:]:
        if H._text(p).strip().startswith(start):
            return p
    raise KeyError(start)


def parent_map(root):
    return {c: q for q in root.iter() for c in q}


def cell_paras(tc):
    return tc.find(T("subList")).findall(T("p"))


def keep_first(tc, token):
    """A cell's paragraphs become one: the first, saying token."""
    ps = cell_paras(tc)
    say(ps[0], token)
    box = tc.find(T("subList"))
    for p in ps[1:]:
        box.remove(p)


def list_cell(tc, token, head=None):
    """A cell of bullets → {{*token}} (and a {{*token#}} heading paragraph before it, taken
    from the first paragraph whose style differs from the bullets')."""
    ps = cell_paras(tc)
    box = tc.find(T("subList"))
    bullet = next((p for p in ps if p.get("paraPrIDRef") != ps[0].get("paraPrIDRef")), ps[0]) if head else ps[0]
    heading = ps[0] if head else None
    for p in ps:
        box.remove(p)
    if heading is not None:
        say(heading, "{{*" + token + "#}}")
        box.append(heading)
    say(bullet, "{{*" + token + "}}")
    box.append(bullet)


def tables(root):
    return list(root.iter(T("tbl")))


def rows(tbl):
    return tbl.findall(T("tr"))


def cells(tr):
    return tr.findall(T("tc"))


def one_row(tbl, keep, tokens):
    """Rows after the header: keep row `keep` as the repeat row, tokens per cell
    ('*x' = list cell, 'x' = text), drop the other body rows."""
    rs = rows(tbl)
    proto = rs[keep]
    for tc, tok in zip(cells(proto), tokens):
        if tok is None:
            continue
        if tok.startswith("*"):
            list_cell(tc, tok[1:])
        else:
            keep_first(tc, "{{" + tok + "}}")
    for r in rs[1:]:
        if r is not proto:
            tbl.remove(r)


def dated(root):
    """The day by the unit's name, under the title → {{written}}."""
    n = 0
    for t in find(root, "IBS 희귀").iter(T("t")):
        t.text, k = re.subn(r"’\d\d\.\d+\.\d+", "’{{written}}", t.text or "")
        n += k
    assert n == 1, "one date under the title"


def face(el, like):
    """el's words in the face of like's."""
    ref = next(run for run in like.iter(T("run")) if run.find(T("t")) is not None).get("charPrIDRef")
    for run in el.iter(T("run")):
        run.set("charPrIDRef", ref)


def money(total, each):
    """The plan's budget: the whole (a row an item), and the days (a row a day, what it costs in all beside them)."""
    r = rows(total)
    for p, tok in zip(cell_paras(cells(r[1])[2]), ("bFare", "bFee", "bInsure")):
        say(p, H._text(p).split(":")[0] + ": {{" + tok + "}}")
    keep_first(cells(r[1])[3], "{{bAir}}")
    for p, tok in zip(cell_paras(cells(r[2])[2]), ("bPer", "bMeal")):
        say(p, H._text(p).split(":")[0] + ": {{" + tok + "}}")
    keep_first(cells(r[2])[3], "{{bStay}}")
    say(cell_paras(cells(r[2])[4])[1], "1$ = {{bRate}}")
    keep_first(cells(r[3])[2], "{{bCard}}")
    keep_first(cells(r[3])[3], "{{bLodging}}")
    keep_first(cells(r[4])[1], "{{bTotal}}")
    r = rows(each)               # 2 heading rows, 5 days, the sum
    first, day, last = r[2], r[3], r[7]
    for tc, tok in zip(cells(first), ("bWho", "bDay1", "*bWhere", "bAir", "bPer1", "bLodging", "bMeal1", "bTotal")):
        list_cell(tc, tok[1:]) if tok[0] == "*" else keep_first(tc, "{{" + tok + "}}")
    for tc, tok in zip(cells(day), ("*@bDays.date", "@bDays.per", "@bDays.meal")):
        list_cell(tc, tok[1:]) if tok[0] == "*" else keep_first(tc, "{{" + tok + "}}")
    for tr in r[4:7]:
        each.remove(tr)
    for tc, tok in zip(cells(last)[1:], ("bAir", "*bPerSum", "bLodging", "*bMealSum")):
        list_cell(tc, tok[1:]) if tok[0] == "*" else keep_first(tc, "{{" + tok + "}}")
    for tc in cells(first):      # the cells down the days: three rows fewer
        span = tc.find(T("cellSpan"))
        if span.get("rowSpan") != "1":
            span.set("rowSpan", str(int(span.get("rowSpan")) - 3))
    H._number_rows(each)
    for tr in (first, day):      # a line high, or ten days fill the page and an empty one follows
        for tc in cells(tr):
            tc.find(T("cellSz")).set("height", "2300")
    # the form's examples are blue: what is filled in there is black, as the rows above it
    r = rows(total)
    for tc, like in zip(cells(r[3]), cells(r[2])):
        face(tc, like)


def section(z, name):
    return H._parse(z.read(name))


def write(z, parts, out):
    with zipfile.ZipFile(out, "w") as o:
        o.writestr(zipfile.ZipInfo("mimetype"), z.read("mimetype"), compress_type=zipfile.ZIP_STORED)
        for n in z.namelist():
            if n == "mimetype" or n == "Preview/PrvImage.png":
                continue
            data = parts.get(n, z.read(n))
            if data is None:
                continue
            o.writestr(n, data, compress_type=zipfile.ZIP_DEFLATED)


def drop_pictures(root, keep_refs):
    """Pictures other than keep_refs (the logo) are taken out."""
    pm = parent_map(root)
    for pic in list(root.iter(T("pic"))):
        img = pic.find(f"{{{H.HC}}}img")
        if img is not None and img.get("binaryItemIDRef") not in keep_refs:
            pm[pic].remove(pic)


def strip_images(z, parts, keep_refs):
    hpf = z.read("Contents/content.hpf").decode("utf-8")
    for ref, href in re.findall(r'<opf:item id="(image\d+)" href="([^"]+)"[^>]*/>', hpf):
        if ref not in keep_refs:
            hpf = re.sub(rf'<opf:item id="{ref}" [^>]*/>', "", hpf)
            parts[href] = None
    # who wrote the office's file, and who saved it last, would ride into every document made from it
    hpf = re.sub(r'(<opf:meta name="(?:creator|lastsaveby)" content="text")>[^<]*</opf:meta>', r"\1/>", hpf)
    parts["Contents/content.hpf"] = hpf.encode("utf-8")
    parts["Preview/PrvText.txt"] = "".encode("utf-16-le") if False else b""


# ── the report ───────────────────────────────────────────────────────────────
def plain_detail(tbl):
    """The detail table as the user wants it: 비고 without its "*" (a footnote mark with no
    footnote), and the 교통편 cell in the row's own face, not the form's other one."""
    head, row = rows(tbl)[0], rows(tbl)[-1]
    for r in head.iter(T("run")):
        if [t.text for t in r.findall(T("t"))] == ["*"]:
            parent_map(tbl)[r].remove(r)
    face = next(cells(row)[0].iter(T("run"))).get("charPrIDRef")
    for r in cells(row)[-1].iter(T("run")):
        r.set("charPrIDRef", face)


def unhang(z, parts, root, tokens):
    """The paragraphs holding these tokens, every line under the first: the form's paraPr hangs
    the first line out (for a "- " that is no longer there). Each gets a copy of its paraPr with
    no indent — a copy, as other paragraphs share the original."""
    hdr = (parts.get("Contents/header.xml") or z.read("Contents/header.xml")).decode("utf-8")
    made = {}
    for p in paras(root):
        if H._text(p).strip() not in tokens:
            continue
        old = p.get("paraPrIDRef")
        if old not in made:
            new = str(max(int(i) for i in re.findall(r'<hh:paraPr id="(\d+)"', hdr)) + 1)
            blk = re.search(r'<hh:paraPr id="%s".*?</hh:paraPr>' % old, hdr, re.S).group(0)
            copy = re.sub(r'(<hc:(?:intent|left) value=")-?\d+', r'\g<1>0', blk.replace(f'id="{old}"', f'id="{new}"', 1))
            hdr = hdr.replace("</hh:paraProperties>", copy + "</hh:paraProperties>", 1)
            hdr = re.sub(r'(<hh:paraProperties itemCnt=")(\d+)', lambda m: m.group(1) + str(int(m.group(2)) + 1), hdr, count=1)
            made[old] = new
        p.set("paraPrIDRef", made[old])
    parts["Contents/header.xml"] = hdr.encode("utf-8")


def report(src, out):
    z = zipfile.ZipFile(src)
    parts = {}
    root = section(z, "Contents/section0.xml")
    say(find(root, "The 18th"), "{{title}} 관련 귀국보고서")
    p = find(root, "〇 출장목적")
    say(p, "〇 출장목적 : {{purposeInline}}")
    first = find(root, "1. 2nd", p)
    second = find(root, "2. The 18th", first)
    say(first, "{{*purposeLines}}")
    parent_map(root)[second].remove(second)
    say(find(root, "〇 출장성격"), "〇 출장성격 : {{nature}}")
    say(find(root, "〇 출장일정"), "〇 출장일정 : {{period}}")
    say(find(root, "〇 방문국"), "〇 방문국(기관) : {{visit}}")
    say(find(root, "〇 출장자"), "〇 출장자 : {{traveller}}")
    tb = tables(root)            # 0 title, 1 itinerary, 2 detail, 3 mileage, 4 activity, 5 insights
    one_row(tb[1], 1, ["*@itin.date", "@itin.text", "@itin.nights", "@itin.note"])
    one_row(tb[2], 2, ["*@detail.date", "*@detail.time", "*@detail.lines", "@detail.note"])
    plain_detail(tb[2])
    m = rows(tb[3])
    for r, side in ((m[1], "Out"), (m[2], "In")):
        cs = cells(r)
        keep_first(cs[1], "{{flight" + side + "}}")
        keep_first(cs[2], "{{mile" + side + "}}")
        keep_first(cs[3], "{{mileNote" + side + "}}")
    a = rows(tb[4])
    keep_first(cells(a[0])[1], "{{actTitle}}")
    keep_first(cells(a[1])[1], "{{actPurpose}}")
    keep_first(cells(a[2])[1], "{{actDate}}")
    keep_first(cells(a[3])[1], "{{actVisit}}")
    list_cell(cells(a[4])[1], "actLines")
    for tc in cells(a[4]):           # 활동내용: as tall as what is in it, not the sample's 8 cm
        tc.find(T("cellSz")).set("height", "8000")
    unhang(z, parts, root, {"{{actTitle}}", "{{actPurpose}}", "{{actVisit}}"})
    keep_first(cells(a[5])[1], "{{photos}}")
    s = rows(tb[5])
    list_cell(cells(s[1])[1], "insights", head=True)
    keep_first(cells(s[2])[1], "{{remarks}}")
    dated(root)
    drop_pictures(root, {"image1", "image2"})
    parts["Contents/section0.xml"] = H._write(root)
    strip_images(z, parts, {"image1", "image2"})
    write(z, parts, out)


# ── the plan ─────────────────────────────────────────────────────────────────
def plan(src, out):
    z = zipfile.ZipFile(src)
    parts = {}
    root = section(z, "Contents/section0.xml")
    say(find(root, "The 18th"), "{{title}} 관련 국외출장 계획(안)")
    p = find(root, "〇 출장목적")
    say(p, "〇 출장목적 : {{purposeInline}}")
    first = find(root, "1. 2nd", p)
    second = find(root, "2. The 18th", first)
    say(first, "{{*purposeLines}}")
    parent_map(root)[second].remove(second)
    say(find(root, "〇 출장기간"), "〇 출장기간 : {{period}}")
    say(find(root, "〇 방문국"), "〇 방문국(기관) : {{visit}}")
    say(find(root, "〇 출장자"), "〇 출장자 : {{traveller}}")
    tb = tables(root)            # 0 title, 1 need/effect, 2 itinerary, 3 detail, 4 budget, 5 per person, 6 account
    n = rows(tb[1])
    list_cell(cells(n[1])[1], "needs")
    list_cell(cells(n[2])[1], "effects")
    one_row(tb[2], 1, ["*@itin.date", "@itin.text", "@itin.nights", "@itin.note"])
    one_row(tb[3], 1, ["*@detail.date", "*@detail.time", "*@detail.lines", "@detail.note"])
    money(tb[4], tb[5])
    p = find(root, "- 식비(총")
    say(p, "   - {{bMeals}}")
    face(p, find(root, "* 합계(원)", p))
    dated(root)
    acc = cells(rows(tb[6])[1])
    keep_first(acc[0], "{{account}}")
    parts["Contents/section0.xml"] = H._write(root)
    # the annex: this year's earlier trips
    r1 = section(z, "Contents/section1.xml")
    t = tables(r1)[-1]
    one_row(t, 1, ["@prior.no", "@prior.period", "@prior.who", "*@prior.places", "*@prior.purposes"])
    parts["Contents/section1.xml"] = H._write(r1)
    strip_images(z, parts, {"image1"})
    write(z, parts, out)


if __name__ == "__main__":
    here = Path(__file__).resolve().parent
    plan(sys.argv[1], here / "trip_plan.hwpx")
    report(sys.argv[2], here / "trip_report.hwpx")
    print("wrote", here / "trip_plan.hwpx", here / "trip_report.hwpx")
