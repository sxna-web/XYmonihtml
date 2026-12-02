#!/usr/bin/env python3
"""Print the latest DEV-A2 signed-APK build: version, run id, artifact and link.

Usage: python3 scripts/ci-status.py
No token needed (public repo pages); avoids the rate-limited GitHub API.
"""
import html
import re
import time
import urllib.request

WF = "https://github.com/sxna-web/XYmonihtml/actions/workflows/dev-a2-signed-apk.yml"


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    return urllib.request.urlopen(req, timeout=20).read().decode("utf-8", "replace")


def main():
    page = get(WF + "?x=" + str(int(time.time())))
    run = re.search(r"/actions/runs/(\d+)", page)
    if not run:
        print("no run found")
        return
    run_id = run.group(1)
    detail = html.unescape(get(f"https://github.com/sxna-web/XYmonihtml/actions/runs/{run_id}"))
    failed = 'aria-label="failed' in detail
    pending = bool(re.search(r"(in_progress|queued)", page, re.I))
    ver = re.search(r"run(\d+)-arm64-v8a-signed", detail)
    version = f"6.00.{int(ver.group(1)) + 44}" if ver else "?"
    print(f"run       : {run_id}")
    print(f"status    : {'pending' if pending else ('FAILED' if failed else 'success')}")
    print(f"version   : {version}")
    print(f"artifact  : starjump-6.00.50-dev-a2-run{ver.group(1) if ver else '?'}-arm64-v8a-signed")
    print(f"link      : https://github.com/sxna-web/XYmonihtml/actions/runs/{run_id}")


if __name__ == "__main__":
    main()
