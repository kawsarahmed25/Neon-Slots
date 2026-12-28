'use strict';

require('dotenv').config();

const path = require('path');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const isProduction = process.env.NODE_ENV === 'production';
const { GAME_DEFS } = require('./gameConfig');

const db = new Database(path.join(__dirname, 'slots.db'));
db.pragma('journal_mode = WAL');

const ADMIN_USER = process.env.ADMIN_USER && process.env.ADMIN_USER.trim();
const ADMIN_PASS = process.env.ADMIN_PASS;

if (isProduction && (!ADMIN_USER || !ADMIN_PASS)) {
  throw new Error('ADMIN_USER and ADMIN_PASS must be set when NODE_ENV=production');
}

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    balance INTEGER NOT NULL DEFAULT 10000,
    is_admin INTEGER NOT NULL DEFAULT 0,
    age_verified INTEGER NOT NULL DEFAULT 0,
    banned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS spin_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    game_id TEXT NOT NULL,
    bet INTEGER NOT NULL,
    win INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    reels_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS game_configs (
    game_id TEXT PRIMARY KEY,
    rtp REAL NOT NULL,
    min_bet INTEGER NOT NULL,
    max_bet INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS providers (
    provider_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'local',
    launch_url TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_user_id INTEGER,
    actor_username TEXT,
    action TEXT NOT NULL,
    target TEXT,
    details TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Migrate game_configs with new columns (safe, idempotent).
function addColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!columns.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
addColumn('game_configs', 'provider_id', "TEXT NOT NULL DEFAULT 'local'");
addColumn('game_configs', 'name', 'TEXT');
addColumn('game_configs', 'description', 'TEXT');
addColumn('game_configs', 'accent', 'TEXT');
addColumn('game_configs', 'enabled', 'INTEGER NOT NULL DEFAULT 1');
addColumn('users', 'banned', 'INTEGER NOT NULL DEFAULT 0');

const seedGames = [
  { id: 'neon-fruits', rtp: 96.0, minBet: 10, maxBet: 1000 },
  { id: 'dragon-gold', rtp: 96.2, minBet: 10, maxBet: 1000 },
  { id: 'cosmic-gems', rtp: 95.8, minBet: 10, maxBet: 2000 },
  { id: 'lucky-sevens', rtp: 96.1, minBet: 5, maxBet: 500 },
  { id: 'pharaoh', rtp: 95.9, minBet: 20, maxBet: 2000 },
  { id: 'cyber-punk', rtp: 96.3, minBet: 10, maxBet: 1000 }
];

for (const game of seedGames) {
  const def = GAME_DEFS.find((g) => g.id === game.id);
  db.prepare(
    `INSERT OR IGNORE INTO game_configs (game_id, rtp, min_bet, max_bet, provider_id, name, description, accent, enabled)
     VALUES (?, ?, ?, ?, 'local', ?, ?, ?, 1)`
  ).run(game.id, game.rtp, game.minBet, game.maxBet, def ? def.name : game.id, def ? def.description : 'Neon slot adventure', def ? def.accent : '#00f0ff');

  // Backfill metadata for rows created before this migration.
  db.prepare(
    `UPDATE game_configs SET provider_id = COALESCE(provider_id, 'local'),
      name = COALESCE(name, ?), description = COALESCE(description, ?), accent = COALESCE(accent, ?),
      enabled = COALESCE(enabled, 1) WHERE game_id = ?`
  ).run(def ? def.name : game.id, def ? def.description : 'Neon slot adventure', def ? def.accent : '#00f0ff', game.id);
}

// Seed local provider.
db.prepare(
  `INSERT OR IGNORE INTO providers (provider_id, name, type, launch_url, enabled) VALUES ('local', 'Local Neon Engine', 'local', NULL, 1)`
).run();

if (ADMIN_USER && ADMIN_PASS) {
  const adminUser = db.prepare('SELECT * FROM users WHERE username = ?').get(ADMIN_USER);
  if (!adminUser) {
    const adminHash = bcrypt.hashSync(ADMIN_PASS, 10);
    db.prepare(
      'INSERT INTO users (username, password_hash, balance, is_admin, age_verified, banned) VALUES (?, ?, 10000, 1, 1, 0)'
    ).run(ADMIN_USER, adminHash);
  } else if (adminUser.is_admin !== 1 || adminUser.age_verified !== 1 || adminUser.banned !== 0) {
    db.prepare(
      'UPDATE users SET is_admin = 1, age_verified = 1, banned = 0 WHERE username = ?'
    ).run(ADMIN_USER);
  }
} else if (!isProduction) {
  console.warn('Admin bootstrap is disabled until ADMIN_USER and ADMIN_PASS are configured.');
}

module.exports = db;
