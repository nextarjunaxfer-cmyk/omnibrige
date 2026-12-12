#!/usr/bin/env python3
"""Check that the chat model list comes from the live /api/models endpoint.

The datalist is filled at runtime, so the pages must ship no static <option>
entries, and the site must answer /api/models with a non-empty list.

Usage:
  python3 scripts/check_nvidia_datalist.py [--site-url URL] [--model ID]

Exit code 0 = all pass, 1 = fail.
"""
import argparse
import json
import re
import sys
import urllib.error
import urllib.request

DEFAULT_SITE = "https://omnibrige-command-center-mk2tb6.freebuff.site"
FILES = ["chat/index.html", "chat/en/index.html"]
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"


def get_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "ignore")
        try:
            data = json.loads(body)
        except Exception:
            data = {"raw": body[:200]}
        return e.code, data
    except Exception as e:
        return 0, {"raw": str(e)}


def check_pages():
    ok = True
    for path in FILES:
        text = open(path, encoding="utf-8").read()
        found = re.findall(r'<datalist id="modelList">(.*?)</datalist>', text, re.S)
        if not found:
            print(f"FAIL {path}: no modelList datalist found")
            ok = False
            continue
        if "<option" in found[0]:
            print(f"FAIL {path}: static <option> entries left in the datalist")
            ok = False
            continue
        print(f"{path}: datalist is empty in the page (filled at runtime)")
    return ok


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--site-url", default=DEFAULT_SITE, help="Base URL of the deployed site")
    ap.add_argument("--model", default=None, help="Check that this model ID is in the list")
    args = ap.parse_args()

    base = args.site_url.rstrip("/")
    ok = check_pages()

    status, data = get_json(base + "/api/models")
    print(f"GET {base}/api/models -> {status}")
    if status != 200:
        message = (data.get("error") or {}).get("message") if isinstance(data, dict) else ""
        print(f"FAIL the site did not return a model list. {message or data}")
        if status == 503:
            print("Set NVIDIA_API_KEY in Sites > Secrets for this environment, then deploy again.")
        return 1

    ids = [m.get("id") for m in data.get("data", []) if m.get("id")]
    if not ids:
        print("FAIL the model list is empty")
        return 1
    print(f"models returned: {len(ids)}")
    if args.model:
        if args.model in ids:
            print(f"OK {args.model} is in the list")
        else:
            print(f"FAIL {args.model} is not in the list")
            ok = False

    print("PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
