"""Deterministic bucketing — a byte-for-byte mirror of the snippet's JS.

A visitor's bucket is a pure function of (visitor_id, experiment_id), so
assignment is sticky across pages, devices that share an ID, and server
re-computation, without a lookup table. Mirrors MurmurHash3 x86 32-bit over
UTF-8 bytes, which is what the snippet uses.
"""

BUCKETS = 10_000


def murmurhash3_32(key: str, seed: int = 0) -> int:
    data = key.encode("utf-8")
    length = len(data)
    h = seed & 0xFFFFFFFF
    c1, c2 = 0xCC9E2D51, 0x1B873593
    rounded = length & ~3
    for i in range(0, rounded, 4):
        k = data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24)
        k = (k * c1) & 0xFFFFFFFF
        k = ((k << 15) | (k >> 17)) & 0xFFFFFFFF
        k = (k * c2) & 0xFFFFFFFF
        h ^= k
        h = ((h << 13) | (h >> 19)) & 0xFFFFFFFF
        h = (h * 5 + 0xE6546B64) & 0xFFFFFFFF
    k = 0
    tail = length & 3
    if tail == 3:
        k ^= data[rounded + 2] << 16
    if tail >= 2:
        k ^= data[rounded + 1] << 8
    if tail >= 1:
        k ^= data[rounded]
        k = (k * c1) & 0xFFFFFFFF
        k = ((k << 15) | (k >> 17)) & 0xFFFFFFFF
        k = (k * c2) & 0xFFFFFFFF
        h ^= k
    h ^= length
    h ^= h >> 16
    h = (h * 0x85EBCA6B) & 0xFFFFFFFF
    h ^= h >> 13
    h = (h * 0xC2B2AE35) & 0xFFFFFFFF
    h ^= h >> 16
    return h


def bucket(visitor_id: str, salt: str) -> int:
    return murmurhash3_32(f"{visitor_id}:{salt}") % BUCKETS


def in_traffic(visitor_id: str, experiment_id: int, traffic_percent: float) -> bool:
    return bucket(visitor_id, f"{experiment_id}:traffic") < traffic_percent * 100


def choose_variation(visitor_id: str, experiment_id: int, weights: list[float]) -> int:
    """Index of the variation for this visitor given relative weights."""
    total = sum(w for w in weights if w > 0)
    if total <= 0:
        return 0
    point = bucket(visitor_id, str(experiment_id)) / BUCKETS * total
    acc = 0.0
    for i, w in enumerate(weights):
        if w <= 0:
            continue
        acc += w
        if point < acc:
            return i
    return len(weights) - 1
