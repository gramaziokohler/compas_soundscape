"""Keep the CSS colour tokens in frontend/src/app/globals.css honest.

Run from the repo root (stdlib only):

    python scripts/check_css_tokens.py                  # exit 0 = clean, 1 = problems
    python scripts/check_css_tokens.py --list-literals  # also list every colour literal in TS/TSX

Checks
  a) every custom property defined in globals.css is used in frontend/src, via var(--x), the bare
     name in a string (getCssColorHex('--x'), setProperty), its Tailwind class stem (bg-x, text-x, ...)
     or a dynamic `--prefix-${...}-suffix` template. Opt out on the definition line with `/* keep: why */`.
  b) the two dark palettes (prefers-color-scheme block and html[data-theme="dark"]) are identical,
     except for the allowlisted known differences below.
  c) a constant annotated `// must match --token` equals that token's light value.
  d) warning only: how many hex/rgb/hsl colour literals remain in non-test TS/TSX.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "frontend" / "src"
CSS = SRC / "app" / "globals.css"

# Dark-palette properties that may differ between the two blocks.
DARK_DIFF_ALLOWLIST = {
    "--color-reduced-border",  # pending owner decision, 2026-12-04
}

TW_PREFIXES = (
    "bg|text|border|border-[trblxyse]|ring|ring-offset|fill|stroke|from|via|to|outline|divide|"
    "shadow|decoration|accent|caret|placeholder|animate|font"
)
DECL_RE = re.compile(r"(--[\w-]+)\s*:\s*([^;{}]+);")
LITERAL_RE = re.compile(r"#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3,4}\b|\b0x[0-9a-fA-F]{6}\b|\brgba?\(|\bhsla?\(")
DYNAMIC_RE = re.compile(r"(?<![\w-])(--[\w-]+)\$\{[^}]*\}([\w-]*)")


def read(path):
    with open(path, encoding="utf-8", newline="") as fh:
        return fh.read()


def block_after(css, header):
    """Text between the `{` that follows `header` and its matching `}`."""
    start = css.find(header)
    if start < 0:
        return ""
    i = css.index("{", start) + 1
    depth, j = 1, i
    while depth and j < len(css):
        depth += {"{": 1, "}": -1}.get(css[j], 0)
        j += 1
    return css[i:j - 1]


def parse_block(text):
    return {m.group(1): " ".join(m.group(2).split()).lower() for m in DECL_RE.finditer(text)}


def src_files(exts):
    return [p for p in SRC.rglob("*") if p.suffix in exts and "node_modules" not in p.parts]


def is_test(path):
    return ".test." in path.name or "__tests__" in path.parts


def main():
    list_literals = "--list-literals" in sys.argv
    css = read(CSS)
    problems = []

    # --- (a) unused tokens -------------------------------------------------
    theme = block_after(css, "@theme inline")
    css_wo_theme = css.replace(theme, "")
    defs = {}  # name -> (line, keep)
    for no, line in enumerate(css.splitlines(), 1):
        m = re.match(r"\s*(--[\w-]+)\s*:", line)
        if m and m.group(1) not in defs:
            defs[m.group(1)] = (no, "/* keep:" in line)
    others = [(p, read(p)) for p in src_files({".ts", ".tsx", ".css", ".js", ".mjs"}) if p != CSS]
    blob = css_wo_theme + "\n" + "\n".join(t for _, t in others)
    dynamic = [(m.group(1), m.group(2)) for m in DYNAMIC_RE.finditer(blob) if m.group(2)]  # bare --color-${x} is too broad to prove anything
    for name, (no, keep) in sorted(defs.items(), key=lambda kv: kv[1][0]):
        if keep:
            continue
        esc = re.escape(name)
        used = re.search(r"var\(\s*" + esc + r"(?![\w-])", css_wo_theme)
        used = used or any(re.search(esc + r"(?![\w-])", t) for _, t in others)
        stem = re.match(r"--(?:color-|animate-|font-)?(.+)$", name).group(1)
        used = used or re.search(r"(?<![\w-])(?:" + TW_PREFIXES + r")-" + re.escape(stem) + r"(?![\w-])", blob)
        used = used or any(name.startswith(pre) and name.endswith(suf) for pre, suf in dynamic)
        if not used:
            problems.append(f"unused token {name} (globals.css:{no}); remove it or add /* keep: reason */")

    # --- (b) dark palettes -------------------------------------------------
    dark_mq = parse_block(block_after(css, ':root:not([data-theme="light"])'))
    dark_attr = parse_block(block_after(css, 'html[data-theme="dark"] {'))
    for name in sorted(set(dark_mq) | set(dark_attr)):
        if dark_mq.get(name) != dark_attr.get(name) and name not in DARK_DIFF_ALLOWLIST:
            problems.append(f"dark palettes differ on {name}: media={dark_mq.get(name)} attr={dark_attr.get(name)}")

    # --- (c) annotated constants -------------------------------------------
    light = parse_block(block_after(css, ":root {"))
    for path in src_files({".ts", ".tsx"}):
        for no, line in enumerate(read(path).splitlines(), 1):
            m = re.search(r"must match (--[\w-]+)", line)
            lit = re.search(r"#[0-9a-fA-F]{3,8}\b|0x[0-9a-fA-F]{6}\b", line.split("//")[0])
            if not (m and lit) or "globals.css" not in line:
                continue
            want = light.get(m.group(1))
            got = lit.group(0).lower().replace("0x", "#")
            if want is None:
                problems.append(f"{path.relative_to(ROOT)}:{no} refers to unknown token {m.group(1)}")
            elif want != got:
                problems.append(f"{path.relative_to(ROOT)}:{no} {got} != {m.group(1)} light value {want}")

    # --- (d) literal count (warning) ---------------------------------------
    count, hits = 0, []
    for path in src_files({".ts", ".tsx"}):
        if is_test(path):
            continue
        for no, line in enumerate(read(path).splitlines(), 1):
            if line.lstrip().startswith(("//", "*", "/*")):
                continue
            n = len(LITERAL_RE.findall(line))
            if n:
                count += n
                hits.append(f"  {path.relative_to(ROOT).as_posix()}:{no}: {line.strip()[:110]}")
    print(f"warning: {count} colour literals in non-test TS/TSX (hex/rgb/hsl); target is to lower it")
    if list_literals:
        print("\n".join(hits))

    for p in problems:
        print("ERROR:", p)
    print(f"{len(defs)} tokens checked, {len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
