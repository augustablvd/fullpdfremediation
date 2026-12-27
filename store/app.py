"""A small store for downloadable games: cart, one-time payment, permanent downloads."""
import json
import os
import re
import secrets
import smtplib
import sqlite3
import threading
import time
from email.message import EmailMessage
from pathlib import Path

from flask import (Flask, abort, current_app, flash, g, redirect, render_template,
                   request, send_file, session, url_for)

import payments

HERE = Path(__file__).parent
SCHEMA = """
CREATE TABLE IF NOT EXISTS orders (
    ref TEXT PRIMARY KEY,              -- shared with PayPal as custom_id
    token TEXT UNIQUE NOT NULL,        -- secret: whoever has it can download
    email TEXT NOT NULL,
    total_cents INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',  -- pending, paid, revoked
    paypal_id TEXT UNIQUE,             -- PayPal's order id
    transaction_id TEXT UNIQUE,        -- PayPal's capture id
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS orders_email ON orders(email);
CREATE TABLE IF NOT EXISTS order_items (
    order_ref TEXT NOT NULL REFERENCES orders(ref),
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    price_cents INTEGER NOT NULL,
    PRIMARY KEY (order_ref, slug)
);
CREATE TABLE IF NOT EXISTS resend_log (email TEXT PRIMARY KEY, sent_at INTEGER NOT NULL);
"""
DEFAULTS = {
    "SECRET_KEY": "", "BASE_URL": "http://localhost:5000", "PAYMENT_PROVIDER": "",
    "STORE_NAME": "My Game Store", "SUPPORT_EMAIL": "",
    "DATABASE": str(HERE / "store.db"), "GAMES_DIR": str(HERE / "private_games"),
    "CATALOG": str(HERE / "games.json"),
    "PAYPAL_CLIENT_ID": "", "PAYPAL_SECRET": "", "PAYPAL_WEBHOOK_ID": "",
    "SMTP_HOST": "", "SMTP_PORT": "587", "SMTP_USER": "", "SMTP_PASSWORD": "", "MAIL_FROM": "",
}


def load_catalog(cfg):
    games = {}
    for game in json.loads(Path(cfg["CATALOG"]).read_text()):
        if Path(game["file"]).name != game["file"]:
            raise RuntimeError(f"{game['slug']}: 'file' must be a plain filename")
        if game["slug"] in games:
            raise RuntimeError(f"Duplicate slug: {game['slug']}")
        path = Path(cfg["GAMES_DIR"]).resolve() / game["file"]
        games[game["slug"]] = {**game, "path": path, "ready": path.is_file()}
    return games


def check_config(cfg):
    provider = cfg["PAYMENT_PROVIDER"]
    if provider not in ("test", "sandbox", "live"):
        raise RuntimeError("Set PAYMENT_PROVIDER to 'test', 'sandbox' or 'live'")
    needed = ["SECRET_KEY"]
    if provider != "test":
        needed += ["PAYPAL_CLIENT_ID", "PAYPAL_SECRET"]
    if provider == "live":
        needed += ["PAYPAL_WEBHOOK_ID", "SMTP_HOST", "MAIL_FROM", "SUPPORT_EMAIL"]
        if not cfg["BASE_URL"].startswith("https://"):
            raise RuntimeError("BASE_URL must be https:// for live sales")
    missing = [k for k in needed if not cfg[k]]
    if missing:
        raise RuntimeError("Missing settings: " + ", ".join(missing))


def db():
    if "db" not in g:
        g.db = sqlite3.connect(current_app.config["DATABASE"], timeout=10)
        g.db.row_factory = sqlite3.Row
    return g.db


def send_mail(to, subject, body):
    """Send in the background so a slow mail server can't stall a page or webhook."""
    app = current_app._get_current_object()
    cfg = app.config
    if not cfg["SMTP_HOST"]:
        app.logger.warning("SMTP not configured; email not sent")
        return
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = cfg["MAIL_FROM"], to, subject
    msg.set_content(body)

    def deliver():
        try:
            with smtplib.SMTP(cfg["SMTP_HOST"], int(cfg["SMTP_PORT"]), timeout=20) as smtp:
                smtp.starttls()
                if cfg["SMTP_USER"]:
                    smtp.login(cfg["SMTP_USER"], cfg["SMTP_PASSWORD"])
                smtp.send_message(msg)
        except Exception:
            app.logger.exception("Email delivery failed")

    threading.Thread(target=deliver).start()


def full_url(endpoint, **values):
    return current_app.config["BASE_URL"].rstrip("/") + url_for(endpoint, **values)


def library_link(token):
    return full_url("library", token=token)


def mark_paid(order, transaction_id):
    """Safe to call twice: only the first call changes anything or sends the receipt."""
    with db() as conn:
        changed = conn.execute(
            "UPDATE orders SET status='paid', transaction_id=? WHERE ref=? AND status='pending'",
            (transaction_id, order["ref"])).rowcount
    if changed:
        send_mail(order["email"], "Your order is ready",
                  "Thanks for your order. Your downloads are here:\n\n"
                  f"{library_link(order['token'])}\n\n"
                  "Keep this private link: you can download again whenever you like.\n")


def record_capture(order, capture):
    """Unlock an order if PayPal's record shows it was paid in full."""
    if not capture or capture.get("status") != "COMPLETED":
        return False
    if (capture.get("custom_id", order["ref"]) != order["ref"]
            or payments.to_cents(capture.get("amount")) != order["total_cents"]):
        current_app.logger.error("Payment %s does not match order %s", capture.get("id"), order["ref"])
        return False
    mark_paid(order, capture["id"])
    return True


def create_app(overrides=None):
    app = Flask(__name__)
    for key, default in DEFAULTS.items():
        app.config[key] = os.environ.get(key) or default
    app.config.update(overrides or {})
    check_config(app.config)
    app.config.update(
        SESSION_COOKIE_SAMESITE="Lax", SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SECURE=app.config["BASE_URL"].startswith("https://"),
        MAX_CONTENT_LENGTH=256 * 1024)
    provider = app.config["PAYMENT_PROVIDER"]
    testing_payments = provider == "test"
    paypal = None if testing_payments else payments.PayPal(
        provider, app.config["PAYPAL_CLIENT_ID"], app.config["PAYPAL_SECRET"],
        app.config["PAYPAL_WEBHOOK_ID"])

    conn = sqlite3.connect(app.config["DATABASE"])
    conn.execute("PRAGMA journal_mode=WAL")
    conn.executescript(SCHEMA)
    conn.close()
    load_catalog(app.config)  # fail at startup, not on the first visit

    app.jinja_env.filters["money"] = lambda c: f"${c // 100}.{c % 100:02d}"

    @app.teardown_appcontext
    def close_db(_):
        if "db" in g:
            g.pop("db").close()

    @app.context_processor
    def shared():
        return {"store_name": app.config["STORE_NAME"], "support": app.config["SUPPORT_EMAIL"],
                "test_mode": provider != "live", "cart_count": len(session.get("cart", []))}

    @app.after_request
    def headers(resp):
        resp.headers["Referrer-Policy"] = "no-referrer"  # library links are secrets
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["X-Frame-Options"] = "DENY"
        if request.endpoint != "static":
            resp.headers["Cache-Control"] = "no-store"
        return resp

    @app.get("/")
    def home():
        games = [x for x in load_catalog(app.config).values() if x.get("listed", True)]
        return render_template("home.html", games=games, cart=session.get("cart", []))

    def cart_games():
        catalog = load_catalog(app.config)
        return [catalog[s] for s in session.get("cart", [])
                if s in catalog and catalog[s]["ready"] and catalog[s].get("listed", True)]

    @app.post("/cart/add/<slug>")
    def cart_add(slug):
        game = load_catalog(app.config).get(slug)
        if not game or not game["ready"] or not game.get("listed", True):
            abort(404)
        cart = session.get("cart", [])
        if slug not in cart:
            session["cart"] = cart + [slug]
        return redirect(url_for("cart"))

    @app.post("/cart/remove/<slug>")
    def cart_remove(slug):
        session["cart"] = [s for s in session.get("cart", []) if s != slug]
        return redirect(url_for("cart"))

    @app.get("/cart")
    def cart():
        games = cart_games()
        total = sum(x["price_cents"] for x in games)
        return render_template("cart.html", games=games, total=total)

    @app.post("/checkout")
    def checkout():
        games = cart_games()
        total = sum(x["price_cents"] for x in games)
        email = request.form.get("email", "").strip().lower()
        if not games:
            return redirect(url_for("cart"))
        if len(email) > 254 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
            flash("Please enter a valid email address.")
            return redirect(url_for("cart"))
        ref, token = secrets.token_hex(8), secrets.token_urlsafe(32)
        with db() as conn:
            conn.execute("INSERT INTO orders (ref, token, email, total_cents, created_at) "
                         "VALUES (?,?,?,?,?)", (ref, token, email, total, int(time.time())))
            conn.executemany("INSERT INTO order_items VALUES (?,?,?,?)",
                             [(ref, x["slug"], x["title"], x["price_cents"]) for x in games])
        session["last_order"] = token
        if testing_payments:
            return redirect(url_for("test_pay", token=token))
        try:
            paypal_id, approve_url = paypal.create_order(
                ref, games, total, app.config["STORE_NAME"],
                full_url("paypal_return"), full_url("cart"))
        except payments.PayPalError:
            app.logger.exception("Could not start PayPal checkout")
            flash("We couldn't reach PayPal. You haven't been charged; please try again.")
            return redirect(url_for("cart"))
        with db() as conn:
            conn.execute("UPDATE orders SET paypal_id=? WHERE ref=?", (paypal_id, ref))
        return redirect(approve_url)

    def find_order(token):
        return db().execute("SELECT * FROM orders WHERE token=?", (token,)).fetchone() or abort(404)

    if testing_payments:
        @app.route("/test-pay/<token>", methods=["GET", "POST"])
        def test_pay(token):
            order = find_order(token)
            if request.method == "POST":
                mark_paid(order, "test-" + order["ref"])
                return redirect(url_for("thanks"))
            return render_template("test_pay.html", order=order)

    @app.get("/paypal/return")
    def paypal_return():
        """The buyer approved the payment; this is where it is actually taken."""
        order = db().execute("SELECT * FROM orders WHERE paypal_id=?",
                             (request.args.get("token", ""),)).fetchone()
        if not order or testing_payments:
            abort(404)
        if order["status"] == "pending":
            try:
                capture = paypal.capture(order["paypal_id"], order["ref"])
            except payments.PayPalError as err:
                app.logger.exception("Capture failed for order %s", order["ref"])
                if err.issue in ("INSTRUMENT_DECLINED", "ORDER_NOT_APPROVED"):
                    flash("PayPal didn't complete that payment. Please try again or use another card.")
                    return redirect(url_for("cart"))
                # Outcome unknown (e.g. timeout): show the waiting page and let the webhook settle it.
            else:
                if capture and capture.get("status") in ("DECLINED", "FAILED"):
                    flash("PayPal declined that payment. Please try again or use another card.")
                    return redirect(url_for("cart"))
                record_capture(order, capture)
        return redirect(url_for("thanks"))

    @app.get("/thanks")
    def thanks():
        """Shows the order this browser placed. Proves nothing about payment by itself."""
        token = session.get("last_order")
        if not token:  # e.g. PayPal reopened the store in a different browser
            flash("Your download link is on its way by email.")
            return redirect(url_for("resend"))
        session["cart"] = []
        return redirect(url_for("library", token=token))

    @app.get("/library/<token>")
    def library(token):
        order = find_order(token)
        items = db().execute("SELECT * FROM order_items WHERE order_ref=?", (order["ref"],)).fetchall()
        return render_template("library.html", order=order, items=items)

    @app.get("/library/<token>/<slug>")
    def download(token, slug):
        order = find_order(token)
        owned = db().execute("SELECT 1 FROM order_items WHERE order_ref=? AND slug=?",
                             (order["ref"], slug)).fetchone()
        game = load_catalog(app.config).get(slug)
        if order["status"] != "paid" or not owned or not game or not game["ready"]:
            abort(404)
        return send_file(game["path"], as_attachment=True, download_name=game["file"])

    @app.route("/resend", methods=["GET", "POST"])
    def resend():
        if request.method == "POST":
            email = request.form.get("email", "").strip().lower()
            orders = db().execute("SELECT token FROM orders WHERE email=? AND status='paid' "
                                  "ORDER BY created_at", (email,)).fetchall()
            now = int(time.time())
            if orders:
                with db() as conn:  # at most one email per address every 5 minutes
                    allowed = conn.execute(
                        "INSERT INTO resend_log VALUES (?,?) ON CONFLICT(email) DO UPDATE "
                        "SET sent_at=excluded.sent_at WHERE resend_log.sent_at < ?",
                        (email, now, now - 300)).rowcount
                if allowed:
                    send_mail(email, "Your download links", "Your orders:\n\n" +
                              "\n".join(library_link(o["token"]) for o in orders) + "\n")
            # Same answer either way, so this page can't reveal who is a customer.
            flash("If that address has any orders, the links are on their way.")
            return redirect(url_for("resend"))
        return render_template("resend.html")

    @app.post("/webhooks/paypal")
    def paypal_webhook():
        """Catches payments whose buyer never made it back, plus refunds and chargebacks."""
        event = request.get_json(silent=True)
        if testing_payments or not isinstance(event, dict):
            abort(400)
        kind, resource = event.get("event_type"), event.get("resource") or {}
        if kind not in ("PAYMENT.CAPTURE.COMPLETED", "PAYMENT.CAPTURE.REFUNDED",
                        "PAYMENT.CAPTURE.REVERSED"):
            return "Ignored"
        try:
            genuine = paypal.webhook_is_genuine(request.headers, request.get_data())
        except payments.PayPalError:
            app.logger.exception("Could not verify webhook")
            abort(503)  # PayPal retries for up to three days
        if not genuine:
            app.logger.error("Rejected a webhook with a bad signature")
            abort(400)
        # Refunds link "up" to the capture they came from.
        ids = [resource.get("id", "")] + [
            x.get("href", "").rsplit("/", 1)[-1] for x in resource.get("links", []) if x.get("rel") == "up"]
        order = db().execute(
            f"SELECT * FROM orders WHERE ref=? OR transaction_id IN ({','.join('?' * len(ids))})",
            (resource.get("custom_id", ""), *ids)).fetchone()
        if not order:
            app.logger.error("PayPal %s matches no order: %s", kind, resource.get("id"))
            return "Unknown order"  # retrying would not help
        if kind == "PAYMENT.CAPTURE.COMPLETED":
            record_capture(order, resource)
            return "OK"
        if kind == "PAYMENT.CAPTURE.REFUNDED":
            refunded = payments.to_cents(
                (resource.get("seller_payable_breakdown") or {}).get("total_refunded_amount")
                or resource.get("amount"))
            if refunded is None or refunded < order["total_cents"]:
                app.logger.warning("Partial refund on %s; downloads left active", order["ref"])
                return "OK"
        with db() as conn:
            conn.execute("UPDATE orders SET status='revoked' WHERE ref=?", (order["ref"],))
        return "OK"

    return app
