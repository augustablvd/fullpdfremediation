"""A small store for downloadable games: cart, one-time payment, permanent downloads."""
import hmac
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
    ref TEXT PRIMARY KEY,              -- shared with the payment processor
    token TEXT UNIQUE NOT NULL,        -- secret: whoever has it can download
    email TEXT NOT NULL,
    total_cents INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',  -- pending, paid, revoked
    transaction_id TEXT UNIQUE,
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
    "STORE_NAME": "My Game Store", "SUPPORT_EMAIL": "", "MIN_ORDER_CENTS": "295",
    "DATABASE": str(HERE / "store.db"), "GAMES_DIR": str(HERE / "private_games"),
    "CATALOG": str(HERE / "games.json"),
    "CCBILL_FLEX_ID": "", "CCBILL_SUBACC": "0000", "CCBILL_SALT": "", "CCBILL_WEBHOOK_KEY": "",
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
    if cfg["PAYMENT_PROVIDER"] not in ("test", "ccbill"):
        raise RuntimeError("Set PAYMENT_PROVIDER to 'test' or 'ccbill'")
    needed = ["SECRET_KEY"]
    if cfg["PAYMENT_PROVIDER"] == "ccbill":
        needed += ["CCBILL_FLEX_ID", "CCBILL_SALT", "CCBILL_WEBHOOK_KEY",
                   "SMTP_HOST", "MAIL_FROM", "SUPPORT_EMAIL"]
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


def library_link(token):
    return current_app.config["BASE_URL"].rstrip("/") + url_for("library", token=token)


def mark_paid(order, transaction_id):
    """Safe to call twice: only the first call changes anything or sends the receipt."""
    with db() as conn:
        changed = conn.execute(
            "UPDATE orders SET status='paid', transaction_id=? WHERE ref=? AND status='pending'",
            (transaction_id, order["ref"])).rowcount
    if changed:
        # Deliberately discreet: inbox previews show the subject and first line.
        send_mail(order["email"], "Your order is ready",
                  "Thanks for your order. Your downloads are here:\n\n"
                  f"{library_link(order['token'])}\n\n"
                  "Keep this private link: you can download again whenever you like.\n")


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
    minimum = int(app.config["MIN_ORDER_CENTS"])
    testing_payments = app.config["PAYMENT_PROVIDER"] == "test"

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
                "test_mode": testing_payments, "cart_count": len(session.get("cart", []))}

    @app.after_request
    def headers(resp):
        resp.headers["Referrer-Policy"] = "no-referrer"  # library links are secrets
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["X-Frame-Options"] = "DENY"
        resp.headers["RATING"] = "RTA-5042-1996-1400-1577-RTA"  # parental-control label
        if request.endpoint != "static":
            resp.headers["Cache-Control"] = "no-store"
        return resp

    @app.before_request
    def age_gate():
        if request.endpoint in ("enter", "static", "ccbill_webhook") or session.get("adult"):
            return None
        target = request.path if request.method == "GET" else "/"
        return render_template("gate.html", next=target)

    @app.post("/enter")
    def enter():
        session["adult"] = True
        target = request.form.get("next", "/")
        if not re.fullmatch(r"/(?![/\\])[\w\-./]*", target):
            target = "/"
        return redirect(target)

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
        return render_template("cart.html", games=games, total=total, minimum=minimum)

    @app.post("/checkout")
    def checkout():
        games = cart_games()
        total = sum(x["price_cents"] for x in games)
        email = request.form.get("email", "").strip().lower()
        if not games or total < minimum:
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
        return redirect(payments.ccbill_checkout_url(app.config, ref, total))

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

    @app.get("/thanks")
    def thanks():
        """Where the processor returns buyers. Proves nothing about payment by itself."""
        token = session.get("last_order")
        if not token:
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

    @app.post("/webhooks/ccbill/<key>")
    def ccbill_webhook(key):
        expected = app.config["CCBILL_WEBHOOK_KEY"]
        if testing_payments or not hmac.compare_digest(key.encode(), expected.encode()):
            abort(404)
        data = request.get_json(silent=True) if request.is_json else request.form.to_dict()
        if not isinstance(data, dict):
            abort(400)
        event = request.args.get("eventType", "")
        txn = str(data.get("transactionId", ""))
        if event == "NewSaleSuccess":
            order = db().execute("SELECT * FROM orders WHERE ref=?",
                                 (str(data.get("X-order", "")),)).fetchone()
            if not txn or not payments.ccbill_sale_is_genuine(data, app.config["CCBILL_SALT"]):
                app.logger.error("CCBill sale failed verification: transaction %s", txn)
                abort(400)
            if (not order
                    or payments.to_cents(data.get("subscriptionInitialPrice")) != order["total_cents"]
                    or str(data.get("subscriptionCurrencyCode")) != payments.USD):
                app.logger.error("CCBill sale matches no order: transaction %s", txn)
                abort(400)
            try:
                mark_paid(order, txn)
            except sqlite3.IntegrityError:
                app.logger.error("CCBill transaction %s was already used", txn)
                abort(400)
        elif event in ("Refund", "Chargeback", "Void"):
            order = db().execute("SELECT * FROM orders WHERE transaction_id=?", (txn,)).fetchone()
            if not order:
                app.logger.error("CCBill %s matches no order: transaction %s", event, txn)
            elif event == "Refund" and (payments.to_cents(data.get("amount")) or 0) < order["total_cents"]:
                app.logger.warning("Partial refund on %s; downloads left active", order["ref"])
            else:
                with db() as conn:
                    conn.execute("UPDATE orders SET status='revoked' WHERE ref=?", (order["ref"],))
        return "OK"

    return app
