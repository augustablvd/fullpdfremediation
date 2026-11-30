"""SSRF-safe fetch of a client's page so Claude can see the real DOM it is editing."""
from __future__ import annotations

import ipaddress
import re
import socket
import urllib.parse
import urllib.request

from .config import settings

MAX_BYTES = 3 * 1024 * 1024
MAX_CHARS_FOR_MODEL = 180_000  # ~45k tokens of cleaned HTML


class FetchError(Exception):
    pass


def _check_host(host: str) -> None:
    if settings.allow_private_fetch:
        return
    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror as e:
        raise FetchError(f"Cannot resolve {host}") from e
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast or ip.is_unspecified:
            raise FetchError("Refusing to fetch a private/internal address")


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


def fetch_html(url: str, max_redirects: int = 4) -> str:
    opener = urllib.request.build_opener(_NoRedirect)
    for _ in range(max_redirects + 1):
        parts = urllib.parse.urlsplit(url)
        if parts.scheme not in ("http", "https") or not parts.hostname:
            raise FetchError("Only http(s) URLs are allowed")
        _check_host(parts.hostname)
        req = urllib.request.Request(url, headers={
            "User-Agent": "Mozilla/5.0 (compatible; LiftLabSnapshot/1.0)",
            "Accept": "text/html,application/xhtml+xml"})
        try:
            resp = opener.open(req, timeout=15)
        except urllib.error.HTTPError as e:
            if e.code in (301, 302, 303, 307, 308) and e.headers.get("Location"):
                url = urllib.parse.urljoin(url, e.headers["Location"])
                continue
            raise FetchError(f"HTTP {e.code} fetching page") from e
        except Exception as e:  # network errors
            raise FetchError(f"Could not fetch page: {e}") from e
        raw = resp.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise FetchError("Page is larger than 3 MB")
        charset = resp.headers.get_content_charset() or "utf-8"
        return raw.decode(charset, errors="replace")
    raise FetchError("Too many redirects")


_STRIP_BLOCKS = re.compile(r"<(script|noscript|svg|iframe|template)\b[^>]*>.*?</\1\s*>", re.I | re.S)
_STYLE_BLOCKS = re.compile(r"<style\b[^>]*>.*?</style\s*>", re.I | re.S)
_COMMENTS = re.compile(r"<!--.*?-->", re.S)
_DATA_URIS = re.compile(r"data:[\w/+.-]+;base64,[A-Za-z0-9+/=]{100,}")
_WS = re.compile(r"\s{2,}")


def clean_html(html: str) -> tuple[str, list[str]]:
    """Remove noise the model doesn't need (scripts, inline SVG, base64 blobs).

    Returns (html, notices). If the cleaned page is still too large, it is cut
    and a notice is returned so the user knows Claude saw a partial page.
    """
    notices: list[str] = []
    out = _COMMENTS.sub("", html)
    out = _STRIP_BLOCKS.sub("", out)
    out = _STYLE_BLOCKS.sub("<style>/* removed */</style>", out)
    out = _DATA_URIS.sub("data:...", out)
    out = _WS.sub(" ", out)
    if len(out) > MAX_CHARS_FOR_MODEL:
        notices.append(
            f"The page HTML is {len(out):,} characters after cleaning; only the first "
            f"{MAX_CHARS_FOR_MODEL:,} were sent to Claude. For best results paste the HTML of the "
            "section you are changing into 'Page HTML'.")
        out = out[:MAX_CHARS_FOR_MODEL]
    return out, notices
