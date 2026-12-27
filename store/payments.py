"""Payment providers. To add one, build its checkout URL here and add a webhook in app.py."""
import hashlib
import hmac
from decimal import Decimal, InvalidOperation
from urllib.parse import urlencode

USD = "840"
PERIOD_DAYS = "30"  # CCBill requires a period even for one-time charges; it never rebills.


def _md5(text):
    # MD5 is what CCBill's API specifies, not a choice made here.
    return hashlib.md5(text.encode()).hexdigest()


def ccbill_checkout_url(cfg, order_ref, total_cents):
    price = f"{total_cents // 100}.{total_cents % 100:02d}"
    query = urlencode({
        "clientSubacc": cfg["CCBILL_SUBACC"],
        "initialPrice": price,
        "initialPeriod": PERIOD_DAYS,
        "currencyCode": USD,
        "formDigest": _md5(price + PERIOD_DAYS + USD + cfg["CCBILL_SALT"]),
        "X-order": order_ref,
    })
    return f"https://api.ccbill.com/wap-frontflex/flexforms/{cfg['CCBILL_FLEX_ID']}?{query}"


def ccbill_sale_is_genuine(data, salt):
    """Check the digest CCBill sends for an approved dynamic-price sale."""
    subscription = str(data.get("subscriptionId", ""))
    sent = str(data.get("dynamicPricingValidationDigest", "")).lower()
    expected = _md5(subscription + "1" + salt)
    return bool(subscription) and hmac.compare_digest(sent.encode(), expected.encode())


def to_cents(value):
    try:
        return int((Decimal(str(value)) * 100).to_integral_value())
    except (InvalidOperation, ValueError, OverflowError):
        return None
