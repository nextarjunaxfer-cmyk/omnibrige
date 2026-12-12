#!/usr/bin/env python3
"""End-to-end test for /api/models and streaming /api/chat via the Worker proxy.

Usage:
  python3 scripts/test_chat_proxy.py --site-url https://YOUR-SITE [--model ID] [--stream true|false]
"""
import argparse
import json
import re
import sys
import time
import urllib.request
import urllib.error

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"

def http(method, url, body=None, timeout=60):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("User-Agent", UA)
    if body is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.headers.get("Content-Type", ""), r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers.get("Content-Type", "") if e.headers else "", e.read()
    except Exception as e:
        return 0, "", str(e).encode()

def read_sse_stream(url, payload, timeout=60):
    data = json.dumps(payload).encode()
    req = urllib.request.Request(url, data=data, method="POST")
    req.add_header("User-Agent", UA)
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            status = r.status
            ctype = r.headers.get("Content-Type", "")
            text = ""
            chunks = 0
            for raw in r:
                line = raw.decode("utf-8", "ignore")
                if line.startswith("data:"):
                    chunks += 1
                    try:
                        obj = json.loads(line[5:].strip())
                        delta = obj.get("choices", [{}])[0].get("delta", {})
                        text += delta.get("content", "") or delta.get("reasoning_content", "")
                    except Exception:
                        pass
            return status, ctype, chunks, text[:200]
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "ignore")[:500]
        return e.code, "", 0, body
    except Exception as e:
        return 0, "", 0, f"ERROR: {e}"

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--site-url", required=True, help="Base URL, e.g. https://omnibrige-command-center-mk2tb6.freebuff.site")
    ap.add_argument("--model", default=None, help="Only test this model")
    ap.add_argument("--stream", default="true", choices=["true", "false"])
    args = ap.parse_args()

    base = args.site_url.rstrip("/")
    use_stream = args.stream == "true"
    print(f"Site: {base}")
    print(f"Stream: {use_stream}\n")

    # 1) /api/models
    status, ctype, body = http("GET", base + "/api/models")
    print(f"GET /api/models -> {status} ({ctype})")
    live_ids = []
    if status == 200:
        try:
            data = json.loads(body)
            live_ids = [m.get("id") for m in data.get("data", []) if m.get("id")]
            print(f"  models returned: {len(live_ids)}")
        except Exception as e:
            print(f"  parse error: {e}")
            print(body[:500].decode("utf-8", "ignore"))
    else:
        print(body[:800].decode("utf-8", "ignore"))
        print("\nProxy not configured or upstream failed. Check NVIDIA_API_KEY secret in Sites > Secrets, then redeploy.")
        return 1

    # 2) Models to test: from datalist, intersect with live if available
    try:
        html = open("chat/index.html", encoding="utf-8").read()
        datalist = re.findall(r'<option value="([^"]+)">', html)
    except FileNotFoundError:
        datalist = []
    targets = [args.model] if args.model else [m for m in datalist if m in live_ids] or datalist
    print(f"\nTesting {len(targets)} model(s) (stream={use_stream})...\n")

    ok, fail = [], []
    for model in targets:
        payload = {
            "model": model,
            "messages": [{"role": "user", "content": "Reply with exactly: ok"}],
            "stream": use_stream,
            "max_tokens": 30,
        }
        t0 = time.time()
        if use_stream:
            status, ctype, chunks, text = read_sse_stream(base + "/api/chat", payload)
            dt = time.time() - t0
            good = status == 200 and chunks > 0
            print(f"{'OK  ' if good else 'FAIL'} {model}  [{dt:.1f}s] status={status} chunks={chunks} reply={text!r}")
        else:
            status, ctype, body = http("POST", base + "/api/chat", payload)
            dt = time.time() - t0
            text = ""
            try:
                obj = json.loads(body)
                text = obj.get("choices", [{}])[0].get("message", {}).get("content", "")
            except Exception:
                text = body[:200].decode("utf-8", "ignore")
            good = status == 200 and bool(text.strip())
            print(f"{'OK  ' if good else 'FAIL'} {model}  [{dt:.1f}s] status={status} reply={text[:120]!r}")
        (ok if good else fail).append(model)

    print(f"\nSummary: {len(ok)} succeeded, {len(fail)} failed")
    if ok:
        print("Succeeded:", ", ".join(ok))
    if fail:
        print("Failed:", ", ".join(fail))
    return 0 if not fail else 1

if __name__ == "__main__":
    sys.exit(main())
