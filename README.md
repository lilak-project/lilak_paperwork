# paperwork

Rack service that writes 국외출장계획안 / 국외출장보고서 by filling the office's own .hwpx
forms (`templates/`). It sits **inside a `lilak_rack` checkout** as `lilak_rack/paperwork` (a submodule of it):
it uses `../racklist` and `../../lilak_ui`. `service.json` is the portal manifest seed.

    python3 tests/test_hwpx.py
