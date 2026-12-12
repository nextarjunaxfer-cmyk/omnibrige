#!/usr/bin/env python3
"""Check that every ID in the chat model datalist exists in NVIDIA's live /v1/models
and is a chat-type model (not embed/guard/detector/etc.).

Usage: python3 scripts/check_nvidia_datalist.py
Exit code 0 = all pass, 1 = fail.
"""
import json
import re
import sys
import urllib.request

URL = "https://integrate.api.nvidia.com/v1/models"
FILES = ["chat/index.html", "chat/en/index.html"]

# Markers for non-chat model types in NVIDIA's catalog.
NON_CHAT_MARKERS = (
    "embed", "guard", "detector", "decider", "content-safety",
    "topic-control", "gliner", "pii", "nvclip", "ising",
    "cosmos", "riva-translate", "starcoder",
)

def is_chat(model_id: str) -> bool:
    low = model_id.lower()
    return not any(m in low for m in NON_CHAT_MARKERS)

def fetch_live_ids():
    req = urllib.request.Request(URL, headers={"Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.load(r)
    return {m["id"] for m in data.get("data", [])}

def main():
    live = fetch_live_ids()
    print(f"Live NVIDIA models: {len(live)}")
    ok = True
    for path in FILES:
        text = open(path, encoding="utf-8").read()
        ids = re.findall(r'<datalist id="modelList">(.*?)</datalist>', text, re.S)
        if not ids:
            print(f"FAIL {path}: no modelList datalist found")
            ok = False
            continue
        opts = re.findall(r'<option value="([^"]+)">', ids[0])
        if not opts:
            print(f"FAIL {path}: datalist is empty")
            ok = False
            continue
        if len(opts) != len(set(opts)):
            print(f"FAIL {path}: duplicate IDs in datalist")
            ok = False
        for mid in opts:
            if mid not in live:
                print(f"FAIL {path}: {mid} not in live /v1/models")
                ok = False
            elif not is_chat(mid):
                print(f"FAIL {path}: {mid} is not a chat model")
                ok = False
        print(f"{path}: {len(opts)} IDs checked")
    print("PASS" if ok else "FAIL")
    return 0 if ok else 1

if __name__ == "__main__":
    sys.exit(main())
