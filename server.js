'use strict';

require('dotenv').config();

const path = require('path');
const { randomBytes, createHmac } = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./db');
const { generateReels, evaluateSpin } = require('./slotEngine');
const { GAME_DEFS } = require('./gameConfig');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';
const configuredJwtSecret = process.env.JWT_SECRET && process.env.JWT_SECRET.trim();

if (isProduction && !configuredJwtSecret) {
  throw new Error('JWT_SECRET must be set when NODE_ENV=production');
}
if (isProduction && configuredJwtSecret && configuredJwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters when NODE_ENV=production');
}

const JWT_SECRET = configuredJwtSecret || randomBytes(48).toString('hex');
const JWT_ISSUER = 'neon-slots';
const JWT_ALGORITHM = 'HS256';
const JWT_TTL = '7d';
const ADMIN_TOTP_SECRET = (process.env.ADMIN_TOTP_SECRET || '').trim();

if (!configuredJwtSecret) {
  console.warn('JWT_SECRET is not configured; generated an ephemeral secret for this server session.');
}

if (process.env.TRUST_PROXY === '1') {
  app.set('trust proxy', 1);
}
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));

// --- Security headers -------------------------------------------------------
app.use((req, res, next) => {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'self' https:"
  );
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  if (isProduction) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// --- Rate limiting (in-memory, single process) ------------------------------
function createRateLimiter({ windowMs, max, keyPrefix, message }) {
  const hits = new Map();
  const interval = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(key);
    }
  }, Math.min(windowMs, 60_000));
  if (typeof interval.unref === 'function') interval.unref();

  return (req, res, next) => {
    const key = `${keyPrefix}:${req.ip || 'unknown'}`;
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).json({ error: message || 'Too many requests. Please slow down.' });
    }
    return next();
  };
}

const apiLimiter = createRateLimiter({ windowMs: 60_000, max: 300, keyPrefix: 'api' });
const authLimiter = createRateLimiter({ windowMs: 15 * 60_000, max: 30, keyPrefix: 'auth', message: 'Too many login attempts. Try again later.' });
const spinLimiter = createRateLimiter({ windowMs: 60_000, max: 400, keyPrefix: 'spin', message: 'Too many spins. Please slow down.' });
const resetLimiter = createRateLimiter({ windowMs: 60_000, max: 10, keyPrefix: 'reset', message: 'Too many reset requests. Please slow down.' });

app.use('/api', apiLimiter);
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
app.use(express.static(path.join(__dirname, 'public'), { dotfiles: 'deny', index: false }));

// --- Login brute-force lockout ----------------------------------------------
const loginFailures = new Map();
const MAX_LOGIN_FAILURES = 5;
const LOCK_MS = 15 * 60_000;
const failureInterval = setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of loginFailures) {
    if (entry.lockedUntil && entry.lockedUntil <= now) loginFailures.delete(key);
  }
}, 60_000);
if (typeof failureInterval.unref === 'function') failureInterval.unref();

function loginKey(req, username) {
  return `${req.ip || 'unknown'}:${String(username).toLowerCase()}`;
}

// --- Auth helpers -----------------------------------------------------------
function signToken(user) {
  return jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, {
    algorithm: JWT_ALGORITHM,
    issuer: JWT_ISSUER,
    expiresIn: JWT_TTL
  });
}

function authRequired(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

  if (!token) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET, { algorithms: [JWT_ALGORITHM], issuer: JWT_ISSUER });
    const user = db.prepare('SELECT id, username, is_admin, banned FROM users WHERE id = ?').get(payload.id);
    if (!user || user.banned === 1) {
      return res.status(401).json({ error: 'Invalid token' });
    }
    req.user = user;
    return next();
  } catch (error) {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

function adminRequired(req, res, next) {
  if (!req.user || !req.user.is_admin) {
    return res.status(403).json({ error: 'Admin only' });
  }
  return next();
}

// --- Audit logging ----------------------------------------------------------
function audit(actor, action, target, details) {
  try {
    db.prepare(
      'INSERT INTO audit_log (actor_user_id, actor_username, action, target, details) VALUES (?, ?, ?, ?, ?)'
    ).run(actor ? actor.id : null, actor ? actor.username : null, action, target || null, details ? JSON.stringify(details) : null);
  } catch (e) {
    console.error('audit failed', e);
  }
}

// --- TOTP (optional admin 2FA) --------------------------------------------
function base32Decode(input) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0, output = '';
  for (let i = 0; i < input.length; i++) {
    const idx = alphabet.indexOf(input[i].toUpperCase());
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      output += String.fromCharCode((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return output;
}

function verifyTotp(secret, code) {
  if (!secret || !code) return false;
  const key = base32Decode(secret.replace(/\s+/g, ''));
  if (!key) return false;
  const now = Math.floor(Date.now() / 1000 / 30);
  for (let w = -1; w <= 1; w++) {
    const counter = now + w;
    const buf = Buffer.alloc(8);
    buf.writeBigInt64BE(BigInt(counter));
    const hmac = createHmac('sha1', key).update(buf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const value = ((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16) | ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff);
    const otp = String(value % 1000000).padStart(6, '0');
    if (otp === String(code).trim()) return true;
  }
  return false;
}

app.get('/health', (req, res) => {
  res.json({ ok: true, status: 'running', version: '2.0.0' });
});

app.get('/security.txt', (req, res) => {
  res.type('text/plain').send('Contact: mailto:ahmedtechzone1@gmail.com\nPreferred-Languages: en, bn\n');
});

// --- Registration & login ---------------------------------------------------
app.post('/api/register', authLimiter, (req, res) => {
  const { username, password, ageVerified } = req.body || {};

  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
    return res.status(400).json({ error: 'Username and password required' });
  }

  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
    return res.status(400).json({ error: 'Username must be 3-32 letters, numbers, dots, hyphens, or underscores' });
  }

  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }
  if (password.length > 128) {
    return res.status(400).json({ error: 'Password is too long' });
  }

  if (ageVerified !== true) {
    return res.status(400).json({ error: 'You must confirm you are 18+' });
  }

  try {
    const hash = bcrypt.hashSync(password, 10);
    const info = db.prepare(
      'INSERT INTO users (username, password_hash, balance, age_verified) VALUES (?, ?, 10000, 1)'
    ).run(username, hash);

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    return res.json({
      token: signToken(user),
      user: { id: user.id, username: user.username, balance: user.balance, is_admin: user.is_admin }
    });
  } catch (error) {
    if (String(error).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Username taken' });
    }
    console.error(error);
    return res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/login', authLimiter, (req, res) => {
  const { username, password, totpCode } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Username and password required' });
  }

  const key = loginKey(req, username);
  const failure = loginFailures.get(key);
  if (failure && failure.lockedUntil && failure.lockedUntil > Date.now()) {
    const seconds = Math.ceil((failure.lockedUntil - Date.now()) / 1000);
    res.setHeader('Retry-After', String(seconds));
    return res.status(429).json({ error: 'Too many failed attempts. Try again later.' });
  }

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  const allowed = user ? bcrypt.compareSync(password, user.password_hash) : false;

  if (!allowed || (user && user.banned === 1)) {
    const current = failure && !failure.lockedUntil ? failure : { count: 0, lockedUntil: 0 };
    current.count += 1;
    if (current.count >= MAX_LOGIN_FAILURES) {
      current.lockedUntil = Date.now() + LOCK_MS;
    }
    loginFailures.set(key, current);
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  // Optional TOTP for admins.
  if (user.is_admin === 1 && ADMIN_TOTP_SECRET) {
    if (!verifyTotp(ADMIN_TOTP_SECRET, totpCode)) {
      return res.status(401).json({ error: 'Invalid or missing 2FA code' });
    }
  }

  loginFailures.delete(key);
  return res.json({
    token: signToken(user),
    user: { id: user.id, username: user.username, balance: user.balance, is_admin: user.is_admin }
  });
});

app.get('/api/me', authRequired, (req, res) => {
  const user = db.prepare('SELECT id, username, balance, is_admin FROM users WHERE id = ?').get(req.user.id);
  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }
  return res.json({ user });
});

app.post('/api/reset-balance', authRequired, resetLimiter, (req, res) => {
  db.prepare('UPDATE users SET balance = 10000 WHERE id = ?').run(req.user.id);
  audit(req.user, 'reset-balance', `user:${req.user.id}`, null);
  return res.json({ balance: 10000 });
});

// --- Providers & games ------------------------------------------------------
app.get('/api/providers', (req, res) => {
  const providers = db.prepare('SELECT provider_id, name, type, enabled FROM providers WHERE enabled = 1 ORDER BY name ASC').all();
  return res.json({ providers });
});

app.get('/api/games', (req, res) => {
  const configs = db.prepare('SELECT * FROM game_configs WHERE enabled = 1 ORDER BY game_id ASC').all();
  const providers = new Map(db.prepare('SELECT * FROM providers').all().map((p) => [p.provider_id, p]));
  const games = configs.map((game) => {
    const def = GAME_DEFS.find((g) => g.id === game.game_id);
    const provider = providers.get(game.provider_id || 'local');
    return {
      id: game.game_id,
      game_id: game.game_id,
      name: game.name || (def ? def.name : game.game_id.replace(/-/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase())),
      description: game.description || (def ? def.description : 'Neon slot adventure'),
      rtp: game.rtp,
      minBet: game.min_bet,
      maxBet: game.max_bet,
      accent: game.accent || (def ? def.accent : '#00f0ff'),
      provider_id: game.provider_id || 'local',
      provider_name: provider ? provider.name : 'Local Neon Engine',
      provider_type: provider ? provider.type : 'local',
      launch_url: provider ? provider.launch_url : null
    };
  });
  return res.json({ games });
});

app.get('/api/games/:id/launch', authRequired, (req, res) => {
  const config = db.prepare('SELECT * FROM game_configs WHERE game_id = ? AND enabled = 1').get(req.params.id);
  if (!config) return res.status(404).json({ error: 'Game not found' });
  const provider = db.prepare('SELECT * FROM providers WHERE provider_id = ?').get(config.provider_id || 'local');
  if (!provider || provider.enabled !== 1) return res.status(404).json({ error: 'Provider disabled' });
  if (provider.type === 'external' && provider.launch_url) {
    return res.json({ type: 'external', launch_url: provider.launch_url, game_id: config.game_id });
  }
  return res.json({ type: 'local', game_id: config.game_id });
});

app.post('/api/spin', authRequired, spinLimiter, (req, res) => {
  const { gameId, bet } = req.body || {};
  const betValue = Number(bet);

  if (typeof gameId !== 'string' || !gameId) {
    return res.status(400).json({ error: 'gameId required' });
  }
  if (!Number.isInteger(betValue) || betValue <= 0) {
    return res.status(400).json({ error: 'Invalid bet' });
  }

  const config = db.prepare('SELECT * FROM game_configs WHERE game_id = ? AND enabled = 1').get(gameId);
  if (!config) {
    return res.status(404).json({ error: 'Game not found' });
  }
  const provider = db.prepare('SELECT * FROM providers WHERE provider_id = ?').get(config.provider_id || 'local');
  if (provider && provider.type === 'external') {
    return res.status(400).json({ error: 'This game is provided by an external engine and cannot be spun locally.' });
  }

  if (betValue < config.min_bet || betValue > config.max_bet) {
    return res.status(400).json({ error: `Bet must be between ${config.min_bet} and ${config.max_bet}` });
  }

  try {
    const outcome = db.transaction(() => {
      const user = db.prepare('SELECT id, balance, banned FROM users WHERE id = ?').get(req.user.id);
      if (!user || user.banned === 1) {
        const error = new Error('Not authenticated');
        error.status = 401;
        throw error;
      }
      if (user.balance < betValue) {
        const error = new Error('Insufficient balance');
        error.status = 400;
        throw error;
      }

      const reels = generateReels();
      const result = evaluateSpin(reels, betValue, config.rtp);
      const newBalance = user.balance - betValue + result.totalWin;

      db.prepare('UPDATE users SET balance = ? WHERE id = ?').run(newBalance, user.id);
      db.prepare(
        'INSERT INTO spin_logs (user_id, game_id, bet, win, balance_after, reels_json) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(user.id, gameId, betValue, result.totalWin, newBalance, JSON.stringify(reels));

      return { ...result, newBalance };
    })();

    return res.json({
      reels: outcome.reels,
      wins: outcome.wins,
      totalWin: outcome.totalWin,
      newBalance: outcome.newBalance,
      freeSpins: outcome.freeSpins,
      freeSpinMultiplier: outcome.freeSpinMultiplier,
      scatterCount: outcome.scatterCount,
      scatterWin: outcome.scatterWin,
      bet: betValue
    });
  } catch (error) {
    if (error.status === 401 || error.status === 400) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error(error);
    return res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/history', authRequired, (req, res) => {
  const history = db.prepare(
    'SELECT id, game_id, bet, win, balance_after, created_at FROM spin_logs WHERE user_id = ? ORDER BY id DESC LIMIT 50'
  ).all(req.user.id);
  return res.json({ history });
});

// --- Admin: dashboard stats -----------------------------------------------
app.get('/api/admin/dashboard', authRequired, adminRequired, (req, res) => {
  const players = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  const spins = db.prepare('SELECT COUNT(*) AS c FROM spin_logs').get().c;
  const wagered = db.prepare('SELECT COALESCE(SUM(bet),0) AS s FROM spin_logs').get().s;
  const payout = db.prepare('SELECT COALESCE(SUM(win),0) AS s FROM spin_logs').get().s;
  const games = db.prepare('SELECT COUNT(*) AS c FROM game_configs WHERE enabled = 1').get().c;
  const providers = db.prepare('SELECT COUNT(*) AS c FROM providers WHERE enabled = 1').get().c;
  return res.json({ players, spins, wagered, payout, games, providers });
});

// --- Admin: players ---------------------------------------------------------
app.get('/api/admin/players', authRequired, adminRequired, (req, res) => {
  const players = db.prepare(
    'SELECT id, username, balance, is_admin, banned, created_at FROM users ORDER BY id DESC'
  ).all();
  return res.json({ players });
});

app.post('/api/admin/players/:id/credit', authRequired, adminRequired, (req, res) => {
  const id = Number(req.params.id);
  const amount = Number(req.body && req.body.amount);
  if (!Number.isInteger(amount)) {
    return res.status(400).json({ error: 'amount must be an integer' });
  }
  const user = db.prepare('SELECT id, username, balance FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'Player not found' });
  const newBalance = user.balance + amount;
  if (newBalance < 0) return res.status(400).json({ error: 'Balance cannot go negative' });
  db.prepare('UPDATE users SET balance = ? WHERE id = ?').run(newBalance, id);
  audit(req.user, 'credit-player', `user:${id}`, { username: user.username, amount, newBalance });
  return res.json({ ok: true, balance: newBalance });
});

app.post('/api/admin/players/:id/ban', authRequired, adminRequired, (req, res) => {
  const id = Number(req.params.id);
  const banned = req.body && req.body.banned ? 1 : 0;
  const user = db.prepare('SELECT id, username FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'Player not found' });
  if (user.username === (process.env.ADMIN_USER || 'admin')) {
    return res.status(400).json({ error: 'Cannot ban the bootstrap admin' });
  }
  db.prepare('UPDATE users SET banned = ? WHERE id = ?').run(banned, id);
  audit(req.user, banned ? 'ban-player' : 'unban-player', `user:${id}`, { username: user.username });
  return res.json({ ok: true });
});

app.delete('/api/admin/players/:id', authRequired, adminRequired, (req, res) => {
  const id = Number(req.params.id);
  const user = db.prepare('SELECT id, username FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'Player not found' });
  if (user.username === (process.env.ADMIN_USER || 'admin')) {
    return res.status(400).json({ error: 'Cannot delete the bootstrap admin' });
  }
  db.prepare('DELETE FROM spin_logs WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  audit(req.user, 'delete-player', `user:${id}`, { username: user.username });
  return res.json({ ok: true });
});

// --- Admin: spins -----------------------------------------------------------
app.get('/api/admin/spins', authRequired, adminRequired, (req, res) => {
  const limit = Math.min(Number.parseInt(req.query.limit, 10) || 100, 500);
  const spins = db.prepare(`
    SELECT s.id, s.user_id, u.username, s.game_id, s.bet, s.win, s.balance_after, s.created_at
    FROM spin_logs s
    LEFT JOIN users u ON u.id = s.user_id
    ORDER BY s.id DESC
    LIMIT ?
  `).all(limit);
  return res.json({ spins });
});

// --- Admin: configs ---------------------------------------------------------
app.get('/api/admin/configs', authRequired, adminRequired, (req, res) => {
  const configs = db.prepare('SELECT * FROM game_configs ORDER BY game_id ASC').all();
  return res.json({
    configs: configs.map((cfg) => ({
      id: cfg.game_id,
      game_id: cfg.game_id,
      provider_id: cfg.provider_id,
      name: cfg.name,
      description: cfg.description,
      rtp: cfg.rtp,
      minBet: cfg.min_bet,
      maxBet: cfg.max_bet,
      accent: cfg.accent,
      enabled: cfg.enabled
    }))
  });
});

app.post('/api/admin/configs', authRequired, adminRequired, (req, res) => {
  const { gameId, rtp, minBet, maxBet, enabled, name, description, accent, providerId } = req.body || {};

  if (typeof gameId !== 'string' || !gameId) {
    return res.status(400).json({ error: 'gameId required' });
  }

  const rtpValue = Number(rtp);
  const minValue = Number.parseInt(minBet, 10);
  const maxValue = Number.parseInt(maxBet, 10);

  if (!Number.isFinite(rtpValue) || rtpValue < 50 || rtpValue > 99) {
    return res.status(400).json({ error: 'RTP must be between 50 and 99' });
  }
  if (!Number.isFinite(minValue) || minValue < 1) {
    return res.status(400).json({ error: 'minBet must be >= 1' });
  }
  if (!Number.isFinite(maxValue) || maxValue < minValue) {
    return res.status(400).json({ error: 'maxBet must be >= minBet' });
  }

  const gameExists = db.prepare('SELECT game_id FROM game_configs WHERE game_id = ?').get(gameId);
  if (!gameExists) {
    return res.status(404).json({ error: 'Game not found' });
  }

  db.prepare(
    `UPDATE game_configs SET rtp = ?, min_bet = ?, max_bet = ?, enabled = ?,
      name = COALESCE(?, name), description = COALESCE(?, description),
      accent = COALESCE(?, accent), provider_id = COALESCE(?, provider_id) WHERE game_id = ?`
  ).run(rtpValue, minValue, maxValue, enabled === false ? 0 : 1, name || null, description || null, accent || null, providerId || null, gameId);

  audit(req.user, 'update-game', `game:${gameId}`, { rtp: rtpValue, minBet: minValue, maxBet: maxValue, enabled: enabled !== false });
  return res.json({ ok: true });
});

app.post('/api/admin/games', authRequired, adminRequired, (req, res) => {
  const { gameId, name, providerId, rtp, minBet, maxBet, accent, description } = req.body || {};
  if (typeof gameId !== 'string' || !/^[a-zA-Z0-9_.-]{2,64}$/.test(gameId)) {
    return res.status(400).json({ error: 'Invalid gameId' });
  }
  const exists = db.prepare('SELECT game_id FROM game_configs WHERE game_id = ?').get(gameId);
  if (exists) return res.status(409).json({ error: 'Game already exists' });

  const provider = db.prepare('SELECT provider_id FROM providers WHERE provider_id = ?').get(providerId || 'local');
  if (!provider) return res.status(400).json({ error: 'Unknown provider' });

  const rtpValue = Number.isFinite(Number(rtp)) ? Number(rtp) : 96;
  const minValue = Number.isFinite(Number(minBet)) ? Number(minBet) : 10;
  const maxValue = Number.isFinite(Number(maxBet)) ? Number(maxBet) : 1000;

  db.prepare(
    `INSERT INTO game_configs (game_id, rtp, min_bet, max_bet, provider_id, name, description, accent, enabled)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
  ).run(gameId, rtpValue, minValue, maxValue, providerId || 'local', name || gameId, description || 'Neon slot adventure', accent || '#00f0ff');

  audit(req.user, 'create-game', `game:${gameId}`, { providerId: providerId || 'local' });
  return res.json({ ok: true });
});

app.delete('/api/admin/games/:id', authRequired, adminRequired, (req, res) => {
  const id = req.params.id;
  const exists = db.prepare('SELECT game_id FROM game_configs WHERE game_id = ?').get(id);
  if (!exists) return res.status(404).json({ error: 'Game not found' });
  db.prepare('DELETE FROM game_configs WHERE game_id = ?').run(id);
  audit(req.user, 'delete-game', `game:${id}`, null);
  return res.json({ ok: true });
});

// --- Admin: providers -------------------------------------------------------
app.get('/api/admin/providers', authRequired, adminRequired, (req, res) => {
  const providers = db.prepare('SELECT * FROM providers ORDER BY name ASC').all();
  return res.json({ providers });
});

app.post('/api/admin/providers', authRequired, adminRequired, (req, res) => {
  const { providerId, name, type, launchUrl, enabled } = req.body || {};
  if (typeof providerId !== 'string' || !/^[a-zA-Z0-9_.-]{2,64}$/.test(providerId)) {
    return res.status(400).json({ error: 'Invalid providerId' });
  }
  if (typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'name required' });
  }
  const ptype = type === 'external' ? 'external' : 'local';
  if (ptype === 'external' && (!launchUrl || typeof launchUrl !== 'string')) {
    return res.status(400).json({ error: 'launchUrl required for external providers' });
  }
  const exists = db.prepare('SELECT provider_id FROM providers WHERE provider_id = ?').get(providerId);
  if (exists) return res.status(409).json({ error: 'Provider already exists' });

  db.prepare(
    'INSERT INTO providers (provider_id, name, type, launch_url, enabled) VALUES (?, ?, ?, ?, ?)'
  ).run(providerId, name.trim(), ptype, ptype === 'external' ? launchUrl.trim() : null, enabled === false ? 0 : 1);

  audit(req.user, 'create-provider', `provider:${providerId}`, { type: ptype });
  return res.json({ ok: true });
});

app.post('/api/admin/providers/:id', authRequired, adminRequired, (req, res) => {
  const id = req.params.id;
  const { name, type, launchUrl, enabled } = req.body || {};
  const exists = db.prepare('SELECT provider_id FROM providers WHERE provider_id = ?').get(id);
  if (!exists) return res.status(404).json({ error: 'Provider not found' });

  const ptype = type === 'external' ? 'external' : (type === 'local' ? 'local' : null);
  db.prepare(
    `UPDATE providers SET name = COALESCE(?, name), type = COALESCE(?, type),
      launch_url = ?, enabled = COALESCE(?, enabled) WHERE provider_id = ?`
  ).run(name || null, ptype, (launchUrl === undefined ? db.prepare('SELECT launch_url FROM providers WHERE provider_id = ?').get(id).launch_url : (launchUrl || null)), (enabled === undefined ? null : (enabled ? 1 : 0)), id);

  audit(req.user, 'update-provider', `provider:${id}`, { enabled });
  return res.json({ ok: true });
});

app.delete('/api/admin/providers/:id', authRequired, adminRequired, (req, res) => {
  const id = req.params.id;
  if (id === 'local') return res.status(400).json({ error: 'Cannot delete the local provider' });
  const inUse = db.prepare('SELECT COUNT(*) AS c FROM game_configs WHERE provider_id = ?').get(id).c;
  if (inUse > 0) return res.status(400).json({ error: 'Provider is in use by games' });
  db.prepare('DELETE FROM providers WHERE provider_id = ?').run(id);
  audit(req.user, 'delete-provider', `provider:${id}`, null);
  return res.json({ ok: true });
});

// --- Admin: audit log -------------------------------------------------------
app.get('/api/admin/audit', authRequired, adminRequired, (req, res) => {
  const limit = Math.min(Number.parseInt(req.query.limit, 10) || 100, 500);
  const rows = db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(limit);
  return res.json({ audit: rows });
});

// --- Pages ------------------------------------------------------------------
app.get('/play', (req, res) => {
  return res.sendFile(path.join(__dirname, 'public', 'slot.html'));
});

app.get('/admin', (req, res) => {
  return res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.get('/login', (req, res) => {
  return res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

app.get('/', (req, res) => {
  return res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// --- Error handling & startup ----------------------------------------------
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use((error, req, res, next) => {
  if (error && error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }
  if (error && error.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body too large' });
  }
  console.error(error);
  if (res.headersSent) return next(error);
  return res.status(500).json({ error: 'Server error' });
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason);
});

app.listen(PORT, () => {
  console.log(`\n✅ Neon Slots running at: http://localhost:${PORT}\n`);
  console.log(`   Admin login: http://localhost:${PORT}/admin\n`);
});
