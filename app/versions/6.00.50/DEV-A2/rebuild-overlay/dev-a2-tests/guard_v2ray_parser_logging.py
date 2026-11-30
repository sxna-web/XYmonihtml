#!/usr/bin/env python3
"""Keep optional native logging failures from aborting V2Ray URI parsing."""
from pathlib import Path
import sys

target = Path(sys.argv[1])
source = target.read_text()
replacements = {
    '            Logs.i("try v2rayN: " + e.readableMessage)':
        '            runCatching { Logs.i("try v2rayN: " + e.readableMessage) }',
    '        Logs.i("try Kitsunebi: " + e.readableMessage)':
        '        runCatching { Logs.i("try Kitsunebi: " + e.readableMessage) }',
}
for old, new in replacements.items():
    if source.count(old) != 1:
        raise SystemExit(f"Expected exactly one parser fallback log call: {old}")
    source = source.replace(old, new, 1)
target.write_text(source)
print("Guarded optional V2Ray fallback logging; parser fallbacks remain active.")
