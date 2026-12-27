"""PayPal Orders v2 client. Uses only the standard library."""
import base64
import json
import urllib.error
import urllib.request
from decimal import Decimal, InvalidOperation

HOSTS = {"sandbox": "https://api-m.sandbox.paypal.com", "live": "https://api-m.paypal.com"}
SIGNATURE_HEADERS = {
    "auth_algo": "PAYPAL-AUTH-ALGO", "cert_url": "PAYPAL-CERT-URL",
    "transmission_id": "PAYPAL-TRANSMISSION-ID", "transmission_sig": "PAYPAL-TRANSMISSION-SIG",
    "transmission_time": "PAYPAL-TRANSMISSION-TIME",
}


class PayPalError(Exception):
    def __init__(self, message, issue=""):
        super().__init__(message)
        self.issue = issue


def dollars(cents):
    return {"currency_code": "USD", "value": f"{cents // 100}.{cents % 100:02d}"}


def to_cents(money):
    """Cents for a USD PayPal amount; None for anything else."""
    try:
        if money["currency_code"] != "USD":
            return None
        return int(Decimal(money["value"]) * 100)
    except (KeyError, TypeError, ValueError, InvalidOperation, OverflowError):
        return None


class PayPal:
    def __init__(self, env, client_id, secret, webhook_id):
        self.host, self.client_id, self.secret = HOSTS[env], client_id, secret
        self.webhook_id = webhook_id

    def _send(self, method, path, body, headers):
        req = urllib.request.Request(self.host + path, data=body, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                return json.loads(resp.read())
        except urllib.error.HTTPError as err:
            try:
                issue = json.loads(err.read())["details"][0]["issue"]
            except (ValueError, KeyError, IndexError, TypeError):
                issue = ""
            raise PayPalError(f"PayPal {path}: HTTP {err.code} {issue}", issue) from err
        except (OSError, ValueError) as err:
            raise PayPalError(f"PayPal {path}: {err}") from err

    def _api(self, method, path, body=None, request_id=None):
        login = base64.b64encode(f"{self.client_id}:{self.secret}".encode()).decode()
        token = self._send("POST", "/v1/oauth2/token", b"grant_type=client_credentials", {
            "Authorization": "Basic " + login,
            "Content-Type": "application/x-www-form-urlencoded"})["access_token"]
        headers = {"Authorization": "Bearer " + token, "Content-Type": "application/json",
                   "Prefer": "return=representation"}
        if request_id:
            headers["PayPal-Request-Id"] = request_id  # makes retries safe
        return self._send(method, path, body, headers)

    def create_order(self, ref, games, total_cents, store_name, return_url, cancel_url):
        """Returns (PayPal order id, URL to send the buyer to)."""
        order = self._api("POST", "/v2/checkout/orders", json.dumps({
            "intent": "CAPTURE",
            "purchase_units": [{
                "custom_id": ref,
                "amount": {**dollars(total_cents), "breakdown": {"item_total": dollars(total_cents)}},
                "items": [{"name": x["title"][:127], "quantity": "1", "category": "DIGITAL_GOODS",
                           "unit_amount": dollars(x["price_cents"])} for x in games],
            }],
            "payment_source": {"paypal": {"experience_context": {
                "brand_name": store_name[:127], "shipping_preference": "NO_SHIPPING",
                "user_action": "PAY_NOW", "payment_method_preference": "IMMEDIATE_PAYMENT_REQUIRED",
                "return_url": return_url, "cancel_url": cancel_url}}},
        }).encode(), "create-" + ref)
        for link in order.get("links", []):
            if link.get("rel") in ("payer-action", "approve"):
                return order["id"], link["href"]
        raise PayPalError("PayPal order has no approval link")

    def capture(self, paypal_id, ref):
        """Take the approved payment. Returns PayPal's capture record, or None."""
        path = f"/v2/checkout/orders/{paypal_id}"
        try:
            order = self._api("POST", path + "/capture", b"{}", "capture-" + ref)
        except PayPalError as err:
            if err.issue != "ORDER_ALREADY_CAPTURED":
                raise
            order = self._api("GET", path)
        try:
            return order["purchase_units"][0]["payments"]["captures"][0]
        except (KeyError, IndexError):
            return None

    def webhook_is_genuine(self, headers, raw_body):
        fields = {k: headers.get(h, "") for k, h in SIGNATURE_HEADERS.items()}
        if not self.webhook_id or not all(fields.values()):
            return False
        fields["webhook_id"] = self.webhook_id
        # PayPal needs the event exactly as sent, so splice in the raw bytes.
        body = json.dumps(fields)[:-1].encode() + b', "webhook_event": ' + raw_body + b"}"
        reply = self._api("POST", "/v1/notifications/verify-webhook-signature", body)
        return reply.get("verification_status") == "SUCCESS"
