# Security Notes

This game already has security built into the code. This page explains what is
included and what the buyer must do on their server.

## Built into the code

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

## About WAF, DDoS protection, managed database and audits

These are not code features, so no code package can include them. Here is how
they are handled:

- **WAF and DDoS protection:** these are hosting services. The free Cloudflare
  plan gives both. `DEPLOYMENT.md` has the steps.
- **Managed database:** not needed. The app uses SQLite in one file and works
  well for a small to medium site. A backup script is included in `deploy/`.
- **Security audit:** an independent audit is a paid service. It is optional.
  The code has the protections listed above and the test scripts to check it.

## What the buyer must do

1. Set a strong, random `JWT_SECRET` (32+ characters) in production.
2. Set a strong `ADMIN_PASS` and never commit `.env` to git.
3. Run the app over HTTPS behind a trusted reverse proxy.
4. Keep `slots.db` and its backups private. It holds usernames and balances.
5. Set `NODE_ENV=production` on the live server.
6. Update dependencies from time to time and re-run the checks.

## Contact

Security reports: Ahmed Tech Zone - ahmedtechzone1@gmail.com
(WhatsApp: +880 1730-633255).
