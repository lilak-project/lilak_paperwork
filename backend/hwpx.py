"""Fill an HWPX form: the real document, with tokens where its words go.

A template is the office's own .hwpx with its sample text replaced by tokens, so the
document that comes out keeps every font, border and spacing of the form — only the
words change. In the section XML:

  {{key}}           inside a <hp:t>: the value's text (a list is joined with ", ").
  {{*key}}          a paragraph whose whole text this is: one copy of the paragraph per
                    line of the list `key` (none: one empty paragraph). A paragraph of
                    {{*key#}} right before it is the heading copy: a line starting "# "
                    is drawn with it (a group's name above its bullets).
  {{@rows.k}}       in a table row: the row is copied once per entry of the list `rows`
                    and {{@rows.k}} / {{*@rows.k}} read that entry. Rows are renumbered.
  {{photos}}        a paragraph whose text this is: the pictures of `photos`, side by
                    side, each as wide as the cell allows.

Values come as a flat dict made by the form (see fill() callers); everything here is
about the XML. The layout cache (<hp:linesegarray>) is dropped from every paragraph so
Hangul lays the new text out itself, and highlights (markpen) and memos are taken out.
"""
from __future__ import annotations

import copy
import io
import math
import re
import zipfile
from xml.etree import ElementTree as ET

HP = "http://www.hancom.co.kr/hwpml/2011/paragraph"
HC = "http://www.hancom.co.kr/hwpml/2011/core"
OPF = "http://www.idpf.org/2007/opf/"
T = lambda tag: f"{{{HP}}}{tag}"   # noqa: E731
TOKEN = re.compile(r"\{\{([^{}]+)\}\}")


# ── reading and writing a part, prefixes kept ────────────────────────────────
def _parse(xml: bytes) -> ET.Element:
    """Parse with every namespace registered under the prefix the file uses, so
    the part is written back with hp:/hc:/… and not ns0:."""
    for prefix, uri in re.findall(rb'xmlns:([\w]+)="([^"]+)"', xml[:4000]):
        ET.register_namespace(prefix.decode(), uri.decode())
    return ET.fromstring(xml)


def _write(root: ET.Element) -> bytes:
    body = ET.tostring(root, encoding="unicode")
    return ('<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>' + body).encode("utf-8")


# ── text of a paragraph ──────────────────────────────────────────────────────
def _text(p: ET.Element) -> str:
    """The paragraph's own words (not those of tables or pictures inside it)."""
    out = []
    for run in p.findall(T("run")):
        for t in run.findall(T("t")):
            out.append("".join(t.itertext()))
    return "".join(out)


def _set_text(t: ET.Element, text: str) -> None:
    for child in list(t):          # markpen marks, tabs: the new words stand alone
        t.remove(child)
    t.text = text


def _value(v) -> str:
    if v is None:
        return ""
    if isinstance(v, (list, tuple)):
        return ", ".join(_value(x) for x in v if _value(x))
    return str(v)


def _replace_tokens(el: ET.Element, get) -> None:
    """{{key}} in every <hp:t> under el."""
    for t in el.iter(T("t")):
        whole = "".join(t.itertext())
        if "{{" not in whole:
            continue
        _set_text(t, TOKEN.sub(lambda m: _value(get(m.group(1).strip())), whole))


# ── lists of paragraphs ──────────────────────────────────────────────────────
def _list_key(p: ET.Element):
    """('key', heading?) when the paragraph's whole text is {{*key}} / {{*key#}}."""
    m = re.fullmatch(r"\s*\{\{\*([^{}#]+?)(#?)\}\}\s*", _text(p))
    return (m.group(1).strip(), bool(m.group(2))) if m else None


def _with_text(proto: ET.Element, text: str) -> ET.Element:
    p = copy.deepcopy(proto)
    ts = list(p.iter(T("t")))
    if ts:
        _set_text(ts[0], text)
        for extra in ts[1:]:
            _set_text(extra, "")
    else:
        run = p.find(T("run"))
        if run is None:
            run = ET.SubElement(p, T("run"))
        ET.SubElement(run, T("t")).text = text
    return p


def _expand_lists(container: ET.Element, get) -> None:
    """Every run of {{*key}} paragraphs directly in container, and in every cell below."""
    for box in [container, *container.iter(T("subList"))]:
        kids = list(box)
        i = 0
        while i < len(kids):
            k = _list_key(kids[i]) if kids[i].tag == T("p") else None
            if not k:
                i += 1
                continue
            key, _ = k
            protos, j = {}, i
            while j < len(kids) and kids[j].tag == T("p") and (_list_key(kids[j]) or ("",))[0] == key:
                protos["head" if _list_key(kids[j])[1] else "item"] = kids[j]
                j += 1
            # (an element with no children is falsy: compare with None, never `or`)
            item = protos["item"] if "item" in protos else protos["head"]
            head = protos["head"] if "head" in protos else item
            lines = get(key)
            if isinstance(lines, str):
                lines = lines.split("\n")
            lines = [str(x) for x in (lines or [])]
            if "head" not in protos:            # bullets only: a blank line would be an empty bullet
                lines = [ln for ln in lines if ln.strip()]
            # Nothing to list: a cell keeps one empty paragraph (it may not be empty); the body loses the line
            if not lines and box.tag == T("subList"):
                lines = [""]
            # "# name" is a heading line; a blank line is a gap, drawn without the bullet
            made = [(_with_text(head, ln[2:].strip()) if ln.startswith("# ") else _with_text(head, "") if not ln.strip()
                     else _with_text(item, ln)) for ln in lines]
            at = list(box).index(kids[i])
            for old in kids[i:j]:
                box.remove(old)
            for n, p in enumerate(made):
                box.insert(at + n, p)
            kids = list(box)
            i = at + len(made)


# ── rows ─────────────────────────────────────────────────────────────────────
def _row_key(tr: ET.Element):
    m = re.search(r"\{\{\*?@([\w]+)\.", "".join(tr.itertext()))
    return m.group(1) if m else None


def _number_rows(tbl: ET.Element) -> None:
    """rowCnt and every cell's row, after rows came or went."""
    trs = tbl.findall(T("tr"))
    tbl.set("rowCnt", str(len(trs)))
    for r, tr in enumerate(trs):
        for addr in tr.iter(T("cellAddr")):
            addr.set("rowAddr", str(r))


def _expand_rows(root: ET.Element, get) -> None:
    for tbl in list(root.iter(T("tbl"))):
        rows = tbl.findall(T("tr"))
        changed = False
        for tr in rows:
            key = _row_key(tr)
            if not key:
                continue
            entries = get(key) or []
            at = list(tbl).index(tr)
            above = tbl.findall(T("tr"))
            here = above.index(tr)
            for r, up in enumerate(above[:here]):      # a cell from above that comes down past this row
                for span in up.iter(T("cellSpan")):
                    if r + int(span.get("rowSpan")) > here:
                        span.set("rowSpan", str(int(span.get("rowSpan")) + len(entries) - 1))
            tbl.remove(tr)
            for n, entry in enumerate(entries):
                row = copy.deepcopy(tr)
                look = lambda k, e=entry: e.get(k[len(key) + 2:]) if k.startswith(f"@{key}.") else get(k)  # noqa: E731
                _expand_lists(row, look)
                _replace_tokens(row, look)
                tbl.insert(at + n, row)
            changed = True
        if changed:
            _number_rows(tbl)


def _line_heights(header: bytes) -> dict:
    """paraPr id → its line spacing in per cent."""
    out = {}
    for el in _parse(header).iter():
        if el.tag.endswith("}paraPr"):
            ls = next((x for x in el.iter() if x.tag.endswith("}lineSpacing")), None)
            if ls is not None and ls.get("type") == "PERCENT":
                out[el.get("id")] = int(ls.get("value"))
    return out


def _fit(tbl: ET.Element, spacing: dict) -> None:
    """A filled table's rows as tall as their words, and its own height their sum. Left at the form's, few
    rows are drawn stretched over what follows and long cells are cut at their last lines.
    ponytail: lines are guessed from the characters' widths (12pt, a Latin one half as wide), not laid out."""
    em, highs = 1200, []
    for tr in tbl.findall(T("tr")):
        cells = [tc for tc in tr.findall(T("tc")) if tc.find(T("cellSpan")).get("rowSpan") == "1"]
        tall = 0
        for tc in cells:
            size = tc.find(T("cellSz"))
            room = max(em, int(size.get("width")) - 1020)
            need = 282
            for p in tc.iter(T("p")):
                text = _text(p)
                bullet = 4400 if len(text) > 20 else 0      # its mark, the margins, a word carried over
                wide = sum(em if ord(c) > 0x1100 else em * 0.55 for c in text)
                need += max(1, math.ceil(wide / max(em, room - bullet))) * em * spacing.get(p.get("paraPrIDRef"), 160) // 100
            tall = max(tall, int(size.get("height")), need)
        for tc in cells:
            tc.find(T("cellSz")).set("height", str(tall))
        highs.append(tall)
    for r, tr in enumerate(tbl.findall(T("tr"))):       # a cell over several rows: as tall as they are
        for tc in tr.findall(T("tc")):
            n = int(tc.find(T("cellSpan")).get("rowSpan"))
            if n > 1:
                tc.find(T("cellSz")).set("height", str(sum(highs[r:r + n])))
    tbl.find(T("sz")).set("height", str(sum(highs)))


# ── pictures ─────────────────────────────────────────────────────────────────
_PIC = """<hp:pic xmlns:hp="{hp}" xmlns:hc="{hc}" id="{pid}" zOrder="{z}" numberingType="PICTURE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="{inst}" reverse="0"><hp:offset x="0" y="0"/><hp:orgSz width="{ow}" height="{oh}"/><hp:curSz width="{w}" height="{h}"/><hp:flip horizontal="0" vertical="0"/><hp:rotationInfo angle="0" centerX="{cx}" centerY="{cy}" rotateimage="1"/><hp:renderingInfo><hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:scaMatrix e1="{sx}" e2="0" e3="0" e4="0" e5="{sy}" e6="0"/><hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/></hp:renderingInfo><hc:img binaryItemIDRef="{ref}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/><hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="{ow}" y="0"/><hc:pt2 x="{ow}" y="{oh}"/><hc:pt3 x="0" y="{oh}"/></hp:imgRect><hp:imgClip left="0" right="{ow}" top="0" bottom="{oh}"/><hp:inMargin left="0" right="0" top="0" bottom="0"/><hp:imgDim dimwidth="{ow}" dimheight="{oh}"/><hp:effects/><hp:sz width="{w}" widthRelTo="ABSOLUTE" height="{h}" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/><hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:shapeComment>그림입니다.</hp:shapeComment></hp:pic>"""


def _cell_width(root: ET.Element, p: ET.Element) -> int:
    """The width (HWPUNIT) of the cell holding p, less its margins; a page's text width otherwise."""
    parent = {c: q for q in root.iter() for c in q}
    q = p
    while q is not None and q.tag != T("tc"):
        q = parent.get(q)
    if q is None:
        return 42520
    sz = q.find(T("cellSz"))
    mg = q.find(T("cellMargin"))
    w = int(sz.get("width", "42520")) if sz is not None else 42520
    if mg is not None:
        w -= int(mg.get("left", "0")) + int(mg.get("right", "0"))
    return max(2000, w - 300)


def _size(v, dflt: int) -> int:
    """A photo's stored width or height: a positive whole number, else `dflt` (a record is user data)."""
    try:
        return max(1, int(float(v)))
    except (TypeError, ValueError, OverflowError):
        return dflt


def dims(data: bytes) -> tuple:
    """(width, height) of a JPEG or PNG, from its own bytes; (None, None) when they do not say."""
    if data.startswith(b"\x89PNG"):
        return int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big")
    at = 2
    while data.startswith(b"\xff\xd8") and at + 9 <= len(data) and data[at] == 0xFF:
        if data[at + 1] == 0xFF:                    # filling
            at += 1
        elif 0xC0 <= data[at + 1] <= 0xCF and data[at + 1] not in (0xC4, 0xC8, 0xCC):      # the frame
            return int.from_bytes(data[at + 7:at + 9], "big"), int.from_bytes(data[at + 5:at + 7], "big")
        else:
            at += 2 + int.from_bytes(data[at + 2:at + 4], "big")
    return None, None


def _place_photos(root: ET.Element, photos: list, add_image) -> None:
    """Swap the {{photos}} paragraph for pictures: two to a line, each half the cell (one
    alone too — across the whole cell a tall one took a page); heights keep each picture's shape."""
    for p in list(root.iter(T("p"))):
        if _text(p).strip() != "{{photos}}":
            continue
        width = _cell_width(root, p)
        per = 2
        gap = 300
        w = (width - gap * (per - 1)) // per
        # a paragraph for each line of pictures: a cell going on to the next page is cut between them
        box = next(q for q in root.iter() if p in list(q))
        bare = _with_text(p, "")
        at = list(box).index(p)
        tall = []                                   # each line's height
        for n, ph in enumerate(photos):
            if n % per == 0:
                line = p if n == 0 else copy.deepcopy(bare)
                if n:
                    box.insert(at + n // per, line)
                run = line.find(T("run"))
                for t in run.findall(T("t")):
                    run.remove(t)
            else:
                ET.SubElement(run, T("t")).text = " "
            ref = add_image(ph["data"])
            pw, ph_ = _size(ph.get("w"), 4), _size(ph.get("h"), 3)
            h = w * ph_ // pw
            if n % per == 0:
                tall.append(h)
            tall[-1] = max(tall[-1], h)
            ow, oh = pw * 75, ph_ * 75          # pixels → HWPUNIT at 96 dpi
            xml = _PIC.format(hp=HP, hc=HC, pid=1900000000 + n, inst=900000000 + n, z=100 + n, ow=ow, oh=oh, w=w, h=h,
                              cx=w // 2, cy=h // 2, sx=f"{w / ow:.6f}", sy=f"{h / oh:.6f}", ref=ref)
            run.append(ET.fromstring(xml))
        # the cell as tall as its pictures: the form's own height, made for its samples, ran on to an empty page
        for tr in root.iter(T("tr")):
            if any(box in list(tc) for tc in tr.findall(T("tc"))):
                for tc in tr.findall(T("tc")):
                    tc.find(T("cellSz")).set("height", str(sum(tall) + 400 * len(tall) if tall else 8000))
        if not photos:
            _set_text(p.find(T("run")).find(T("t")), "")


# ── cleaning ─────────────────────────────────────────────────────────────────
def _clean(root: ET.Element) -> None:
    parent = {c: q for q in root.iter() for c in q}
    for el in list(root.iter()):
        if el.tag == T("linesegarray"):
            parent[el].remove(el)
        elif el.tag in (T("markpenBegin"), T("markpenEnd")):
            # keep the text that followed the mark
            box = parent[el]
            kids = list(box)
            i = kids.index(el)
            if el.tail:
                if i == 0:
                    box.text = (box.text or "") + el.tail
                else:
                    kids[i - 1].tail = (kids[i - 1].tail or "") + el.tail
            box.remove(el)
    # memos: the fieldBegin(MEMO) control and its fieldEnd
    memo_ids = set()
    for ctrl in list(root.iter(T("ctrl"))):
        fb = ctrl.find(T("fieldBegin"))
        if fb is not None and fb.get("type") == "MEMO":
            memo_ids.add(fb.get("id"))
            parent[ctrl].remove(ctrl)
    for ctrl in list(root.iter(T("ctrl"))):
        fe = ctrl.find(T("fieldEnd"))
        if fe is not None and fe.get("beginIDRef") in memo_ids and ctrl in parent:
            parent[ctrl].remove(ctrl)


# ── the whole document ───────────────────────────────────────────────────────
def fill(template: bytes, values: dict, photos: list | None = None) -> bytes:
    """The template with values in; photos: [{data: jpeg or png bytes, w, h}] for {{photos}}."""
    src = zipfile.ZipFile(io.BytesIO(template))
    get = lambda k: values.get(k)  # noqa: E731
    parts = {n: src.read(n) for n in src.namelist()}
    images: list[tuple[str, bytes]] = []

    def add_image(data: bytes) -> str:
        used = {int(m) for m in re.findall(rb'id="image(\d+)"', parts["Contents/content.hpf"])}
        ref = f"image{max(used | {0}) + 1 + len(images)}"
        images.append((ref, data))
        return ref

    for name in [n for n in parts if re.fullmatch(r"Contents/section\d+\.xml", n)]:
        root = _parse(parts[name])
        lists = [t for t in root.iter(T("tbl")) if "{{*" in "".join(t.itertext())]
        _expand_rows(root, get)
        _expand_lists(root, get)
        _place_photos(root, photos or [], add_image)
        _replace_tokens(root, get)
        _clean(root)
        spacing = _line_heights(parts["Contents/header.xml"])
        for tbl in lists:
            _fit(tbl, spacing)
        parts[name] = _write(root)
    if images:
        hpf = parts["Contents/content.hpf"].decode("utf-8")
        kind = lambda data: "png" if data.startswith(b"\x89PNG") else "jpg"  # noqa: E731
        items = "".join(f'<opf:item id="{ref}" href="BinData/{ref}.{kind(d)}" media-type="image/{kind(d)}" isEmbeded="1"/>' for ref, d in images)
        parts["Contents/content.hpf"] = hpf.replace("</opf:manifest>", items + "</opf:manifest>").encode("utf-8")
        for ref, data in images:
            parts[f"BinData/{ref}.{kind(data)}"] = data
    parts.pop("Preview/PrvImage.png", None)        # the form's picture of itself would show the sample
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        # mimetype first and stored, as the format asks
        z.writestr(zipfile.ZipInfo("mimetype"), parts.pop("mimetype"), compress_type=zipfile.ZIP_STORED)
        for n, data in parts.items():
            z.writestr(n, data, compress_type=zipfile.ZIP_STORED if n.startswith("BinData/") else zipfile.ZIP_DEFLATED)
    return out.getvalue()
