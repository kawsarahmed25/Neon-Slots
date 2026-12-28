# Neon Slots

A browser-based slot game arcade built with Node.js and Express.

> **Important: this is a play-money game only.**
> Players use virtual credits. There are no deposits, no withdrawals, no real
> money, and no payment system. It does not include third-party provider games
> (such as Jili or PG Soft). It is not a licensed gambling product. The buyer is
> responsible for following the laws of any country where it is used.

## Features

- Six playable slot games, each with its own RTP setting and bet range.
- Account system with 18+ age confirmation, password hashing (bcrypt), and JWT login.
- Server-side spin engine on 5 reels x 3 rows with 20 paylines, wild and scatter symbols.
- Starting balance of 10,000 virtual credits and a reset button.
- Admin panel: view players, view recent spins, and change RTP and bet limits.
- Spin history endpoint.
- Security: rate limits, login lockout, strict input checks, atomic spin
  transaction, safe response headers, and admin rights checked from the database.
- RTP simulation test (`npm run test:rtp`).

## Tech stack

- Node.js 18 or newer
- Express 4
- better-sqlite3 (SQLite database, created automatically on first run)
- bcryptjs and jsonwebtoken

## Setup

1. Install Node.js 18 or newer.
2. Open a terminal in this folder.
3. Install packages:

   ```bash
   npm ci
   ```

4. Copy the environment example file and set your own values:

   ```bash
   cp .env.example .env
   ```

5. Start the server:

   ```bash
   npm start
   ```

6. Open `http://localhost:3000`.

The database file `slots.db` is created and filled with the game list on the
first start. It is not included in the package, so the buyer starts clean.
For a live server, follow `DEPLOYMENT.md`.

## Environment variables

| Name | Required | What it does |
| --- | --- | --- |
| `PORT` | No | Server port. Default is `3000`. |
| `JWT_SECRET` | Yes in production | Secret used to sign login tokens. Use a random value of 32+ characters. |
| `ADMIN_USER` | Yes in production | Username of the first admin account. |
| `ADMIN_PASS` | Yes in production | Password of the first admin account. |
| `NODE_ENV` | No | Set to `production` on a live server. Turns on stricter startup checks. |
| `TRUST_PROXY` | No | Set to `1` only when the app runs behind a trusted reverse proxy. |

Example for a live server:

```
NODE_ENV=production
PORT=3000
JWT_SECRET=<long random string>
ADMIN_USER=admin
ADMIN_PASS=<strong password>
TRUST_PROXY=1
```

## Scripts

- `npm start` - start the server.
- `npm run test:rtp` - simulate spins and check that the average return is near
  the target RTP. Set `RTP_SPINS` to change the number of spins (1,000 to 1,000,000):

  ```bash
  RTP_SPINS=200000 npm run test:rtp
  ```

## Project structure

```
server.js        Express server, routes, security middleware
slotEngine.js    Spin logic: reels, paylines, wins, RTP scaling
gameConfig.js    Game list, paylines, reel strips, paytable, constants
db.js            SQLite setup, tables, game seeding, admin bootstrap
test-rtp.js      RTP simulation test
render.yaml      Render Blueprint for a free demo link
.node-version    Node.js version used by free hosts
deploy/          Nginx config, systemd service, backup scripts
DEPLOYMENT.md    Live server and free demo guide (Nginx, HTTPS, Cloudflare, backups)
public/          Frontend pages, CSS and JavaScript
  index.html     Lobby with age gate
  login.html     Login and register page
  slot.html      Game screen
  admin.html     Admin panel
  css/           Styles
  js/            Frontend logic (auth, lobby, slot, admin)
```

## Routes

Pages: `/`, `/login`, `/play`, `/admin`, `/health`

API:

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/api/register` | No | Create account |
| POST | `/api/login` | No | Log in |
| GET | `/api/me` | User | Current user and balance |
| POST | `/api/reset-balance` | User | Reset balance to 10,000 |
| GET | `/api/games` | No | List games |
| POST | `/api/spin` | User | Play one spin |
| GET | `/api/history` | User | Last 50 spins |
| GET | `/api/admin/players` | Admin | List players |
| GET | `/api/admin/spins` | Admin | List recent spins |
| GET | `/api/admin/configs` | Admin | List game settings |
| POST | `/api/admin/configs` | Admin | Update RTP and bet limits |

## Admin panel

Log in with the `ADMIN_USER` account, then open `/admin`. You can change each
game's RTP (allowed range 50 to 99), minimum bet, and maximum bet.

## Deploying on a live server

See `DEPLOYMENT.md`. It has ready files in `deploy/` for Nginx, a systemd
service, and daily backups. It also shows how to add free WAF and DDoS
protection with the Cloudflare free plan, and how to get a free demo link on
Render or Railway (`render.yaml` is included).

## Known limits (please read before listing for sale)

- **Play money only.** No real-money payments, no wallet, no cash-out, no KYC.
- **No third-party provider games.** Game names and symbols are original.
- **Free spins:** the engine returns a free-spin award and scatter payout, but
  the bonus round is not played out in the current game screen.
- **Rate limits and login lockout** are stored in memory, so they reset when the
  server restarts. For very large traffic, move them to a shared store.
- **No domain or hosting** is included. The buyer must host the app. A free
demo link can be made on Render or Railway (see `DEPLOYMENT.md`).
- **WAF, DDoS protection and audits** are not code. WAF/DDoS come from the host
  (the guide shows the free Cloudflare setup). An audit is a paid service.

## License

See `LICENSE.md`.
