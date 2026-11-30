import json
import shutil
import subprocess
from pathlib import Path

import pytest

from liftlab.bucketing import bucket, choose_variation, murmurhash3_32

RUNTIME = Path(__file__).resolve().parents[1] / "liftlab" / "static" / "snippet" / "runtime.js"


def test_known_murmur_vectors():
    assert murmurhash3_32("") == 0
    assert murmurhash3_32("hello") == 0x248BFA47
    assert murmurhash3_32("The quick brown fox jumps over the lazy dog") == 0x2E4FF723


def test_distribution_is_even():
    counts = [0, 0]
    for i in range(20000):
        counts[choose_variation(f"visitor-{i}", 42, [50, 50])] += 1
    assert abs(counts[0] - counts[1]) < 600


@pytest.mark.skipif(not shutil.which("node"), reason="node not installed")
def test_js_and_python_buckets_match():
    src = RUNTIME.read_text()
    start = src.index("function murmur(")
    end = src.index("function bucket(")
    js_fn = src[start:end]
    keys = [f"v{i}:{i % 7}" for i in range(300)] + ["héllo wörld:1", "日本語:2", "a:b:c"]
    script = js_fn + f"console.log(JSON.stringify({json.dumps(keys)}.map(function(k){{return murmur(k,0);}})));"
    out = subprocess.run(["node", "-e", script], capture_output=True, text=True, check=True).stdout
    assert json.loads(out) == [murmurhash3_32(k) for k in keys]
    assert bucket("abc", "1") == murmurhash3_32("abc:1") % 10000
