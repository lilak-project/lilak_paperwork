"""reports backend — documents written from a form: 국외출장계획안, 국외출장보고서.

One record is one trip, from which both are made, or one purchase (kind "purchase": kept, no
form yet), or a shelf (files that belong to no purchase). The forms are templates/<form>.hwpx, the office's own files with tokens where the
words go (templates/build.py makes them); GET /api/reports/{id}/document?form= fills one (values.py says the words, hwpx.py puts them
in) and answers the .hwpx. Photos are uploads beside the document (mount_uploads),
already made small by the page.
"""
import os
import re
import shutil
import subprocess
import tempfile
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

DOC = Document(DATA / "data.json", keys=("reports", "settings"), keep_days=30)

app = FastAPI(title="reports")
DOC.mount(app, project=PROJECT)
# Photos and a purchase's files, beside the document. Any kind: a purchase's box takes whatever is
# dropped, and serve_file gives what a browser would run (HTML, SVG) only as a download.
mount_uploads(app, DATA / "uploads")


def _photos(rec: dict) -> list:
    out = []
    root = (DATA / "uploads").resolve()
    for ph in rec.get("photos") or []:
        uid, name = str(ph.get("id") or ""), str(ph.get("name") or "")
        p = (root / uid / name).resolve()
        if p.is_relative_to(root) and p.is_file():
            data = p.read_bytes()
            w, h = (ph["w"], ph["h"]) if ph.get("w") and ph.get("h") else hwpx.dims(data)     # one not put in on the page
            out.append({"data": data, "w": w, "h": h})
    return out


# What a browser cannot show, made into what it can: a Hangul file by `rhwp`, a Word file by macOS's
# own textutil. Where neither is (the server), the page says so and the file is downloaded instead.
VIEWS = Path(tempfile.gettempdir()) / f"paperwork-view-{os.getuid()}"


def _turn(src: Path, out: Path) -> bool:
    if out.suffix == ".pdf":
        tool = shutil.which("rhwp") or shutil.which("rhwp", path=str(Path.home() / ".local/bin"))
        cmd = [tool, "export-pdf", str(src), "-o", str(out)]
    else:
        tool = shutil.which("textutil")
        cmd = [tool, "-convert", "html", str(src), "-output", str(out)]
    if not tool:
        return False
    try:
        subprocess.run(cmd, capture_output=True, timeout=60, check=True)
    except (OSError, subprocess.SubprocessError):
        return False
    return out.is_file()


@app.get("/api/view/{uid}/{name}")
def view(uid: str, name: str, _: dict = Depends(signed_in)) -> Response:
    root = (DATA / "uploads").resolve()
    src = (root / uid / name).resolve()
    if not re.fullmatch(r"[0-9a-f]{12}", uid) or src.parent != root / uid or not src.is_file():
        raise HTTPException(404, "파일이 없습니다.")
    end = {".hwp": ".pdf", ".hwpx": ".pdf", ".doc": ".html", ".docx": ".html", ".rtf": ".html"}.get(src.suffix.lower())
    if end:
        VIEWS.mkdir(mode=0o700, exist_ok=True)
        out = VIEWS / f"{uid}{end}"               # an upload never changes, so its page is made once
        if not out.is_file():
            with tempfile.TemporaryDirectory(dir=VIEWS) as d:      # whole or not at all
                made = Path(d) / f"a{end}"
                if _turn(src, made):
                    os.replace(made, out)
        if out.is_file():
            safe = {"X-Content-Type-Options": "nosniff", "Content-Disposition": "inline"}
            if end == ".html":                    # someone's document: it may draw itself, never run anything
                safe["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox"
            return Response(out.read_bytes(), media_type="application/pdf" if end == ".pdf" else "text/html; charset=utf-8", headers=safe)
    return Response("이 파일은 여기서 볼 수 없습니다. 내려받아 여세요.", status_code=501, media_type="text/plain; charset=utf-8")


@app.get("/api/reports/{rid}/document")
def document(rid: str, form: str = "", _: dict = Depends(signed_in)) -> Response:
    rec = next((r for r in DOC.read().get("reports") or [] if str(r.get("id")) == rid), None)
    if rec is None:
        raise HTTPException(404, "그 보고서가 없습니다.")
    kind = values.form_of(rec, form)
    if not kind:
        raise HTTPException(400, "이 종류의 양식이 없습니다.")
    rec = {**rec, "kind": kind}   # one record, either document
    template = (TEMPLATES / f"{kind}.hwpx").read_bytes()
    body = hwpx.fill(template, values.values(rec), _photos(rec) if kind == "trip_report" else [])
    name = values.filename(rec)
    return Response(body, media_type="application/hwp+zip",
                    headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(name)}"})


# Must stay last: the catch-all would shadow /api/*.
mount_spa(app, DIST, name="reports", idle=True)
