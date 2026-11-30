#!/usr/bin/env python3
"""Build the 8-topic routing vectors for Qwen3-0.6B-Q3_K_M from Korean anchor questions.

Developer command with a locally running llama.cpp --embedding --pooling mean server:
python build_production_vectors.py --model path/to/model.gguf --output ../prototypes.js
Requires numpy. The application only needs the finished prototype bank.
"""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np

from build_topic_vectors import DIMENSION, MODEL_SHA256, f32_base64, get_embedding


def fit(embeddings, labels, topic_count, regularization):
    center = embeddings.mean(axis=0)
    unit = embeddings - center
    unit /= np.linalg.norm(unit, axis=1)[:, None]
    targets = np.eye(topic_count)[labels]
    gram = unit @ unit.T + regularization * np.eye(len(unit))
    weights = (unit.T @ np.linalg.solve(gram, targets)).T
    reference_norm = np.mean([np.linalg.norm(unit[labels == i].mean(axis=0)) for i in range(topic_count)])
    weights *= reference_norm / np.mean(np.linalg.norm(weights, axis=1))
    return center, weights


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--model', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--examples', type=Path, default=Path(__file__).with_name('topic-examples.json'))
    parser.add_argument('--port', type=int, default=8080)
    args = parser.parse_args()
    with args.model.open('rb') as f:
        if hashlib.file_digest(f, 'sha256').hexdigest() != MODEL_SHA256:
            raise ValueError('Expected the Qwen3-0.6B Q3_K_M weights used by the app')
    examples = json.loads(args.examples.read_text(encoding='utf-8'))
    topics = list(examples)
    vectors = np.array([get_embedding(text, args.port) for texts in examples.values() for text in texts])
    labels = np.array([i for i, texts in enumerate(examples.values()) for _ in texts])
    center, weights = fit(vectors, labels, len(topics), 0.1)
    result = dict(pooling='mean', topics=topics, dimension=DIMENSION, center=f32_base64(center),
                  centers=f32_base64(weights.flatten()), sha256=MODEL_SHA256)
    serialized = json.dumps(result, ensure_ascii=False, separators=(',', ':'))
    args.output.write_text('globalThis.CompostTopicVectors=' + serialized + ';\n', encoding='utf-8')


if __name__ == '__main__':
    main()
