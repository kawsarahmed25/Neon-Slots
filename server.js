'use strict';

require('dotenv').config();

const path = require('path');
const { randomBytes } = require('crypto');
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
    "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'"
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
const authLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  max: 30,
  keyPrefix: 'auth',
  message: 'Too many login attempts. Try again later.'
});
const spinLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 400,
  keyPrefix: 'spin',
  message: 'Too many spins. Please slow down.'
});
const resetLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 10,
  keyPrefix: 'reset',
  message: 'Too many reset requests. Please slow down.'
});

app.use('/api', apiLimiter);
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
app.use(express.static(path.join(__dirname, 'public'), { dotfiles: 'deny' }));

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
    const payload = jwt.verify(token, JWT_SECRET, {
      algorithms: [JWT_ALGORITHM],
      issuer: JWT_ISSUER
    });
    // Re-check the account on every request so a deleted user or demoted admin
    // loses access immediately instead of waiting for the token to expire.
    const user = db.prepare('SELECT id, username, is_admin FROM users WHERE id = ?').get(payload.id);
    if (!user) {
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

app.get('/health', (req, res) => {
  res.json({ ok: true, status: 'running' });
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
  const { username, password } = req.body || {};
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

  if (!allowed) {
    const current = failure && !failure.lockedUntil ? failure : { count: 0, lockedUntil: 0 };
    current.count += 1;
    if (current.count >= MAX_LOGIN_FAILURES) {
      current.lockedUntil = Date.now() + LOCK_MS;
    }
    loginFailures.set(key, current);
    return res.status(401).json({ error: 'Invalid credentials' });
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
  return res.json({ balance: 10000 });
});

// --- Games & spinning -------------------------------------------------------
const gameDefsById = new Map(GAME_DEFS.map((game) => [game.id, game]));

app.get('/api/games', (req, res) => {
  const configs = db.prepare('SELECT * FROM game_configs ORDER BY game_id ASC').all();
  const games = configs.map((game) => {
    const def = gameDefsById.get(game.game_id);
    return {
      id: game.game_id,
      game_id: game.game_id,
      name: def ? def.name : game.game_id.replace(/-/g, ' ').replace(/\b\w/g, (match) => match.toUpperCase()),
      description: def ? def.description : 'Neon slot adventure',
      rtp: game.rtp,
      minBet: game.min_bet,
      maxBet: game.max_bet,
      accent: def ? def.accent : '#00f0ff'
    };
  });
  return res.json({ games });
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

  const config = db.prepare('SELECT * FROM game_configs WHERE game_id = ?').get(gameId);
  if (!config) {
    return res.status(404).json({ error: 'Game not found' });
  }

  if (betValue < config.min_bet || betValue > config.max_bet) {
    return res.status(400).json({ error: `Bet must be between ${config.min_bet} and ${config.max_bet}` });
  }

  try {
    const outcome = db.transaction(() => {
      const user = db.prepare('SELECT id, balance FROM users WHERE id = ?').get(req.user.id);
      if (!user) {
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

// --- Admin ------------------------------------------------------------------
app.get('/api/admin/players', authRequired, adminRequired, (req, res) => {
  const players = db.prepare(
    'SELECT id, username, balance, is_admin, created_at FROM users ORDER BY id DESC'
  ).all();
  return res.json({ players });
});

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

app.get('/api/admin/configs', authRequired, adminRequired, (req, res) => {
  const configs = db.prepare('SELECT * FROM game_configs ORDER BY game_id ASC').all();
  return res.json({
    configs: configs.map((cfg) => ({
      id: cfg.game_id,
      game_id: cfg.game_id,
      rtp: cfg.rtp,
      minBet: cfg.min_bet,
      maxBet: cfg.max_bet
    }))
  });
});

app.post('/api/admin/configs', authRequired, adminRequired, (req, res) => {
  const { gameId, rtp, minBet, maxBet } = req.body || {};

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

  db.prepare('UPDATE game_configs SET rtp = ?, min_bet = ?, max_bet = ? WHERE game_id = ?')
    .run(rtpValue, minValue, maxValue, gameId);

  return res.json({ ok: true });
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

// Guard against malformed JSON and unexpected errors leaking details.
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
