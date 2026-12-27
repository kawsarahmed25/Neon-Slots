'use strict';

const GAME_DEFS = [
  { id: 'neon-fruits', name: 'Neon Fruits', rtp: 96.0, minBet: 10, maxBet: 1000, accent: '#00f0ff', description: 'Bright neon reels with fruity surprises.' },
  { id: 'dragon-gold', name: 'Dragon Gold', rtp: 96.2, minBet: 10, maxBet: 1000, accent: '#ffb703', description: 'Legendary fire-and-gold dragon spins.' },
  { id: 'cosmic-gems', name: 'Cosmic Gems', rtp: 95.8, minBet: 10, maxBet: 2000, accent: '#9dff00', description: 'Crystal-rich cosmic clusters in orbit.' },
  { id: 'lucky-sevens', name: 'Lucky Sevens', rtp: 96.1, minBet: 5, maxBet: 500, accent: '#ff2bd6', description: 'Classic lucky vibes with neon glow.' },
  { id: 'pharaoh', name: 'Pharaoh', rtp: 95.9, minBet: 20, maxBet: 2000, accent: '#ffd166', description: 'Ancient riches and hidden tomb wins.' },
  { id: 'cyber-punk', name: 'Cyber Punk', rtp: 96.3, minBet: 10, maxBet: 1000, accent: '#00f0ff', description: 'Future-night alley energy and bold combos.' }
];

const PAYLINES = [
  [1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0], [2, 1, 0, 1, 2],
  [0, 0, 1, 2, 2], [2, 2, 1, 0, 0], [0, 1, 1, 1, 0], [2, 1, 1, 1, 2], [1, 0, 0, 0, 1],
  [1, 2, 2, 2, 1], [0, 1, 0, 1, 0], [2, 1, 2, 1, 2], [1, 0, 1, 0, 1], [1, 2, 1, 2, 1],
  [0, 2, 0, 2, 0], [2, 0, 2, 0, 2], [1, 1, 0, 1, 1], [1, 1, 2, 1, 1], [0, 0, 1, 0, 0]
];

const REEL_STRIPS = [
  ['T', 'T', 'T', 'T', 'T', 'J', 'J', 'J', 'J', 'Q', 'Q', 'Q', 'Q', 'K', 'K', 'K', 'A', 'A', 'A', 'N', 'N', 'N', 'N', 'N', 'W', 'S', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'W', 'S', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J'],
  ['T', 'T', 'T', 'T', 'J', 'J', 'J', 'J', 'Q', 'Q', 'Q', 'K', 'K', 'K', 'K', 'A', 'A', 'A', 'A', 'N', 'N', 'N', 'N', 'W', 'S', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'W', 'S', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A'],
  ['T', 'T', 'T', 'J', 'J', 'J', 'Q', 'Q', 'Q', 'K', 'K', 'K', 'K', 'A', 'A', 'A', 'A', 'N', 'N', 'N', 'W', 'S', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'W', 'S', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J'],
  ['T', 'T', 'J', 'J', 'Q', 'Q', 'K', 'K', 'A', 'A', 'N', 'N', 'N', 'W', 'S', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'W', 'S', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'T'],
  ['T', 'J', 'Q', 'K', 'A', 'N', 'N', 'W', 'S', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'W', 'S', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K', 'A', 'N', 'T', 'J', 'Q', 'K']
];

const PAYTABLE = {
  W: { 3: 50, 4: 200, 5: 1000 },
  S: { 3: 2, 4: 10, 5: 50 },
  A: { 3: 25, 4: 100, 5: 500 },
  K: { 3: 20, 4: 80, 5: 300 },
  Q: { 3: 15, 4: 50, 5: 200 },
  J: { 3: 10, 4: 30, 5: 120 },
  T: { 3: 5, 4: 20, 5: 80 },
  N: { 3: 5, 4: 15, 5: 60 }
};

const DEFAULT_BALANCE = 10000;
const FREE_SPINS = 10;
const FREE_SPIN_MULTIPLIER = 2;
const TARGET_RTP = 96;

module.exports = {
  GAME_DEFS,
  PAYLINES,
  REEL_STRIPS,
  PAYTABLE,
  DEFAULT_BALANCE,
  FREE_SPINS,
  FREE_SPIN_MULTIPLIER,
  TARGET_RTP
};
