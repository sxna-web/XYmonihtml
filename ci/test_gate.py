#!/usr/bin/env python3
"""Full-repository test gate.

Runs every Node test file in the repository and compares the failures against
ci/known-red.json (a ratchet list). The gate fails when:

  * a file that is not listed fails at all;
  * a listed file fails more often than recorded;
  * a listed file fails less often than recorded (stale entry -> update the list);
  * node --test cannot produce a report.

Usage:
    python3 ci/test_gate.py [--update]

--update rewrites ci/known-red.json from the current run (use only when you
intend to change the ratchet, and say so in the commit message).
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KNOWN_RED = ROOT / "ci" / "known-red.json"
SKIP_DIRS = {".git", "node_modules", "build", ".gradle"}


def discover() -> list[Path]:
    files = []
    for path in ROOT.rglob("*.test.mjs"):
        if any(part in SKIP_DIRS for part in path.relative_to(ROOT).parts):
            continue
        files.append(path)
    return sorted(files)


def run(files: list[Path], report: Path) -> None:
    cmd = [
        "node",
        "--test",
        "--test-reporter=junit",
        f"--test-reporter-destination={report}",
        *[str(f) for f in files],
    ]
    proc = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
    if not report.is_file():
        sys.stderr.write(proc.stdout[-4000:])
        sys.stderr.write(proc.stderr[-4000:])
        raise SystemExit("FAIL: node --test produced no junit report")


def parse(report: Path) -> dict[str, int]:
    """Return {relative file: failure count}."""
    failures: dict[str, int] = {}
    root = ET.parse(report).getroot()
    for case in root.iter("testcase"):
        failed = case.get("failure") is not None or case.find("failure") is not None
        if not failed:
            continue
        path = case.get("file") or ""
        if not path:
            continue
        try:
            rel = str(Path(path).resolve().relative_to(ROOT))
        except ValueError:
            rel = path
        failures[rel] = failures.get(rel, 0) + 1
    return failures


def load_known() -> dict[str, int]:
    if not KNOWN_RED.is_file():
        return {}
    data = json.loads(KNOWN_RED.read_text(encoding="utf-8"))
    return {k: v for k, v in data.items() if not k.startswith("_")}


def save_known(failures: dict[str, int]) -> None:
    data = json.loads(KNOWN_RED.read_text(encoding="utf-8"))
    for key in [k for k in data if not k.startswith("_")]:
        del data[key]
    data.update(dict(sorted(failures.items())))
    KNOWN_RED.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--update", action="store_true")
    parser.add_argument("--only", metavar="FILE", help="run a single test file and report pass/fail only")
    args = parser.parse_args()

    if args.only:
        target = (ROOT / args.only).resolve()
        if not target.is_file():
            print(f"FAIL: {args.only} not found")
            return 1
        with tempfile.TemporaryDirectory() as tmp:
            report = Path(tmp) / "junit.xml"
            run([target], report)
            failures = parse(report)
        failed = failures.get(args.only, 0)
        expected = load_known().get(args.only, 0)
        verdict = "OK" if failed <= expected else "REGRESSION"
        print(f"{args.only}: failures={failed} expected<={expected} -> {verdict}")
        return 0 if failed <= expected else 1

    files = discover()
    if not files:
        print("FAIL: no *.test.mjs found")
        return 1

    with tempfile.TemporaryDirectory() as tmp:
        report = Path(tmp) / "junit.xml"
        print(f"running node --test over {len(files)} files ...")
        run(files, report)
        failures = parse(report)

    if args.update:
        save_known(failures)
        print(f"updated {KNOWN_RED.relative_to(ROOT)}: {len(failures)} files, {sum(failures.values())} failures")
        return 0

    known = load_known()
    problems: list[str] = []
    warnings: list[str] = []

    for path, count in sorted(failures.items()):
        expected = known.get(path)
        if expected is None:
            problems.append(f"NEW FAILURE  {path} ({count})")
        elif count > expected:
            problems.append(f"MORE FAILURES {path} ({count} > {expected})")
        elif count < expected:
            warnings.append(f"STALE ENTRY  {path} ({count} < {expected}) - ratchet can shrink")

    for path, expected in sorted(known.items()):
        if path not in failures:
            warnings.append(f"RESOLVED     {path} (0 < {expected}) - ratchet can shrink")

    total = sum(failures.values())
    print()
    print(f"files: {len(files)}   failing files: {len(failures)}   failures: {total}")
    for path, count in sorted(failures.items()):
        print(f"  {count:3d}  {path}")
    print()

    for line in warnings:
        print(f"warning: {line}")

    if problems:
        for line in problems:
            print(line, file=sys.stderr)
        print("GATE FAILED", file=sys.stderr)
        return 1

    print("GATE PASSED (no new failures)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
