'use strict';

const { randomInt } = require('crypto');
const { PAYLINES, REEL_STRIPS, PAYTABLE, FREE_SPINS, FREE_SPIN_MULTIPLIER, TARGET_RTP } = require('./gameConfig');

// Raw (unscaled) payout is very close to 1.01x the bet. Scaling every win by
// (targetRtp / 100) / RAW_PAYOUT_RTP_REFERENCE lets the admin tune RTP while
// keeping the win breakdown consistent with the total.
const RAW_PAYOUT_RTP_REFERENCE = 1.01;

function generateReels() {
  return Array.from({ length: 5 }, (_, reelIndex) => {
    const reelStrip = REEL_STRIPS[reelIndex];
    return Array.from({ length: 3 }, () => reelStrip[randomInt(reelStrip.length)]);
  });
}

function countScatter(reels) {
  return reels.reduce((total, reel) => total + reel.filter((symbol) => symbol === 'S').length, 0);
}

function resolveLineWin(symbols, lineBet) {
  let best = 0;

  for (const [symbol, table] of Object.entries(PAYTABLE)) {
    if (symbol === 'S') continue;
    let consecutiveMatches = 0;
    for (const currentSymbol of symbols) {
      if (currentSymbol !== symbol && currentSymbol !== 'W') break;
      consecutiveMatches += 1;
    }
    if (consecutiveMatches >= 3) {
      const payout = table[Math.min(consecutiveMatches, 5)] || 0;
      best = Math.max(best, payout * lineBet);
    }
  }

  return best;
}

function evaluateSpin(reels, bet, targetRtp = TARGET_RTP) {
  const lineBet = bet / PAYLINES.length;
  const rawWins = [];
  let rawLineWinTotal = 0;

  for (let i = 0; i < PAYLINES.length; i += 1) {
    const pattern = PAYLINES[i];
    const symbols = pattern.map((rowIndex, columnIndex) => reels[columnIndex][rowIndex]);
    const lineWin = resolveLineWin(symbols, lineBet);
    if (lineWin > 0) {
      rawWins.push({ line: i, amount: lineWin });
      rawLineWinTotal += lineWin;
    }
  }

  const scatterCount = countScatter(reels);
  const scatterRewards = { 3: 2, 4: 10, 5: 50 };
  let rawScatterWin = 0;
  let freeSpins = 0;
  let freeSpinMultiplier = 1;

  if (scatterCount >= 3) {
    freeSpins = FREE_SPINS;
    freeSpinMultiplier = FREE_SPIN_MULTIPLIER;
    rawScatterWin = bet * (scatterRewards[scatterCount] || 0);
  }

  const requestedRtp = Number.isFinite(Number(targetRtp))
    ? Math.min(100, Math.max(0, Number(targetRtp)))
    : TARGET_RTP;
  const payoutScale = (requestedRtp / 100) / RAW_PAYOUT_RTP_REFERENCE;

  // Scale each component, then derive the total from the scaled parts, so that
  // wins + scatterWin always add up to totalWin for clients and logs.
  const wins = rawWins.map((win) => ({
    line: win.line,
    amount: Math.round(win.amount * payoutScale)
  }));
  const scatterWin = Math.round(rawScatterWin * payoutScale);
  const totalWin = wins.reduce((sum, win) => sum + win.amount, 0) + scatterWin;

  return {
    reels,
    wins,
    totalWin,
    scatterCount,
    scatterWin,
    freeSpins,
    freeSpinMultiplier,
    lineWinTotal: wins.reduce((sum, win) => sum + win.amount, 0),
    payoutScale
  };
}

module.exports = {
  generateReels,
  evaluateSpin
};
