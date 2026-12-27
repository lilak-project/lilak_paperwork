"""A report record → the words its form wants, as the office writes them.

The record keeps plain data (dates as YYYY-MM-DD, times as HH:MM, lists); every
format the documents use lives here, so the form never has to be told twice:

  날짜     10월 20일(화요일), a range on two lines: 10월 20일(화요일) / ~10월 23일(금요일)
  기간     2026년 10월 18일 - 2026년 10월 24일 (6박 7일)   (plan)
           2026년 10월 18일 ∼ 10월 24일 (6박 7일)            (report)
  숙박     the days until the next row starts ("4일"); the last row "-"; a value typed
           in the row wins
  시간     6:00 / ~18:00
  작성일   26.04.28.  (the form wraps it: (’26.04.28.))
"""
from __future__ import annotations

from datetime import date

DAYS = "월화수목금토일"


def _d(s) -> date | None:
    try:
        return date.fromisoformat(str(s)[:10])
    except (TypeError, ValueError):
        return None


def day(s) -> str:
    d = _d(s)
    return f"{d.month}월 {d.day}일({DAYS[d.weekday()]}요일)" if d else ""


def day_lines(a, b=None) -> list[str]:
    """A row's date: one line, or the range on two (the second starting ~)."""
    if not _d(a):
        return [""]
    if _d(b) and _d(b) != _d(a):
        return [day(a), "~" + day(b)]
    return [day(a)]


def stay(start, end) -> str:
    a, b = _d(start), _d(end)
    if not (a and b) or b < a:
        return ""
    n = (b - a).days
    return f"({n}박 {n + 1}일)"


def period(start, end, plan: bool) -> str:
    a, b = _d(start), _d(end)
    if not a:
        return ""
    if not b:
        return f"{a.year}년 {a.month}월 {a.day}일"
    if plan:
        return f"{a.year}년 {a.month}월 {a.day}일 - {b.year}년 {b.month}월 {b.day}일 {stay(start, end)}"
    right = f"{b.month}월 {b.day}일" if b.year == a.year else f"{b.year}년 {b.month}월 {b.day}일"
    return f"{a.year}년 {a.month}월 {a.day}일 ∼ {right} {stay(start, end)}"


def nights(rows: list) -> list[str]:
    """Each row's 숙박: what was typed, else the days until the next row begins; the last '-'."""
    out = []
    for i, r in enumerate(rows):
        typed = str(r.get("nights") or "").strip()
        if typed:
            out.append(typed if not typed.isdigit() else f"{typed}일")
            continue
        a = _d(r.get("from"))
        nxt = next((_d(x.get("from")) for x in rows[i + 1:] if _d(x.get("from"))), None)
        if a and nxt and nxt > a:
            out.append(f"{(nxt - a).days}일")
        else:
            out.append("-")
    return out


def clock(t) -> str:
    """'06:00' → '6:00' (as the forms write it)."""
    t = str(t or "").strip()
    if len(t) >= 4 and t[0] == "0" and t[1].isdigit():
        return t[1:]
    return t


def lines(v) -> list[str]:
    if isinstance(v, list):
        return [str(x) for x in v]
    return [ln.rstrip() for ln in str(v or "").split("\n")] if str(v or "").strip() else []


def values(r: dict) -> dict:
    plan = r.get("kind") != "trip_report"
    purposes = [p for p in lines(r.get("purposes")) if p.strip()]
    itin = r.get("itin") or []
    stays = nights(itin)
    out = {
        "title": r.get("title") or "",
        "purposeInline": purposes[0] if len(purposes) == 1 else "",
        "purposeLines": [f"{i}. {p}" for i, p in enumerate(purposes, 1)] if len(purposes) > 1 else [],
        "period": period(r.get("start"), r.get("end"), plan),
        "visit": f"{r.get('country') or ''} ({r.get('institution') or ''})".replace(" ()", "").strip(),
        "traveller": f"{r.get('traveller') or ''} ({r.get('position') or ''})".replace(" ()", "").strip(),
        "itin": [{"date": day_lines(x.get("from"), x.get("to")), "text": x.get("text") or "",
                  "nights": stays[i], "note": x.get("note") or ""} for i, x in enumerate(itin)],
        "detail": [{"date": day_lines(x.get("from"), x.get("to")),
                    "time": [clock(x.get("tfrom") or "06:00"), "~" + clock(x.get("tto") or "18:00")],
                    "lines": [("∘" + ln if plan and ln.strip() and not ln.startswith(("∘", "•", "-")) else ln)
                              for ln in lines(x.get("lines"))],
                    "note": x.get("note") or ""} for x in (r.get("detail") or [])],
    }
    if plan:
        prior = r.get("prior") or []
        out.update(
            needs=lines(r.get("needs")), effects=lines(r.get("effects")),
            account=r.get("account") or "",
            prior=[{"no": str(i), "period": x.get("period") or "", "who": x.get("who") or "",
                    "places": lines(x.get("places")), "purposes": lines(x.get("purposes"))}
                   for i, x in enumerate(prior, 1)] or [{"no": "-", "period": "-", "who": "-", "places": ["-"], "purposes": ["-"]}],
        )
    else:
        out.update(
            nature=r.get("nature") or "연구·조사",
            flightOut=r.get("flightOut") or "", mileOut=r.get("mileOut") or "", mileNoteOut=r.get("mileNoteOut") or "",
            flightIn=r.get("flightIn") or "", mileIn=r.get("mileIn") or "", mileNoteIn=r.get("mileNoteIn") or "",
            actTitle=r.get("actTitle") or r.get("title") or "", actPurpose=r.get("actPurpose") or ", ".join(purposes),
            actDate=period(r.get("start"), r.get("end"), False), actVisit=r.get("actVisit") or "",
            actLines=lines(r.get("actLines")), insights=lines(r.get("insights")), remarks=r.get("remarks") or "-",
        )
    return out


FORMS = ("trip_plan", "trip_report")


def form_of(r: dict, asked: str = "") -> str:
    """The form to fill: the one asked for, else the record's own kind from when a plan and a
    report were two records. '' when there is none (a purchase, a form nobody made)."""
    if r.get("kind") in ("purchase", "shelf"):
        return ""
    form = asked or r.get("kind") or "trip_plan"
    return form if form in FORMS else ""


def filename(r: dict) -> str:
    kind = "계획안" if r.get("kind") != "trip_report" else "보고서"
    d = _d(r.get("start"))
    where = " ".join(x for x in (r.get("country"), r.get("institution"), d and f"{d.year}{d.month:02d}") if x)
    name = r.get("traveller") or ""
    base = f"국외출장{kind}({where})" + (f"_{name}" if name else "")
    return "".join(c for c in base if c not in '\\/:*?"<>|') + ".hwpx"


if __name__ == "__main__":   # self-check: python3 values.py
    rows = [{"from": "2026-10-18"}, {"from": "2026-10-19"}, {"from": "2026-10-20", "to": "2026-10-23"}, {"from": "2026-10-24"}]
    assert nights(rows) == ["1일", "1일", "4일", "-"]
    assert nights([{"from": "2026-10-18", "nights": "2"}, {"from": "2026-10-19"}]) == ["2일", "-"]
    assert day("2026-10-20") == "10월 20일(화요일)"
    assert day_lines("2026-10-20", "2026-10-23") == ["10월 20일(화요일)", "~10월 23일(금요일)"]
    assert period("2026-10-18", "2026-10-24", True) == "2026년 10월 18일 - 2026년 10월 24일 (6박 7일)"
    assert period("2026-10-18", "2026-10-24", False) == "2026년 10월 18일 ∼ 10월 24일 (6박 7일)"
    assert clock("06:00") == "6:00" and clock("18:00") == "18:00"
    v = values({"kind": "trip_plan", "purposes": ["a", "b"], "start": "2026-10-18", "traveller": "홍길동", "position": "선임연구원",
                "country": "일본", "institution": "RIKEN", "detail": [{"from": "2026-10-18", "lines": "출국\n∘이미"}]})
    assert v["purposeLines"] == ["1. a", "2. b"] and v["purposeInline"] == ""
    assert v["traveller"] == "홍길동 (선임연구원)" and v["visit"] == "일본 (RIKEN)"
    assert v["detail"][0]["time"] == ["6:00", "~18:00"] and v["detail"][0]["lines"] == ["∘출국", "∘이미"]
    assert v["prior"][0]["no"] == "-" and v["account"] == ""
    assert values({"kind": "trip_plan", "purposes": "하나"})["purposeInline"] == "하나"
    assert filename({"kind": "trip_report", "country": "일본", "institution": "RIKEN", "start": "2026-10-18", "traveller": "홍길동"}) \
        == "국외출장보고서(일본 RIKEN 202610)_홍길동.hwpx"
    assert form_of({"kind": "trip"}, "trip_report") == form_of({"kind": "trip_report"}) == "trip_report"
    assert form_of({"kind": "trip_report"}, "trip_plan") == form_of({}) == "trip_plan"
    assert form_of({"kind": "purchase"}, "trip_plan") == form_of({"kind": "shelf"}, "trip_plan") == form_of({"kind": "trip"}, "../x") == form_of({"kind": "trip"}) == ""
    assert values({"kind": "trip_report", "purposes": ["a", "b"]})["actPurpose"] == "a, b"
    print("ok")
