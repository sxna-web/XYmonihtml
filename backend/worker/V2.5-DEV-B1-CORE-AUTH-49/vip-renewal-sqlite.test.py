#!/usr/bin/env python3
"""SQLite multi-connection transaction test for the exact VIP renewal INSERT in Worker.js.
This verifies SQLite serialization/rollback behavior only; it is not Cloudflare D1 validation.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import os
import sqlite3
import tempfile
import threading

source = Path(__file__).with_name("Worker.js").read_text(encoding="utf-8")
needle = "const sql = `INSERT INTO admin_vip_activations"
start = source.index(needle) + len("const sql = `")
end = source.index("`;", start)
renewal_sql = source[start:end]

assert "SELECT ends_at FROM admin_vip_activations" in renewal_sql
assert "ORDER BY datetime(ends_at) DESC LIMIT 1" in renewal_sql
assert "datetime(ends_at) > datetime('now')" in renewal_sql

def connect(path: str):
    db = sqlite3.connect(path, timeout=15, isolation_level=None)
    db.execute("PRAGMA busy_timeout=15000")
    return db

def initialize(path: str):
    db = connect(path)
    db.executescript("""
      CREATE TABLE admin_vip_activations(
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL, card_id TEXT NOT NULL,
        days INTEGER NOT NULL, kind TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL
      );
      CREATE TABLE admin_vip_cards(
        id TEXT PRIMARY KEY, status TEXT NOT NULL, used_by TEXT, used_at TEXT
      );
      CREATE TABLE admin_audit_events(action TEXT NOT NULL, target_id TEXT NOT NULL);
    """)
    db.execute(
        "INSERT INTO admin_vip_activations VALUES(?,?,?,?,?,?,?)",
        ("old", "u1", "prior", 30, "formal", "2099-01-01 00:00:00", "2099-02-01 00:00:00"),
    )
    db.executemany(
        "INSERT INTO admin_vip_cards(id,status) VALUES(?, 'unused')",
        [("c1",), ("c2",), ("c3",), ("c4",)],
    )
    db.close()

def activate(path: str, card_id: str, activation_id: str, *,
             fail_audit: bool = False, barrier=None):
    db = connect(path)
    try:
        if barrier:
            barrier.wait(timeout=10)
        db.execute("BEGIN IMMEDIATE")
        card = db.execute(
            "SELECT status FROM admin_vip_cards WHERE id = ?", (card_id,)
        ).fetchone()
        if not card or card[0] != "unused":
            raise RuntimeError("CARD_NOT_UNUSED")
        changed = db.execute(
            "UPDATE admin_vip_cards SET status='used', used_by=?, used_at=CURRENT_TIMESTAMP "
            "WHERE id=? AND status='unused'",
            ("u1", card_id),
        ).rowcount
        if changed != 1:
            raise RuntimeError("CARD_CONSUME_CONFLICT")
        db.execute(renewal_sql, (activation_id, "u1", card_id, 30, "u1", 30))
        if fail_audit:
            raise sqlite3.IntegrityError("injected audit failure")
        db.execute(
            "INSERT INTO admin_audit_events(action,target_id) VALUES(?,?)",
            ("vip.activate", card_id),
        )
        db.commit()
        return True
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()

with tempfile.TemporaryDirectory() as tmp:
    path = os.path.join(tmp, "vip-renewal.sqlite")
    initialize(path)

    # Two different cards submitted at the same time through independent SQLite connections.
    barrier = threading.Barrier(2)
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [
            pool.submit(activate, path, "c1", "activation-1", barrier=barrier),
            pool.submit(activate, path, "c2", "activation-2", barrier=barrier),
        ]
        assert all(f.result(timeout=20) for f in futures)

    db = connect(path)
    ends = [
        row[0] for row in db.execute(
            "SELECT ends_at FROM admin_vip_activations WHERE user_id='u1' ORDER BY datetime(ends_at)"
        )
    ]
    assert ends[-2:] == ["2099-03-03 00:00:00", "2099-04-02 00:00:00"], ends
    assert db.execute("SELECT COUNT(*) FROM admin_vip_cards WHERE status='used'").fetchone()[0] == 2
    db.close()

    # Two simultaneous attempts for the same card: exactly one may commit.
    same_barrier = threading.Barrier(2)
    def same_card_attempt(activation_id):
        try:
            return activate(path, "c3", activation_id, barrier=same_barrier)
        except RuntimeError as exc:
            if str(exc) == "CARD_NOT_UNUSED":
                return False
            raise
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(same_card_attempt, ["same-1", "same-2"]))
    assert sorted(results) == [False, True], results

    # An audit failure in the transaction must roll back both card consumption and activation.
    try:
        activate(path, "c4", "activation-rollback", fail_audit=True)
        raise AssertionError("injected audit failure unexpectedly committed")
    except sqlite3.IntegrityError:
        pass

    db = connect(path)
    assert db.execute("SELECT status FROM admin_vip_cards WHERE id='c4'").fetchone()[0] == "unused"
    assert db.execute("SELECT COUNT(*) FROM admin_vip_activations WHERE card_id='c4'").fetchone()[0] == 0
    assert db.execute("SELECT COUNT(*) FROM admin_vip_activations WHERE card_id='c3'").fetchone()[0] == 1
    db.close()

print("VIP renewal SQLite concurrency: PASS (different-card accumulation, same-card single winner, audit rollback)")
