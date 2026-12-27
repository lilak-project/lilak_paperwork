"""Portal tidy: a purchase is named by what was bought, so it is not "nameless" for having no title;
photos or papers alone count too (they wait to be read). Run with the portal's python:
service_manager/.venv/bin/python lilak_rack/paperwork/tests/test_tidy.py"""
import json
import os
import sys
import tempfile
from pathlib import Path

os.environ.setdefault("PORTAL_DATA_ROOT", tempfile.mkdtemp(prefix="tidy-paperwork-"))
HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE.parents[1] / "service_manager"))
from app import tidy   # noqa: E402

rule = json.loads((HERE / "service.json").read_text())["capabilities"]["tidy"]
doc = {"reports": [
    {"id": "trip", "kind": "trip_plan", "title": "A trip"},
    {"id": "bought", "kind": "purchase", "goods": "gloves"},
    {"id": "photo", "kind": "purchase", "goods": "", "goodsPhotos": [{"id": "x"}]},
    {"id": "dropped", "kind": "purchase", "docs": [{"id": "y"}]},
    {"id": "empty", "kind": "purchase", "goods": "", "goodsPhotos": [], "currency": "KRW", "remarks": "-"},
]}
ids = lambda *a: [r["id"] for _, r in tidy.empty_records(doc, *a)]
assert ids(rule) == ["empty"]
assert "bought" in ids()          # what the rule prevents
print("tidy paperwork ok")
