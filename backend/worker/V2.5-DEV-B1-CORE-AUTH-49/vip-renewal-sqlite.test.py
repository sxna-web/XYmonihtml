#!/usr/bin/env python3
"""Isolated SQLite compatibility check for the exact VIP renewal INSERT in Worker.js.
This is not a Cloudflare D1 production or concurrency stress test.
"""
from pathlib import Path
import sqlite3

source = Path(__file__).with_name("Worker.js").read_text(encoding="utf-8")
needle = "const sql = `INSERT INTO admin_vip_activations"
start = source.index(needle) + len("const sql = `")
end = source.index("`;", start)
renewal_sql = source[start:end]

assert "SELECT ends_at FROM admin_vip_activations" in renewal_sql
assert "ORDER BY datetime(ends_at) DESC LIMIT 1" in renewal_sql
assert "datetime(ends_at) > datetime('now')" in renewal_sql

db = sqlite3.connect(":memory:")
db.execute("""CREATE TABLE admin_vip_activations(
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, card_id TEXT NOT NULL,
    days INTEGER NOT NULL, kind TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL
)""")
db.execute("""CREATE TABLE admin_vip_cards(
    id TEXT PRIMARY KEY, status TEXT NOT NULL, used_by TEXT, used_at TEXT
)""")
db.execute("""CREATE TABLE admin_audit_events(action TEXT NOT NULL, target_id TEXT NOT NULL)""")
db.execute(
    "INSERT INTO admin_vip_activations VALUES(?,?,?,?,?,?,?)",
    ("old", "u1", "prior", 30, "formal", "2099-01-01 00:00:00", "2099-02-01 00:00:00"),
)
db.executemany(
    "INSERT INTO admin_vip_cards(id,status) VALUES(?, 'unused')",
    [("c1",), ("c2",), ("c3",)],
)
db.commit()

def activate(card_id: str, activation_id: str, *, fail_audit: bool = False) -> None:
    try:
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
        db.execute(
            renewal_sql,
            (activation_id, "u1", card_id, 30, "u1", 30),
        )
        if fail_audit:
            raise sqlite3.IntegrityError("injected audit failure")
        db.execute(
            "INSERT INTO admin_audit_events(action,target_id) VALUES(?,?)",
            ("vip.activate", card_id),
        )
        db.commit()
    except Exception:
        db.rollback()
        raise

# Two different cards for one user must extend from the latest committed end time.
activate("c1", "activation-1")
activate("c2", "activation-2")
ends = [
    row[0] for row in db.execute(
        "SELECT ends_at FROM admin_vip_activations WHERE user_id='u1' ORDER BY datetime(ends_at)"
    )
]
assert ends[-2:] == ["2099-03-03 00:00:00", "2099-04-02 00:00:00"], ends
assert db.execute("SELECT COUNT(*) FROM admin_vip_cards WHERE status='used'").fetchone()[0] == 2

# Reusing the same card must fail and must not add another activation.
before = db.execute("SELECT COUNT(*) FROM admin_vip_activations").fetchone()[0]
try:
    activate("c1", "activation-duplicate")
    raise AssertionError("duplicate card activation unexpectedly succeeded")
except RuntimeError as exc:
    assert str(exc) == "CARD_NOT_UNUSED"
assert db.execute("SELECT COUNT(*) FROM admin_vip_activations").fetchone()[0] == before

# A failed audit within the same transaction must roll back card consumption and activation.
try:
    activate("c3", "activation-3", fail_audit=True)
    raise AssertionError("injected audit failure unexpectedly committed")
except sqlite3.IntegrityError:
    pass
assert db.execute("SELECT status FROM admin_vip_cards WHERE id='c3'").fetchone()[0] == "unused"
assert db.execute("SELECT COUNT(*) FROM admin_vip_activations WHERE card_id='c3'").fetchone()[0] == 0

print("VIP renewal SQLite compatibility: PASS (two-card accumulation, same-card rejection, audit rollback)")
