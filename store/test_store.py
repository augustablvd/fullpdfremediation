import json
import sqlite3
import pytest
import app as store
import payments

def build(tmp_path, **extra):
    (tmp_path / "games").mkdir(exist_ok=True)
    for n in "ab":
        (tmp_path / "games" / f"{n}.zip").write_bytes(b"zip-" + n.encode())
    games = [dict(slug=n, title=n.upper(), blurb="", tags=[], price_cents=200, file=f"{n}.zip")
             for n in "abc"]  # c has no file
    (tmp_path / "games.json").write_text(json.dumps(games))
    return store.create_app({"SECRET_KEY": "x", "PAYMENT_PROVIDER": "test", 
        "DATABASE": str(tmp_path / "t.db"), "GAMES_DIR": str(tmp_path / "games"),
        "CATALOG": str(tmp_path / "games.json"), **extra})


class FakePayPal(payments.PayPal):
    """Replaces only the network call, so the real client code is exercised."""
    calls, fail, genuine = None, None, True

    def _send(self, method, path, body, headers):
        self.calls.append((path, body, headers))
        if self.fail and path.endswith(self.fail[0]):
            raise payments.PayPalError("boom", self.fail[1])
        if path.endswith("/token"):
            return {"access_token": "t"}
        if path == "/v2/checkout/orders":
            self.unit = json.loads(body)["purchase_units"][0]
            return {"id": "PP1", "links": [{"rel": "payer-action", "href": "https://paypal.example/pay"}]}
        if path.endswith("verify-webhook-signature"):
            json.loads(body)  # the spliced body must still be valid JSON
            return {"verification_status": "SUCCESS" if self.genuine else "FAILURE"}
        return {"purchase_units": [{"payments": {"captures": [capture(self.unit["custom_id"])]}}]}


def capture(ref, value="4.00", currency="USD", **extra):
    return {"id": "CAP1", "status": "COMPLETED", "custom_id": ref,
            "amount": {"currency_code": currency, "value": value}, **extra}


@pytest.fixture
def live(tmp_path, monkeypatch):
    mail, made = [], []

    def make(*args):
        made.append(FakePayPal(*args))
        made[0].calls = []
        return made[0]
    monkeypatch.setattr(store, "send_mail", lambda *a: mail.append(a))
    monkeypatch.setattr(payments, "PayPal", make)
    app = build(tmp_path, PAYMENT_PROVIDER="live", BASE_URL="https://shop.example",
                PAYPAL_CLIENT_ID="id", PAYPAL_SECRET="s", PAYPAL_WEBHOOK_ID="w",
                SMTP_HOST="h", MAIL_FROM="a@b.c", SUPPORT_EMAIL="a@b.c")
    app.mail, app.path, app.paypal = mail, str(tmp_path / "t.db"), made[0]
    return app


def visitor(app):
    c = app.test_client()
    c.environ_base["wsgi.url_scheme"] = app.config["BASE_URL"].split(":")[0]
    return c


def buy(c, slugs="ab"):
    for s in slugs:
        c.post(f"/cart/add/{s}")
    return c.post("/checkout", data={"email": "Me@Example.com"})


def row(app):
    conn = sqlite3.connect(app.path)
    conn.row_factory = sqlite3.Row
    return conn.execute("SELECT * FROM orders").fetchone()


def hook(app, kind, resource, signed=True):
    headers = {h: "x" for h in payments.SIGNATURE_HEADERS.values()} if signed else {}
    return app.test_client().post("/webhooks/paypal", headers=headers, json={
        "event_type": "PAYMENT.CAPTURE." + kind, "resource": resource}).status_code


def test_test_mode_purchase(tmp_path):
    c = visitor(build(tmp_path))
    pay = buy(c, "a").location  # a single $2 game is enough
    token = pay.rsplit("/", 1)[1]
    assert c.get(f"/library/{token}/a").status_code == 404  # unpaid
    c.post(pay)
    assert c.get("/thanks").location == f"/library/{token}"
    for _ in range(2):
        assert c.get(f"/library/{token}/a").data == b"zip-a"
    assert c.post("/webhooks/paypal", json={}).status_code == 400


def test_missing_file_not_sold(tmp_path):
    assert visitor(build(tmp_path)).post("/cart/add/c").status_code == 404


def test_purchase_then_refunds(live):
    c = visitor(live)
    assert buy(c).location == "https://paypal.example/pay"
    unit, o = live.paypal.unit, row(live)
    assert unit["amount"]["value"] == "4.00" and unit["custom_id"] == o["ref"]
    assert b"https://shop.example/paypal/return" in live.paypal.calls[1][1]
    url = f"/library/{o['token']}"
    c.get("/thanks")
    assert c.get(url + "/a").status_code == 404  # not captured yet
    for _ in range(2):
        assert c.get("/paypal/return?token=PP1").location == "/thanks"
    assert hook(live, "COMPLETED", capture(o["ref"])) == 200
    assert len(live.mail) == 1 and "https://shop.example/library/" in live.mail[0][2]
    assert c.get(url + "/a").status_code == 200
    assert c.get(url + "/c").status_code == 404  # not bought
    part = {"id": "R1", "links": [{"rel": "up", "href": "https://x/v2/payments/captures/CAP1"}],
            "amount": payments.dollars(200)}
    hook(live, "REFUNDED", part)
    assert row(live)["status"] == "paid"
    hook(live, "REFUNDED", {**part, "seller_payable_breakdown": {"total_refunded_amount": payments.dollars(400)}})
    assert c.get(url + "/a").status_code == 404
    hook(live, "COMPLETED", capture(o["ref"]))
    assert row(live)["status"] == "revoked"


def test_webhook_finishes_order_and_chargeback_closes_it(live):
    buy(visitor(live))
    ref = row(live)["ref"]
    hook(live, "COMPLETED", capture(ref))
    assert row(live)["status"] == "paid"
    hook(live, "REVERSED", {"id": "X", "custom_id": ref})
    assert row(live)["status"] == "revoked"


@pytest.mark.parametrize("bad", [dict(value="2.00"), dict(currency="JPY"), dict(value="NaN"), dict(status="PENDING")])
def test_wrong_payment_does_not_unlock(live, bad):
    buy(visitor(live))
    hook(live, "COMPLETED", capture(row(live)["ref"], **bad))
    assert row(live)["status"] == "pending"


def test_forged_webhooks_rejected(live):
    buy(visitor(live))
    good = capture(row(live)["ref"])
    assert hook(live, "COMPLETED", good, signed=False) == 400
    live.paypal.genuine = False
    assert hook(live, "COMPLETED", good) == 400
    live.paypal.genuine, live.paypal.fail = True, ("/token", "")
    assert hook(live, "COMPLETED", good) == 503
    assert row(live)["status"] == "pending"


@pytest.mark.parametrize("issue,goes_to,status", [
    ("INSTRUMENT_DECLINED", "/cart", "pending"), ("", "/thanks", "pending"),
    ("ORDER_ALREADY_CAPTURED", "/thanks", "paid")])
def test_capture_problems(live, issue, goes_to, status):
    c = visitor(live)
    buy(c)
    live.paypal.fail = ("/capture", issue)
    assert c.get("/paypal/return?token=PP1").location == goes_to
    assert row(live)["status"] == status


def test_paypal_down_at_checkout(live):
    live.paypal.fail = ("/token", "")
    c = visitor(live)
    assert buy(c).location == "/cart"
    assert b"been charged" in c.get("/cart").data


def test_resend_is_private_and_limited(live):
    c = visitor(live)
    buy(c)
    c.get("/paypal/return?token=PP1")
    live.mail.clear()
    for e in ("me@example.com", "me@example.com", "stranger@example.com"):
        assert c.post("/resend", data={"email": e}).location == "/resend"
    assert len(live.mail) == 1


def test_provider_must_be_chosen(tmp_path):
    with pytest.raises(RuntimeError):
        build(tmp_path, PAYMENT_PROVIDER="")
