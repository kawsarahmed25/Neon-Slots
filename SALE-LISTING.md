# Sale Listing (copy and paste)

## Title

Neon Slots - Play-Money Slot Game Website (Node.js + Express + SQLite), Full Source Code

## Short description (marketplace card)

Complete source code for a browser slot game arcade with 6 games, player
accounts, an admin panel, and built-in security. Uses virtual play-money credits
only. No real money, no payment system, no third-party game content. Ready to
run with Node.js. Live demo available.

## Full description

Neon Slots is a finished, self-contained slot game website written in Node.js
and Express. It is a play-money arcade: players get virtual credits, spin the
reels, and reset their balance. There are no deposits, withdrawals, or real
money.

**Live demo:** https://neon-slots-demo.onrender.com

The demo runs on free hosting. Play-money credits only. The demo data resets
from time to time, and the first load can take up to 1 minute.

**What you get**

- Full source code, ready to run with `npm ci` and `npm start`.
- 5-reel, 3-row spin engine with 20 paylines, wild and scatter symbols.
- 6 games with editable RTP and bet limits.
- Player accounts: register, login, 18+ confirmation, bcrypt password hashing,
  signed login tokens.
- Admin panel: dashboard stats, players (credit/ban/delete), games (add/edit/delete), providers/engines (add external game providers), spins, and audit log.
- Multi-provider game framework: register local or external game engines (Jili, PG Soft, etc.) with your own license/agreement. Play-money only.
- Progressive Web App: installable on Android and iOS, offline shell, app-like feel.
- SEO ready: meta tags, Open Graph, sitemap, robots.txt, structured data.
- Optional admin 2FA (TOTP) via environment variable.
- Mobile responsive layout.
- Security: rate limits, login lockout, strict input checks, atomic spins, safe
  response headers.
- RTP simulation test script.
- Setup, deployment, and security documentation.
- Deployment helpers: Nginx config, systemd service, daily backup script, and a
  step-by-step server guide with free Cloudflare WAF/DDoS setup.

**Tech**

Node.js 18+, Express 4, SQLite (better-sqlite3), bcryptjs, jsonwebtoken.
Frontend is plain HTML, CSS, and JavaScript. Small footprint and easy to host.

**Not included (please note)**

- No real-money payments, wallet, or cash-out.
- No third-party provider games are bundled. The code includes a framework to add them with your own license/agreement.
- No custom domain or hosting plan. The buyer hosts the app on their own
  server. The demo link is for review only and can be taken down at any time.
  WAF and DDoS protection are set up at the host (the guide shows the free
  Cloudflare plan).
- No security audit is included. That is an optional paid service.
- No gambling license or regulatory approval. The buyer must follow local law.

**Seller checklist before you list**

- `LICENSE.md` and `SECURITY.md` already have the seller name and contact
  (Ahmed Tech Zone).
- Replace `[DEMO LINK]` with your live demo URL, for example
  `https://neon-slots-demo.onrender.com` (see `DEPLOYMENT.md` section 10).
- Set your price and sale terms.
- Do not include your `.env` file, your own `slots.db`, the demo database, or
  the `.git` folder when you hand over files.
- Do not put the demo `ADMIN_PASS` in the public listing. Share it only with
  serious buyers.

## Tags

nodejs, express, sqlite, slot game, arcade game, html5 game, web app,
source code, javascript, play money, game website, full stack
