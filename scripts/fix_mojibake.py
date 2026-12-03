"""Repair UTF-8 text that was read as Windows-1252 and saved back as UTF-8 ("mojibake").

Symptoms: `…`, `—`, `→`, `é` and emojis show as 2–4 character garbage starting with `â`, `Ã`
or `ð` (e.g. `—` becomes a-circumflex + euro sign + right double quote).
Typical cause: Windows PowerShell 5.1 `Get-Content` / `Set-Content` without `-Encoding utf8`.

Each run of cp1252-mappable non-ASCII characters is converted back to bytes and decoded as UTF-8;
runs that do not decode cleanly (i.e. text that was already correct) are left untouched, so the
script is safe on files with a mix of corrupted and correct characters and is idempotent.

Usage (from repo root):
    python scripts/fix_mojibake.py <file> [<file> ...]
"""
import re
import sys

# char -> original byte, as Windows decodes cp1252 (undefined bytes 0x81/0x8D/0x8F/0x90/0x9D
# survive as the C1 controls U+0081..U+009D, which keeps 4-byte emojis recoverable)
REV = {}
for b in range(256):
    try:
        REV[bytes([b]).decode("cp1252")] = b
    except UnicodeDecodeError:
        REV[chr(b)] = b

NON_ASCII_CP = "".join(re.escape(c) for c in REV if ord(c) > 127)
RUN = re.compile(f"[{NON_ASCII_CP}]+")
SUSPICIOUS = re.compile(r"[âÃÂð][\x80-\xbfŒ-™]")


def fix_run(m: re.Match) -> str:
    s = m.group(0)
    try:
        return bytes(REV[c] for c in s).decode("utf-8")
    except UnicodeDecodeError:
        return s


def main(paths: list[str]) -> None:
    for path in paths:
        with open(path, encoding="utf-8", newline="") as f:
            text = f.read()
        fixed = RUN.sub(fix_run, text)
        if fixed != text:
            with open(path, "w", encoding="utf-8", newline="") as f:
                f.write(fixed)
        print(f"{path}: changed={fixed != text} suspicious_left={len(SUSPICIOUS.findall(fixed))}")


if __name__ == "__main__":
    main(sys.argv[1:])
