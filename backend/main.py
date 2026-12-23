"""reports backend — documents written from a form: 국외출장계획안, 국외출장보고서.

One record is one document, or one purchase (kind "purchase": kept, no form yet). Its kind picks the form (templates/<kind>.hwpx, the
office's own file with tokens where the words go — templates/build.py makes them);
GET /api/reports/{id}/document fills it (values.py says the words, hwpx.py puts them
in) and answers the .hwpx. Photos are uploads beside the document (mount_uploads),
already made small by the page.
"""
import os
from pathlib import Path
from urllib.parse import quote

from fastapi import Depends, FastAPI, HTTPException
from fastapi.responses import Response
from lilak_portal_auth import signed_in

import hwpx
import values
from rackstore.store import Document, mount_spa, mount_uploads

DATA = Path(os.environ.get("REPORTS_DATA_DIR", "./data"))
PROJECT = os.environ.get("PORTAL_PROJECT", "")
DIST = Path(os.environ.get("REPORTS_DIST_DIR", "./dist"))
TEMPLATES = Path(__file__).resolve().parents[1] / "templates"
KINDS = {"trip_plan", "trip_report"}

DOC = Document(DATA / "data.json", keys=("reports", "settings"), keep_days=30)

app = FastAPI(title="reports")
DOC.mount(app, project=PROJECT)
# The photos (JPEG, PNG) and a purchase's papers (PDF; .hwpx .xlsx .docx are zips, .hwp .xls .doc
# compound files), beside the document. Nothing a browser would run (SVG, HTML).
mount_uploads(app, DATA / "uploads", heads=(b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n", b"%PDF-", b"PK\x03\x04", b"\xd0\xcf\x11\xe0"))


def _photos(rec: dict) -> list:
    out = []
    root = (DATA / "uploads").resolve()
    for ph in rec.get("photos") or []:
        uid, name = str(ph.get("id") or ""), str(ph.get("name") or "")
        p = (root / uid / name).resolve()
        if p.is_relative_to(root) and p.is_file():
            out.append({"data": p.read_bytes(), "w": ph.get("w"), "h": ph.get("h")})
    return out


@app.get("/api/reports/{rid}/document")
def document(rid: str, _: dict = Depends(signed_in)) -> Response:
    rec = next((r for r in DOC.read().get("reports") or [] if str(r.get("id")) == rid), None)
    if rec is None:
        raise HTTPException(404, "그 보고서가 없습니다.")
    kind = rec.get("kind") or "trip_plan"
    if kind not in KINDS:
        raise HTTPException(400, f"이 종류의 양식이 없습니다: {kind}")
    template = (TEMPLATES / f"{kind}.hwpx").read_bytes()
    body = hwpx.fill(template, values.values(rec), _photos(rec) if kind == "trip_report" else [])
    name = values.filename(rec)
    return Response(body, media_type="application/hwp+zip",
                    headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(name)}"})


# Must stay last: the catch-all would shadow /api/*.
mount_spa(app, DIST, name="reports")
