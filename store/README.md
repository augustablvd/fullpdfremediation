# Game store

Sells downloadable browser games: cart, one-time payment, permanent downloads. No customer accounts;
each order gets a private link, and buyers can have it emailed again.

## Run it

```sh
cp .env.example .env          # then fill in SECRET_KEY
pip install -r requirements.txt
set -a; . ./.env; set +a
gunicorn 'app:create_app()' -b 0.0.0.0:5000
```

Tests: `pip install pytest && python -m pytest`

## Add a game

1. Zip the game with `index.html` at the top level. It must work when opened from disk
   (no CDN links or `fetch()` of local files).
2. Put the zip in `private_games/`. It is never served publicly and is ignored by git.
3. Add an entry to `games.json`. `cover` is an optional image path inside `static/`;
   `content_note` is optional too.

A game without its zip shows "Coming soon". To stop selling a game, set `"listed": false`;
don't delete the entry or zip, or past buyers lose their download.

## Take payments (PayPal)

Needs a PayPal Business account. Do sandbox first, then repeat with live credentials.

1. At developer.paypal.com, create an app. Copy its client ID and secret to `.env`.
2. Add a webhook to the app: `https://YOUR-DOMAIN/webhooks/paypal`, with events
   `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.REFUNDED` and `PAYMENT.CAPTURE.REVERSED`.
   Copy the webhook ID to `.env`. Without a public address, sandbox purchases still work but refunds won't sync.
3. Set `PAYMENT_PROVIDER=sandbox`. Buy a game with a sandbox buyer account, then refund it in full and
   check that the download closes.
4. For real sales set `PAYMENT_PROVIDER=live`, live credentials, SMTP settings and an https `BASE_URL`.

A full refund or chargeback closes an order's downloads; a partial refund doesn't.
Keep game descriptions accurate: PayPal doesn't allow sexually explicit digital goods, text included.

## Hosting

Keep `DATABASE` and `GAMES_DIR` on a persistent disk and back them up:
the database is the only record of who bought what.
