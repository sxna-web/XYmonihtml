#!/usr/bin/env python3
"""Re-seed the staging D1 with a testable FREE-group catalog.

Never stores the subscription URL or node URIs in the repository: they are read
from the environment at run time and written straight into D1.

Usage:
  export CLOUDFLARE_EMAIL=... CLOUDFLARE_API_KEY=... CLOUDFLARE_ACCOUNT_ID=...
  export STAGING_DB=starjump-staging
  export TEST_SUBSCRIPTION_URL='https://...'       # optional but recommended
  export TEST_ADMIN_ID=6f202b3fcc5745abaa70abc871e6b089   # optional; created when missing
  export TEST_SHARE_CODE=KSX3YF
  python3 docs/release/cloudflare/seed_staging_test_data.py

Requires: wrangler on PATH (npm i -g wrangler), network access.
Idempotent: repeated runs update the same rows.
"""
import base64
import hashlib
import json
import os
import subprocess
import sys
import urllib.parse
import urllib.request

DB = os.environ.get("STAGING_DB", "starjump-staging")
ADMIN = os.environ.get("TEST_ADMIN_ID", "6f202b3fcc5745abaa70abc871e6b089")
CODE = os.environ.get("TEST_SHARE_CODE", "KSX3YF").upper()
SUB = os.environ.get("TEST_SUBSCRIPTION_URL", "")
GROUP_ID = "grp_free_smoke_1"
SOURCE_ID = "src_real_1"


def q(v):
    return "'" + str(v).replace("'", "''") + "'"


def run(sql):
    r = subprocess.run(
        ["wrangler", "d1", "execute", DB, "--remote", "--json", "--command", sql],
        capture_output=True, text=True,
    )
    try:
        out = json.loads(r.stdout)[0]
    except Exception:
        out = {"success": False, "raw": (r.stdout or r.stderr)[-300:]}
    if not out.get("success"):
        print("FAILED:", sql.split("(")[0][:70], out.get("error") or out.get("raw", ""))
    return out


def fetch_nodes():
    if not SUB:
        print("no TEST_SUBSCRIPTION_URL; skipping node import")
        return []
    raw = urllib.request.urlopen(
        urllib.request.Request(SUB, headers={"User-Agent": "okhttp/4.12.0"}), timeout=30
    ).read()
    body = raw.decode("utf-8", "replace").strip()
    try:
        text = base64.b64decode(body + "=" * (-len(body) % 4)).decode("utf-8", "replace")
    except Exception:
        text = body
    rows = []
    for line in text.splitlines():
        uri = line.strip()
        if "://" not in uri:
            continue
        scheme = uri.split("://", 1)[0].lower()
        if scheme not in {"vless", "trojan", "ss"}:
            continue
        p = urllib.parse.urlsplit(uri)
        host, port = p.hostname, p.port
        if not host or not port:
            continue
        digest = hashlib.sha256(uri.encode()).hexdigest()
        rows.append({
            "id": f"n_{digest[:16]}", "name": (urllib.parse.unquote(p.fragment) or "节点")[:80],
            "protocol": scheme, "server": host, "port": port, "uri": uri, "fp": digest,
        })
    return rows


def main():
    for var in ("CLOUDFLARE_EMAIL", "CLOUDFLARE_API_KEY", "CLOUDFLARE_ACCOUNT_ID"):
        if not os.environ.get(var):
            sys.exit(f"missing {var}")

    run(f"""INSERT INTO app_users(id, username, password_hash, role, status, created_at)
            VALUES({q(ADMIN)}, 'test-admin', '', 'user', 'active', CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO NOTHING""")
    run(f"""INSERT INTO admin_share_codes(code, admin_user_id, created_at)
            VALUES({q(CODE)}, {q(ADMIN)}, CURRENT_TIMESTAMP)
            ON CONFLICT(code) DO NOTHING""")
    run(f"""INSERT INTO admin_app_perms(admin_user_id, links_enabled, max_links, free_group_enabled, updated_at)
            VALUES({q(ADMIN)}, 0, 0, 1, CURRENT_TIMESTAMP)
            ON CONFLICT(admin_user_id) DO UPDATE SET free_group_enabled = 1, updated_at = CURRENT_TIMESTAMP""")
    run(f"""INSERT INTO app_groups(id, admin_user_id, name, mode, sort, enabled, created_at)
            VALUES({q(GROUP_ID)}, {q(ADMIN)}, '星跃免费', 'free', 1, 1, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO NOTHING""")
    run(f"""INSERT INTO subscription_sources(id, name, url, tier, enabled, priority, created_at, updated_at)
            VALUES({q(SOURCE_ID)}, '订阅', 'about:blank', 'free', 1, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO NOTHING""")
    run(f"""INSERT INTO app_group_sources(group_id, source_id) VALUES({q(GROUP_ID)}, {q(SOURCE_ID)})
            ON CONFLICT DO NOTHING""")

    nodes = fetch_nodes()
    if nodes:
        values = ",\n".join(
            f"({q(n['id'])},{q(SOURCE_ID)},'订阅',{q(n['name'])},{q(n['protocol'])},{q(n['server'])},{n['port']},{q(n['uri'])},{q(n['fp'])},'free',1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)"
            for n in nodes
        )
        run("INSERT INTO node_records(id,source_id,source_name,name,protocol,server,port,uri,fingerprint,tier,enabled,last_seen,created_at,updated_at) VALUES "
            + values +
            " ON CONFLICT(id) DO UPDATE SET name=excluded.name, uri=excluded.uri, server=excluded.server, port=excluded.port, enabled=1, updated_at=CURRENT_TIMESTAMP")
        print(f"imported {len(nodes)} nodes")
    print("done. share code:", CODE, "| group:", GROUP_ID)


if __name__ == "__main__":
    main()
