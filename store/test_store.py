import json, hashlib, re, sqlite3
from urllib.parse import urlparse, parse_qs
import pytest
import app as store
import payments

SALT = "7d901dad245fd0ff6bc20d06"


def build(tmp_path, **extra):
    (tmp_path / "games").mkdir(exist_ok=True)
    for n in "ab":
        (tmp_path / "games" / f"{n}.zip").write_bytes(b"zip-" + n.encode())
    games = [dict(slug=n, title=n.upper(), blurb="", tags=[], price_cents=200, file=f"{n}.zip")
             for n in "abc"]  # c has no file
    (tmp_path / "games.json").write_text(json.dumps(games))
    return store.create_app({"SECRET_KEY": "x", "PAYMENT_PROVIDER": "test", "MIN_ORDER_CENTS": "295",
        "DATABASE": str(tmp_path / "t.db"), "GAMES_DIR": str(tmp_path / "games"),
        "CATALOG": str(tmp_path / "games.json"), **extra})


@pytest.fixture
def live(tmp_path, monkeypatch):
    mail = []
    monkeypatch.setattr(store, "send_mail", lambda *a: mail.append(a))
    app = build(tmp_path, PAYMENT_PROVIDER="ccbill", BASE_URL="https://shop.example",
                CCBILL_FLEX_ID="flex", CCBILL_SALT=SALT, CCBILL_WEBHOOK_KEY="hook",
                SMTP_HOST="h", MAIL_FROM="a@b.c", SUPPORT_EMAIL="a@b.c")
    app.mail, app.path = mail, str(tmp_path / "t.db")
    return app


def visitor(app):
    c = app.test_client()
    base = app.config["BASE_URL"]
    c.environ_base["wsgi.url_scheme"] = "https" if base.startswith("https") else "http"
    c.post("/enter")
    return c


def buy(c, slugs="ab"):
    for s in slugs:
        c.post(f"/cart/add/{s}")
    return c.post("/checkout", data={"email": "Me@Example.com"})


def order_row(app):
    conn = sqlite3.connect(app.path)
    conn.row_factory = sqlite3.Row
    return conn.execute("SELECT * FROM orders").fetchone()


def sale(ref, price="4.00", txn="T1", **extra):
    return {"subscriptionId": "S1", "transactionId": txn, "X-order": ref,
            "subscriptionInitialPrice": price, "subscriptionCurrencyCode": "840",
            "dynamicPricingValidationDigest": hashlib.md5(f"S11{SALT}".encode()).hexdigest(), **extra}


def hook(app, event, data, key="hook"):
    return app.test_client().post(f"/webhooks/ccbill/{key}?eventType={event}", json=data).status_code


def test_ccbill_documented_digest():
    assert payments._md5("10.0030840" + SALT) == "a7459445d0e5dc0963fe736dc5cf900b"


def test_age_gate_and_safe_redirect(tmp_path):
    c = build(tmp_path).test_client()
    assert b"Adults only" in c.get("/cart").data
    assert c.post("/enter", data={"next": "//evil.example"}).location == "/"
    assert b"<h1>Games" in c.get("/").data


def test_test_mode_purchase(tmp_path):
    c = visitor(build(tmp_path))
    pay = buy(c).location
    token = pay.rsplit("/", 1)[1]
    assert c.get(f"/library/{token}/a").status_code == 404  # unpaid
    c.post(pay)
    assert c.get("/thanks").location == f"/library/{token}"
    for _ in range(2):
        assert c.get(f"/library/{token}/a").data == b"zip-a"


def test_minimum_and_missing_file(tmp_path):
    c = visitor(build(tmp_path))
    assert c.post("/cart/add/c").status_code == 404
    assert buy(c, "a").location == "/cart"
    assert b"$2.95" in c.get("/cart").data


def test_live_purchase_then_chargeback(live):
    c = visitor(live)
    q = parse_qs(urlparse(buy(c).location).query)
    row = order_row(live)
    assert q["initialPrice"] == ["4.00"] and q["X-order"] == [row["ref"]]
    c.get("/thanks")
    assert c.get(f"/library/{row['token']}/a").status_code == 404  # returning isn't paying
    assert hook(live, "NewSaleSuccess", sale(row["ref"])) == 200
    assert hook(live, "NewSaleSuccess", sale(row["ref"])) == 200
    assert len(live.mail) == 1 and "https://shop.example/library/" in live.mail[0][2]
    assert c.get(f"/library/{row['token']}/a").status_code == 200
    assert c.get(f"/library/{row['token']}/c").status_code == 404  # not bought
    hook(live, "Refund", {"transactionId": "T1", "amount": "2.00"})
    assert order_row(live)["status"] == "paid"
    hook(live, "Chargeback", {"transactionId": "T1", "amount": "4.00"})
    assert c.get(f"/library/{row['token']}/a").status_code == 404
    hook(live, "NewSaleSuccess", sale(row["ref"]))
    assert order_row(live)["status"] == "revoked"


@pytest.mark.parametrize("change", [
    {"subscriptionInitialPrice": "2.00"}, {"subscriptionInitialPrice": "NaN"},
    {"subscriptionCurrencyCode": "392"}, {"dynamicPricingValidationDigest": "bad"}, {"X-order": "nope"}])
def test_bad_sales_rejected(live, change):
    buy(visitor(live))
    assert hook(live, "NewSaleSuccess", {**sale(order_row(live)["ref"]), **change}) == 400
    assert order_row(live)["status"] == "pending"


def test_webhook_key_and_no_test_checkout(live):
    c = visitor(live); buy(c)
    row = order_row(live)
    assert hook(live, "NewSaleSuccess", sale(row["ref"]), key="wrong") == 404
    assert c.post(f"/test-pay/{row['token']}").status_code == 404


def test_resend_is_private_and_limited(live):
    c = visitor(live); buy(c)
    hook(live, "NewSaleSuccess", sale(order_row(live)["ref"]))
    live.mail.clear()
    for e in ("me@example.com", "me@example.com", "stranger@example.com"):
        assert c.post("/resend", data={"email": e}).location == "/resend"
    assert len(live.mail) == 1


def test_provider_must_be_chosen(tmp_path):
    with pytest.raises(RuntimeError):
        build(tmp_path, PAYMENT_PROVIDER="")
