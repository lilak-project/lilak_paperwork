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
            tbl.remove(tr)
            for n, entry in enumerate(entries):
                row = copy.deepcopy(tr)
                look = lambda k, e=entry: e.get(k[len(key) + 2:]) if k.startswith(f"@{key}.") else get(k)  # noqa: E731
                _expand_lists(row, look)
                _replace_tokens(row, look)
                tbl.insert(at + n, row)
            changed = True
        if changed:
            trs = tbl.findall(T("tr"))
            tbl.set("rowCnt", str(len(trs)))
            for r, tr in enumerate(trs):
                for addr in tr.iter(T("cellAddr")):
                    addr.set("rowAddr", str(r))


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
        run = p.find(T("run"))
        for t in run.findall(T("t")):
            run.remove(t)
        for n, ph in enumerate(photos):
            ref = add_image(ph["data"])
            pw, ph_ = _size(ph.get("w"), 4), _size(ph.get("h"), 3)
            h = w * ph_ // pw
            ow, oh = pw * 75, ph_ * 75          # pixels → HWPUNIT at 96 dpi
            xml = _PIC.format(hp=HP, hc=HC, pid=1900000000 + n, inst=900000000 + n, z=100 + n, ow=ow, oh=oh, w=w, h=h,
                              cx=w // 2, cy=h // 2, sx=f"{w / ow:.6f}", sy=f"{h / oh:.6f}", ref=ref)
            run.append(ET.fromstring(xml))
            if n % per == per - 1 and n < len(photos) - 1:
                ET.SubElement(run, T("t")).append(ET.Element(T("lineBreak")))
            elif n < len(photos) - 1:
                ET.SubElement(run, T("t")).text = " "
        if not photos:
            ET.SubElement(run, T("t")).text = ""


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
    """The template with values in; photos: [{data: jpeg bytes, w, h}] for {{photos}}."""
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
        _expand_rows(root, get)
        _expand_lists(root, get)
        _place_photos(root, photos or [], add_image)
        _replace_tokens(root, get)
        _clean(root)
        parts[name] = _write(root)
    if images:
        hpf = parts["Contents/content.hpf"].decode("utf-8")
        items = "".join(f'<opf:item id="{ref}" href="BinData/{ref}.jpg" media-type="image/jpg" isEmbeded="1"/>' for ref, _ in images)
        parts["Contents/content.hpf"] = hpf.replace("</opf:manifest>", items + "</opf:manifest>").encode("utf-8")
        for ref, data in images:
            parts[f"BinData/{ref}.jpg"] = data
    parts.pop("Preview/PrvImage.png", None)        # the form's picture of itself would show the sample
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        # mimetype first and stored, as the format asks
        z.writestr(zipfile.ZipInfo("mimetype"), parts.pop("mimetype"), compress_type=zipfile.ZIP_STORED)
        for n, data in parts.items():
            z.writestr(n, data, compress_type=zipfile.ZIP_STORED if n.startswith("BinData/") else zipfile.ZIP_DEFLATED)
    return out.getvalue()
