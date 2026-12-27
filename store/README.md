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
3. Add an entry to `games.json`. `cover` is an optional image path inside `static/`.

A game without its zip shows "Coming soon". To stop selling a game, set `"listed": false`;
don't delete the entry or zip, or past buyers lose their download.

## Take real payments (CCBill)

1. Get approved, and get written confirmation of the fees and minimum charge. Set `MIN_ORDER_CENTS` to match.
2. Have CCBill enable dynamic pricing on the subaccount and form. Copy the Flex ID and salt to `.env`.
3. Webhook URL: `https://YOUR-DOMAIN/webhooks/ccbill/YOUR_CCBILL_WEBHOOK_KEY`, JSON format, events
   NewSaleSuccess, Refund, Chargeback, Void.
4. Approval redirect URL: `https://YOUR-DOMAIN/thanks`.
5. Set `PAYMENT_PROVIDER=ccbill`, the SMTP settings, and an https `BASE_URL`.
6. Before launch, make a CCBill test purchase, then refund it. Confirm that:
   - `X-order` comes back in the webhook (their docs don't show it for FlexForms links);
   - the digest check passes (their docs don't give a worked example);
   - the refund webhook carries the original sale's `transactionId`.

   If any differ, the store logs an error and does not unlock (or lock) the order.

## Hosting

Use a host whose terms allow adult content. Keep `DATABASE` and `GAMES_DIR` on a persistent disk and back them up:
the database is the only record of who bought what.
