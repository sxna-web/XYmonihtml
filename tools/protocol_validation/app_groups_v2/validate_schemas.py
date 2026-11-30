#!/usr/bin/env python3
"""Official JSON Schema Draft 2020-12 validation for APP Groups V2 fixtures."""
from __future__ import annotations

import copy
import json
import sys
from pathlib import Path

from jsonschema import Draft202012Validator, FormatChecker

ROOT = Path(__file__).resolve().parents[3]
BASE = ROOT / "docs/protocols/app-groups-v2"
HASH_SCHEMA_PATH = BASE / "hash-vectors/vector.schema.json"
H2_SCHEMA_PATH = BASE / "receipt-vectors/receipt-vector.schema.json"


def load(path: Path):
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def validate_fixture(validator, path: Path) -> None:
    instance = load(path)
    errors = sorted(validator.iter_errors(instance), key=lambda e: list(map(str, e.absolute_path)))
    if errors:
        details = "; ".join(
            f"{'/'.join(map(str, error.absolute_path)) or '<root>'}: {error.message}"
            for error in errors
        )
        raise AssertionError(f"{path.relative_to(ROOT)}: {details}")


def expect_rejected(validator, label: str, instance: dict) -> None:
    if validator.is_valid(instance):
        raise AssertionError(f"negative mutation unexpectedly accepted: {label}")


def main() -> int:
    hash_schema = load(HASH_SCHEMA_PATH)
    h2_schema = load(H2_SCHEMA_PATH)

    # Official Draft 2020-12 meta-schema checks.
    Draft202012Validator.check_schema(hash_schema)
    Draft202012Validator.check_schema(h2_schema)

    hash_validator = Draft202012Validator(hash_schema, format_checker=FormatChecker())
    h2_validator = Draft202012Validator(h2_schema, format_checker=FormatChecker())

    hash_files = sorted((BASE / "hash-vectors/pending").glob("*.json"))
    h2_files = sorted((BASE / "receipt-vectors/pending").glob("*.json"))
    if len(hash_files) != 8 or len(h2_files) != 7:
        raise AssertionError(
            f"expected 8 H1/H3 + 7 H2 fixtures; found {len(hash_files)} + {len(h2_files)}"
        )

    for path in hash_files:
        validate_fixture(hash_validator, path)
    for path in h2_files:
        validate_fixture(h2_validator, path)

    # Negative mutation regression checks.
    h1 = load(BASE / "hash-vectors/pending/H1-01.json")
    bad = copy.deepcopy(h1)
    bad["input"]["unexpected"] = True
    expect_rejected(hash_validator, "H1 input unknown property", bad)

    h1_free = load(BASE / "hash-vectors/pending/H1-05.json")
    bad = copy.deepcopy(h1_free)
    bad["input"]["groups"][0]["free"] = False
    expect_rejected(hash_validator, "H1 FREE mode/free flag mismatch", bad)

    bad = copy.deepcopy(h1)
    bad["input"]["groups"][0]["locked"] = False
    expect_rejected(hash_validator, "H1 unlocked group", bad)

    bad = copy.deepcopy(h1)
    bad["input"]["groups"][0]["admin_user_id"] = "!"
    expect_rejected(hash_validator, "H1 invalid admin ID", bad)

    bad = copy.deepcopy(h1)
    bad["input"]["groups"][0]["nodes"][0]["port"] = 0
    expect_rejected(hash_validator, "H1 invalid node port zero", bad)

    bad = copy.deepcopy(h1)
    bad["input"]["groups"][0]["nodes"][0]["uri"] = None
    expect_rejected(hash_validator, "H1 null node URI", bad)

    h3 = load(BASE / "hash-vectors/pending/H3-01.json")
    bad = copy.deepcopy(h3)
    bad["input"]["node_id"] = "node_should_not_exist_for_group_tombstone"
    expect_rejected(hash_validator, "H3 group tombstone node_id mismatch", bad)

    bad = copy.deepcopy(h3)
    bad["input"]["device_id"] = "short"
    expect_rejected(hash_validator, "H3 invalid device ID length", bad)

    h2 = load(BASE / "receipt-vectors/pending/H2-01.json")
    bad = copy.deepcopy(h2)
    bad["input"]["prior_receipt"] = {"generation": 1, "snapshot_hash": "a" * 64, "extra": True}
    expect_rejected(h2_validator, "H2 prior_receipt unknown property", bad)

    h2_rollback = load(BASE / "receipt-vectors/pending/H2-06.json")
    bad = copy.deepcopy(h2_rollback)
    bad["expected_behavior"]["ack_sent"] = True
    expect_rejected(h2_validator, "H2 rollback with ACK sent", bad)

    bad = copy.deepcopy(h2)
    bad["vector_id"] = "H1-INVALID"
    expect_rejected(h2_validator, "H2 vector ID prefix mismatch", bad)

    print("Draft 2020-12 meta-schema: PASS (2 schemas)")
    print(f"Fixture validation: PASS ({len(hash_files)} H1/H3 + {len(h2_files)} H2 = 15)")
    print("Negative mutation checks: PASS (11/11)")
    print("Status note: fixtures remain pending_cross_implementation; no APP/Worker interoperability is implied.")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"VALIDATION FAILED: {exc}", file=sys.stderr)
        raise SystemExit(1)
