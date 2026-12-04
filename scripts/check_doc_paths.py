"""Check that agent-facing docs only name files and symbols that exist.

Run from the repo root:  python scripts/check_doc_paths.py
Exit 0 = clean, exit 1 = at least one dead reference (each is printed as file:line).

Two checks:
1. Glossary (docs/agents/GLOSSARY.md): every row's file exists and its symbol occurs in that file.
2. Docs listed in DOCS: every backticked token that looks like a repo path exists. A token counts as a
   path when it starts with a known top-level folder; globs, placeholders (<...>, {..}, *, …) and
   runtime folders (backend/data, backend/temp) are skipped.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GLOSSARY = ROOT / "docs" / "agents" / "GLOSSARY.md"
DOCS = ["AGENTS.md", "CLAUDE.md", "ARCHITECTURE.md", "docs/architecture", "docs/onboarding.md", ".cursor/rules"]
TOP_LEVEL = ("backend/", "frontend/", "scripts/", "docs/", "deploy/", ".github/", ".claude/", ".cursor/")
SKIP_PREFIXES = ("backend/data", "backend/temp", "backend/backups", "frontend/node_modules", "frontend/.next")
# Paths quoted as examples of a mistake, not as references.
IGNORE = {"backend/frontend"}
PLACEHOLDER = re.compile(r"[<>{}*…$]|\.\.\.|\[[a-z_]+\]")
BACKTICKED = re.compile(r"`([^`\s]+)`")


def doc_files() -> list[Path]:
    files: list[Path] = []
    for entry in DOCS:
        path = ROOT / entry
        if path.is_dir():
            files += sorted(p for p in path.rglob("*") if p.suffix in (".md", ".mdc"))
        elif path.is_file():
            files.append(path)
    return files


def check_glossary() -> list[str]:
    problems: list[str] = []
    if not GLOSSARY.is_file():
        return problems
    for number, line in enumerate(GLOSSARY.read_text(encoding="utf-8").splitlines(), 1):
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) != 4 or not cells[2].startswith("`"):
            continue
        rel, symbol = cells[2].strip("`"), cells[3].strip("`")
        target = ROOT / rel
        if not target.is_file():
            problems.append(f"docs/agents/GLOSSARY.md:{number}: missing file {rel}")
        elif symbol not in ("—", "-", "") and symbol not in target.read_text(encoding="utf-8", errors="replace"):
            problems.append(f"docs/agents/GLOSSARY.md:{number}: symbol {symbol} not found in {rel}")
    return problems


def check_paths() -> list[str]:
    problems: list[str] = []
    for doc in doc_files():
        rel_doc = doc.relative_to(ROOT).as_posix()
        for number, line in enumerate(doc.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
            for token in BACKTICKED.findall(line):
                token = token.rstrip(".,:;)").split(":")[0].split("#")[0]
                if not token.startswith(TOP_LEVEL) or token.startswith(SKIP_PREFIXES) or PLACEHOLDER.search(token) or token in IGNORE:
                    continue
                if not (ROOT / token).exists():
                    problems.append(f"{rel_doc}:{number}: missing path {token}")
    return problems


def main() -> int:
    problems = check_glossary() + check_paths()
    for problem in problems:
        print(problem)
    print(f"doc paths: {len(problems)} dead reference(s)" if problems else "doc paths OK")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
