#!/usr/bin/env python3
"""Shared embedding helpers and legacy v3.7 centroid builder.
Use build_production_vectors.py to regenerate the v3.8 routing vectors.

Start the exact Q3_K_M GGUF with a local llama.cpp server first:
  llama-server -m Qwen3-0.6B-Q3_K_M.gguf --host 127.0.0.1 --port 8080 --embedding --pooling mean
Then use:
  python build_topic_vectors.py --model Qwen3-0.6B-Q3_K_M.gguf --output prototypes.js
App users run the shipped assets without this script or Python.
"""
import argparse
import base64
import hashlib
import json
import math
from pathlib import Path
import struct
import urllib.request

MODEL_SHA256 = "30bb9f9222cf58c076277879881a24e7127a10be32076d76d8c70f8defc01f5d"
DIMENSION = 1024


def unit(vector):
    length = math.sqrt(math.fsum(x * x for x in vector))
    if not (length > 0 and math.isfinite(length)):
        raise ValueError("Expected a finite nonzero model vector.")
    return [v / length for v in vector]


def mean(vectors):
    return [math.fsum(col) / len(vectors) for col in zip(*vectors, strict=True)]


def f32_base64(values):
    return base64.b64encode(struct.pack(f"<{len(values)}f", *values)).decode("ascii")


def get_embedding(question, port):
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}/v1/embeddings",
        data=json.dumps({"input": question}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=90) as response:
        vector = json.load(response)["data"][0]["embedding"]
    if len(vector) != DIMENSION:
        raise ValueError(f"Unexpected embedding dimensions: {len(vector)}")
    return unit(vector)


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--port", type=int, default=8080)
    parser.add_argument("--examples", type=Path, default=Path(__file__).with_name("topic-examples.json"))
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    with args.model.open("rb") as reader:
        digest = hashlib.file_digest(reader, "sha256").hexdigest()
    if digest != MODEL_SHA256:
        raise RuntimeError("Use the exact Qwen3-0.6B Q3_K_M model named above.")
    examples = json.loads(args.examples.read_text(encoding="utf-8"))
    rows_by_topic = {topic: [get_embedding(q, args.port) for q in qs] for topic, qs in examples.items()}
    center = mean([v for rows in rows_by_topic.values() for v in rows])
    centers = []
    for rows in rows_by_topic.values():
        centered = [unit([a - b for a, b in zip(v, center, strict=True)]) for v in rows]
        centers.extend(mean(centered))
    result = {
        "pooling": "mean", "topics": list(examples), "dimension": DIMENSION,
        "center": f32_base64(center), "centers": f32_base64(centers), "sha256": digest,
    }
    args.output.write_text("globalThis.CompostTopicVectors=" + json.dumps(result, separators=(",", ":")) + ";\n", encoding="utf-8")


if __name__ == "__main__":
    run()
