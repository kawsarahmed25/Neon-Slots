# Deployment Guide (Live Server)

This guide puts Neon Slots on a small Linux server (Ubuntu 22.04 or newer) with
HTTPS, a firewall, free WAF/DDoS protection, and daily backups.

## 1. Local test first

```bash
npm ci
cp .env.example .env
npm start
```

Open `http://localhost:3000`. Stop the app with `Ctrl+C` when you are done.

## 2. Prepare the server

```bash
# Install Node.js 20 on Ubuntu (run as root)
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt-get install -y nodejs nginx ufw curl

# Create a user for the app
adduser --system --group --home /opt/neon-slots neonslots

# Copy the project to /opt/neon-slots, then:
cd /opt/neon-slots
npm ci --omit=dev
cp .env.example .env
nano .env
```

Set in `.env`:

```
NODE_ENV=production
PORT=3000
JWT_SECRET=<long random string, 32+ characters>
ADMIN_USER=admin
ADMIN_PASS=<strong password>
TRUST_PROXY=1
```

Make a random secret with: `openssl rand -hex 32`

Set file owners:

```bash
chown -R neonslots:neonslots /opt/neon-slots
chmod 600 /opt/neon-slots/.env
```

## 3. Run the app as a service

```bash
cp deploy/neon-slots.service /etc/systemd/system/neon-slots.service
systemctl daemon-reload
systemctl enable --now neon-slots
systemctl status neon-slots
```

The app now starts on boot and restarts if it stops.

## 4. Add Nginx and HTTPS

```bash
cp deploy/nginx-neon-slots.conf /etc/nginx/sites-available/neon-slots
# Edit the file and set your domain in place of example.com
ln -s /etc/nginx/sites-available/neon-slots /etc/nginx/sites-enabled/neon-slots
nginx -t && systemctl reload nginx

# Free HTTPS certificate (replace example.com with your domain)
apt-get install -y certbot python3-certbot-nginx
certbot --nginx -d example.com -d www.example.com
```

## 5. Firewall

```bash
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw enable
```

Only ports 22, 80, and 443 are open. The app port 3000 is not public.

## 6. Free WAF and DDoS protection (Cloudflare)

1. Make a free account at `cloudflare.com` and add your domain.
2. Copy the two nameserver names Cloudflare gives you into your domain
   registrar settings.
3. Wait until Cloudflare says the domain is active.
4. In DNS, add an `A` record for your server IP. Keep the orange cloud (proxy)
   ON. This routes traffic through Cloudflare.
5. In SSL/TLS, choose Full (strict).
6. In Security, turn on Bot Fight Mode. Basic WAF rules are on by default.
7. In Speed, turn on Auto Minify if you like.

This adds Cloudflare's firewall and DDoS protection in front of the site for
free. Keep `TRUST_PROXY=1` in `.env` so the app reads the real visitor IP.

## 7. Daily backups

The backup script copies `slots.db` safely while the app runs and keeps the
last 14 files.

```bash
chmod +x /opt/neon-slots/deploy/backup.sh
mkdir -p /opt/neon-slots/backups
chown neonslots:neonslots /opt/neon-slots/backups
crontab -u neonslots -e
```

Add one line:

```
30 3 * * * /opt/neon-slots/deploy/backup.sh >> /opt/neon-slots/backups/backup.log 2>&1
```

Copy the `backups/` folder to another place from time to time (for example a
free object storage bucket or your own computer).

Do not copy `slots.db` by hand while the app runs. The latest data can be in
the `-wal` file next to it. Always use the backup script, which uses SQLite's
safe online backup.

## 8. Check it works

```bash
curl https://example.com/health
# should print: {"ok":true,"status":"running"}
```

Open `https://example.com` in a browser, register, play one spin, and open the
admin panel.

## 9. Updates

```bash
cd /opt/neon-slots
git pull               # or copy the new files
npm ci --omit=dev
systemctl restart neon-slots
```

## 10. Free demo link (Render or Railway)

Use this when you want a public link to show buyers. The demo runs the same
code. On a free host the database is temporary: players and spins reset when
the app restarts or sleeps. That is fine for a demo.

### Render (free plan, no credit card)

1. Put the package in a new GitHub repo. Upload the files in this folder at the
   repo root. Never upload `.env`, `slots.db`, or `backups/`.
2. Sign up at `render.com` with GitHub.
3. Click **New > Blueprint** and pick the repo. Render reads `render.yaml`.
4. Type a strong `ADMIN_PASS` when Render asks for it. Click **Apply**.
5. Wait 3 to 5 minutes for the build. Copy your URL, for example
   `https://neon-slots-demo.onrender.com`.
6. Open the URL, register a player, and play one spin. Open `/admin` and log in
   with `admin` and your `ADMIN_PASS`.

Without the Blueprint (manual way): **New > Web Service**, pick the repo, set
Build Command `npm ci`, Start Command `npm start`, Instance Type **Free**,
Health Check Path `/health`. Add these environment variables:
`NODE_ENV=production`, `JWT_SECRET` (32+ random characters), `ADMIN_USER=admin`,
`ADMIN_PASS=<strong password>`, `TRUST_PROXY=1`.

Free plan facts: the service sleeps after 15 minutes without visitors and wakes
in about one minute. Data resets on restart. The first visitor may need to wait
about one minute, so write that next to the demo link in your listing.

### Railway (free plan: $5 of usage each month)

1. Put the package in a GitHub repo as above.
2. Sign up at `railway.app` with GitHub.
3. Click **New Project > Deploy from GitHub repo** and pick the repo.
4. Add the same environment variables as above.
5. In **Settings > Networking**, click **Generate Domain**.
6. Open the domain and test it like the Render steps.

Railway keeps the database only when you add a volume (this uses paid usage).
Without a volume, demo data resets, like Render.

## Notes

- The free Cloudflare plan is enough for a small site.
- SQLite is fine for one server. If traffic grows very large, move to
  PostgreSQL later.
- Rate limits and login lockout are kept in memory. They reset when the app
  restarts.
