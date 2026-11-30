#!/usr/bin/env python3
"""Official JSON Schema Draft 2020-12 validation for APP Groups V2 fixtures."""
from __future__ import annotations

import copy
import json
import re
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


def expect_semantic_rejected(label: str, instance: dict) -> None:
    try:
        validate_h1_semantics(instance, Path("<negative-mutation>"))
    except (AssertionError, ValueError, UnicodeError):
        return
    raise AssertionError(f"negative semantic mutation unexpectedly accepted: {label}")


def validate_utf8_strings(value, label: str) -> None:
    if isinstance(value, str):
        try:
            value.encode("utf-8", "strict")
        except UnicodeEncodeError as exc:
            raise AssertionError(f"{label}: unpaired Unicode surrogate") from exc
    elif isinstance(value, list):
        for index, item in enumerate(value):
            validate_utf8_strings(item, f"{label}[{index}]")
    elif isinstance(value, dict):
        for key, item in value.items():
            validate_utf8_strings(key, f"{label}.<key>")
            validate_utf8_strings(item, f"{label}.{key}")


def validate_h1_semantics(instance: dict, path: Path) -> None:
    if instance.get("hash_kind") != "H1":
        return
    data = instance["input"]
    id_pattern = re.compile(r"^[A-Za-z0-9_-]{1,80}$")
    admin_id = data["admin_user_id"]
    if not id_pattern.fullmatch(admin_id):
        raise AssertionError(f"{path}: invalid root admin_user_id")
    generation = data["generation"]
    if type(generation) is not int or not 0 <= generation <= 9_007_199_254_740_991:
        raise AssertionError(f"{path}: generation must be a JSON integer in JS safe range")
    validate_utf8_strings(data, str(path))

    if sum(1 for group in data["groups"] if group["free"] is True) > 1:
        raise AssertionError(f"{path}: administrator may have at most one global FREE group")

    seen_groups = set()
    for group in data["groups"]:
        if group["admin_user_id"] != admin_id:
            raise AssertionError(f"{path}: group admin_user_id differs from catalog scope")
        if not id_pattern.fullmatch(group["id"]) or group["id"] in seen_groups:
            raise AssertionError(f"{path}: invalid/duplicate group ID")
        seen_groups.add(group["id"])
        if group["locked"] is not True or group["free"] is not (group["mode"] == "free"):
            raise AssertionError(f"{path}: invalid locked/free semantics")
        for list_name in ("card_ids", "entitlement_ids"):
            values = group[list_name]
            if len(values) != len(set(values)) or any(not id_pattern.fullmatch(value) for value in values):
                raise AssertionError(f"{path}: invalid/duplicate {list_name}")
        seen_nodes = set()
        for node in group["nodes"]:
            if not id_pattern.fullmatch(node["id"]) or node["id"] in seen_nodes:
                raise AssertionError(f"{path}: invalid/duplicate node ID")
            seen_nodes.add(node["id"])
            port = node["port"]
            if port is not None and (type(port) is not int or not 1 <= port <= 65535):
                raise AssertionError(f"{path}: node port must be null or a JSON integer in 1..65535")
            uri = node["uri"]
            if not isinstance(uri, str) or not uri or any(ch.isspace() for ch in uri):
                raise AssertionError(f"{path}: node URI must be nonblank and contain no whitespace")
            scheme = uri.split("://", 1)[0].lower() if "://" in uri else ""
            if scheme not in {"vless", "vmess", "trojan", "ss"}:
                raise AssertionError(f"{path}: unsupported Worker49 node URI scheme")
            if node["protocol"] is not None and node["protocol"].lower() != scheme:
                raise AssertionError(f"{path}: node protocol differs from URI scheme")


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
    if len(hash_files) != 10 or len(h2_files) != 7:
        raise AssertionError(
            f"expected 10 H1/H3 + 7 H2 fixtures; found {len(hash_files)} + {len(h2_files)}"
        )

    for path in hash_files:
        validate_fixture(hash_validator, path)
        validate_h1_semantics(load(path), path)
    for path in h2_files:
        validate_fixture(h2_validator, path)

    # Negative mutation regression checks.
    h1 = load(BASE / "hash-vectors/pending/H1-01.json")
    bad = copy.deepcopy(h1)
    bad["input"]["unexpected"] = True
    expect_rejected(hash_validator, "H1 input unknown property", bad)

    bad = copy.deepcopy(h1)
    bad["input"]["groups"][0]["admin_user_id"] = "admin_other"
    expect_semantic_rejected("H1 group admin scope mismatch", bad)

    bad = copy.deepcopy(h1)
    bad["input"]["generation"] = 7.0
    expect_semantic_rejected("H1 decimal generation lexical form", bad)

    bad = copy.deepcopy(h1)
    bad["input"]["groups"][0]["nodes"][0]["uri"] = "custom://opaque"
    expect_semantic_rejected("H1 unsupported Worker node URI scheme", bad)

    bad = copy.deepcopy(h1)
    bad["input"]["groups"][0]["nodes"].append(copy.deepcopy(bad["input"]["groups"][0]["nodes"][0]))
    expect_semantic_rejected("H1 duplicate node identity", bad)

    h1_multi = load(BASE / "hash-vectors/pending/H1-06.json")
    bad = copy.deepcopy(h1_multi)
    bad["input"]["groups"][0]["card_ids"].append(bad["input"]["groups"][0]["card_ids"][0])
    expect_semantic_rejected("H1 duplicate card ID", bad)

    bad = copy.deepcopy(h1)
    bad["input"]["groups"][0]["entitlement_ids"] = ["invalid id"]
    expect_semantic_rejected("H1 invalid entitlement ID", bad)

    h1_free = load(BASE / "hash-vectors/pending/H1-05.json")
    bad = copy.deepcopy(h1_free)
    bad["input"]["groups"][0]["free"] = False
    expect_rejected(hash_validator, "H1 FREE mode/free flag mismatch", bad)

    bad = copy.deepcopy(h1_free)
    second_free = copy.deepcopy(bad["input"]["groups"][0])
    second_free["id"] = "group_free_2"
    second_free["nodes"][0]["id"] = "node_free_2"
    bad["input"]["groups"].append(second_free)
    expect_semantic_rejected("H1 multiple FREE groups", bad)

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

    bad = copy.deepcopy(h1)
    bad["input"]["groups"][0]["nodes"][0]["name"] = ""
    expect_rejected(hash_validator, "H1 blank node name", bad)

    bad = copy.deepcopy(h1)
    bad["input"]["groups"][0]["nodes"][0]["protocol"] = ""
    expect_rejected(hash_validator, "H1 blank node protocol", bad)

    bad = copy.deepcopy(h1)
    bad["input"]["groups"][0]["nodes"][0]["server"] = ""
    expect_rejected(hash_validator, "H1 blank node server", bad)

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
    print(f"Fixture validation: PASS ({len(hash_files)} H1/H3 + {len(h2_files)} H2 = 17)")
    print("Negative schema mutation checks: PASS (14/14)")
    print("Negative H1 semantic checks: PASS (7/7)")
    verified_h1 = sum(
        1 for path in hash_files
        if load(path).get("hash_kind") == "H1" and load(path).get("status") == "verified"
    )
    pending_h1 = sum(
        1 for path in hash_files
        if load(path).get("hash_kind") == "H1" and load(path).get("status") != "verified"
    )
    print(f"H1 vector status: {verified_h1} verified, {pending_h1} pending")
    print("Status note: individual verified H1 vectors have dual APP/Worker evidence; overall H1 business-path integration is not frozen.")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"VALIDATION FAILED: {exc}", file=sys.stderr)
        raise SystemExit(1)
