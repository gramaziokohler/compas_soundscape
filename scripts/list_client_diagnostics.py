"""Print the browser crash / emergency log written by POST /api/public/client-diagnostics.

Usage (from the repo root, any Python 3.9+):
    python scripts/list_client_diagnostics.py            # last 50 events
    python scripts/list_client_diagnostics.py -n 200     # last 200
    python scripts/list_client_diagnostics.py --kind crash
    python scripts/list_client_diagnostics.py --json     # raw JSON lines

Reads backend/data/logs/client_diagnostics.jsonl and its rotated .1 file.
"""

import argparse
import json
from pathlib import Path

LOG = Path(__file__).resolve().parent.parent / "backend" / "data" / "logs" / "client_diagnostics.jsonl"


def _read_events() -> list:
    events = []
    for path in (LOG.with_suffix(".jsonl.1"), LOG):
        if not path.exists():
            continue
        for line in path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                try:
                    events.append(json.loads(line))
                except json.JSONDecodeError:
                    continue
    return events


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("-n", type=int, default=50, help="number of most recent events")
    parser.add_argument("--kind", choices=("crash", "emergency", "webgl-context-lost", "render-error"))
    parser.add_argument("--json", action="store_true", help="print raw JSON lines")
    args = parser.parse_args()

    events = [e for e in _read_events() if not args.kind or e.get("kind") == args.kind][-args.n:]
    if not events:
        print(f"No events in {LOG}")
        return
    for e in events:
        if args.json:
            print(json.dumps(e))
            continue
        d = e.get("details") or {}
        where = f"share {e['share_id']}" if e.get("share_id") else e.get("page", "?")
        summary = ", ".join(f"{k}={d[k]}" for k in ("reason", "memoryMB", "heapMB", "worstStallMs", "lastBeatAgeS") if k in d)
        print(f"{e.get('received_at', '?')[:19]}  {e.get('kind', '?'):<18} {where:<40} {summary}")


if __name__ == "__main__":
    main()
