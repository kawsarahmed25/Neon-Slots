# Security Notes

## What is already built in

- **Password safety:** passwords are hashed with bcrypt. New passwords must be
  at least 8 characters.
- **Login tokens:** signed with JWT (fixed algorithm and issuer). The account
  and admin flag are re-checked from the database on every request, so a deleted
  user or demoted admin loses access at once.
- **Rate limits:** on the general API, on login/register, on spins, and on the
  balance reset.
- **Login lockout:** after 5 wrong passwords, that username and IP pair is
  locked for 15 minutes.
- **Strict input checks:** bets must be whole positive numbers inside the game
  limits. Body size is limited to 16 KB.
- **Atomic spins:** the balance check, spin, balance update, and spin log run in
  one database transaction.
- **Safe headers:** strict Content-Security-Policy, no framing, no MIME sniffing,
  no referrer leakage, restricted browser features, and HSTS in production.
- **Error handling:** malformed JSON and unexpected errors do not leak details.
- **Secrets:** the package does not include `.env` or any database file. You
  must create your own `.env` from `.env.example`.

## What the buyer must do

1. Set a strong, random `JWT_SECRET` (32+ characters) in production.
2. Set a strong `ADMIN_PASS` and never commit `.env` to git.
3. Run the app over HTTPS behind a trusted reverse proxy.
4. Keep `slots.db` and its backups private. It holds usernames and balances.
5. Set `NODE_ENV=production` on the live server.
6. Update dependencies from time to time and re-run the checks.

## What is not included

This package does not include a WAF, DDoS protection, a managed database, or a
security audit. For a high-traffic public site, put it behind a CDN/WAF and a
trusted host, and keep regular backups.

## Reporting

Replace this line with the seller's contact for security reports before you
publish the listing.
