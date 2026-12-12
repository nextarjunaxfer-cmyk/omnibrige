#!/usr/bin/env python3
"""Test the NVIDIA API with streaming and reasoning output.

The key is read from the environment. Never put it in this file.
  export NVIDIA_API_KEY=nvapi-...
  python3 scripts/test_nvidia.py [--model ID] [--prompt "text"]
"""
import argparse
import os
import sys

from openai import OpenAI


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="nvidia/nemotron-3-ultra-550b-a55b")
    ap.add_argument("--prompt", default="Write a limerick about the wonders of GPU computing.")
    ap.add_argument("--max-tokens", type=int, default=1024)
    args = ap.parse_args()

    key = os.environ.get("NVIDIA_API_KEY", "").strip()
    if not key:
        sys.exit("NVIDIA_API_KEY is not set. Save it in Freebuff -> Settings -> Project settings -> Secrets.")

    client = OpenAI(base_url="https://integrate.api.nvidia.com/v1", api_key=key)
    stream = client.chat.completions.create(
        model=args.model,
        messages=[{"role": "user", "content": args.prompt}],
        temperature=1,
        top_p=0.95,
        max_tokens=args.max_tokens,
        extra_body={"chat_template_kwargs": {"enable_thinking": True}},
        stream=True,
    )

    reasoning_chars = 0
    content_chars = 0
    print(f"model: {args.model}")
    for chunk in stream:
        if not chunk.choices:
            continue
        delta = chunk.choices[0].delta
        reasoning = getattr(delta, "reasoning_content", None)
        if reasoning:
            reasoning_chars += len(reasoning)
            print(reasoning, end="")
        if delta.content is not None:
            content_chars += len(delta.content)
            print(delta.content, end="")
    print(f"\n\nreasoning chars: {reasoning_chars}, answer chars: {content_chars}")
    return 0 if content_chars else 1


if __name__ == "__main__":
    sys.exit(main())
