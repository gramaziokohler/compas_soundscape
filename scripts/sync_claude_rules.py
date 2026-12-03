"""Regenerate .claude/rules/*.md from .cursor/rules/*.mdc.

The .mdc files are the single source of truth for project rules (Cursor reads them
natively). Claude Code cannot @-import .mdc files, so each glob-scoped .mdc gets a
small pointer in .claude/rules/ whose `paths:` frontmatter mirrors the .mdc `globs:`;
Claude Code loads the pointer only when it touches matching files. Each
`alwaysApply: true` .mdc gets a full generated copy without `paths:`, which Claude
Code loads at session start.

Usage (from repo root, any Python 3.8+, stdlib only):
    python scripts/sync_claude_rules.py          # rewrite pointers
    python scripts/sync_claude_rules.py --check  # exit 1 if any pointer is stale
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SOURCE_DIR = REPO_ROOT / ".cursor" / "rules"
TARGET_DIR = REPO_ROOT / ".claude" / "rules"
FRONTMATTER_RE = re.compile(r"\A---\r?\n(.*?)\r?\n---", re.DOTALL)
SAFE_GLOB_RE = re.compile(r"^[A-Za-z0-9_./*\-]+$")


def _field(frontmatter: str, key: str) -> str | None:
    match = re.search(rf"^{key}:\s*(.*)$", frontmatter, re.MULTILINE)
    return match.group(1).strip() if match else None


def render_always_on(mdc_path: Path, text: str, match: re.Match[str] | None) -> str:
    """Return a full copy of an always-on .mdc: no `paths:`, so Claude Code loads it at session start."""
    body = text[match.end():] if match else text
    body = body.replace("\r\n", "\n").lstrip("\n")
    header = (
        f"<!-- Generated from .cursor/rules/{mdc_path.name} by scripts/sync_claude_rules.py. "
        "Edit the .mdc, then rerun the script. -->\n\n"
    )
    return header + body.rstrip("\n") + "\n"


def render_pointer(mdc_path: Path) -> str | None:
    """Return the .claude/rules body for a .mdc: a pointer when glob-scoped, a full copy when alwaysApply."""
    text = mdc_path.read_text(encoding="utf-8")
    match = FRONTMATTER_RE.match(text)
    frontmatter = match.group(1) if match else ""
    globs_line = _field(frontmatter, "globs")
    if not globs_line:
        if (_field(frontmatter, "alwaysApply") or "").lower() == "true":
            return render_always_on(mdc_path, text, match)
        return None
    globs = [g.strip().strip("\"'") for g in globs_line.split(",") if g.strip()]
    unsafe = [g for g in globs if not SAFE_GLOB_RE.match(g)]
    if unsafe:
        raise ValueError(f"{mdc_path.name}: unexpected characters in globs {unsafe}")
    description = _field(frontmatter, "description") or ""
    lines = ["---", "paths:", *(f"  - {json.dumps(g)}" for g in globs), "---", ""]
    lines.append(
        f"Before editing files in this area, Read `.cursor/rules/{mdc_path.name}` "
        f"— the project rules for: {description}"
    )
    return "\n".join(lines) + "\n"


def expected_pointers() -> dict[str, str]:
    pointers: dict[str, str] = {}
    for mdc_path in sorted(SOURCE_DIR.glob("*.mdc")):
        body = render_pointer(mdc_path)
        if body is not None:
            pointers[f"{mdc_path.stem}.md"] = body
    return pointers


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="report drift without writing")
    args = parser.parse_args()

    expected = expected_pointers()
    existing = {p.name for p in TARGET_DIR.glob("*.md")} if TARGET_DIR.exists() else set()
    stale = [
        name
        for name, body in expected.items()
        if not (TARGET_DIR / name).exists()
        or (TARGET_DIR / name).read_text(encoding="utf-8") != body
    ]
    orphans = sorted(existing - expected.keys())

    if args.check:
        for name in stale:
            print(f"stale: .claude/rules/{name}")
        for name in orphans:
            print(f"orphan (no matching .mdc): .claude/rules/{name}")
        return 1 if stale or orphans else 0

    TARGET_DIR.mkdir(parents=True, exist_ok=True)
    for name in stale:
        (TARGET_DIR / name).write_text(expected[name], encoding="utf-8", newline="\n")
        print(f"wrote .claude/rules/{name}")
    for name in orphans:
        (TARGET_DIR / name).unlink()
        print(f"removed .claude/rules/{name}")
    if not stale and not orphans:
        print("pointers already in sync")
    return 0


if __name__ == "__main__":
    sys.exit(main())
