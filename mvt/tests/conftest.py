import os
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault("LIFTLAB_SECRET_KEY", "test-secret")
os.environ.setdefault("LIFTLAB_ADMIN_EMAIL", "admin@test.local")
os.environ.setdefault("LIFTLAB_RATE_LIMIT_PER_MIN", "100000")
os.environ.setdefault("LIFTLAB_ADMIN_PASSWORD", "correct-horse-battery")


@pytest.fixture()
def client(tmp_path):
    from fastapi.testclient import TestClient
    from liftlab import db as dbmod
    from liftlab import snippet
    dbmod.configure(f"sqlite:///{tmp_path / 'test.db'}")
    snippet.invalidate()
    from liftlab.main import create_app
    app = create_app()
    with TestClient(app) as c:
        r = c.post("/api/auth/login", json={"email": "admin@test.local", "password": "correct-horse-battery"})
        assert r.status_code == 200, r.text
        c.headers.update({"X-LiftLab": "1"})
        yield c
