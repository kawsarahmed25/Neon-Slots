'use strict';

const { evaluateSpin, generateReels } = require('./slotEngine');
const { TARGET_RTP } = require('./gameConfig');

const requestedTries = Number.parseInt(process.env.RTP_SPINS, 10);
const TRIES = Number.isInteger(requestedTries) && requestedTries >= 1_000 && requestedTries <= 1_000_000
  ? requestedTries
  : 100_000;
let totalReturn = 0;
let totalBet = 0;

for (let i = 0; i < TRIES; i += 1) {
  const reels = generateReels();
  const bet = 100;
  const result = evaluateSpin(reels, bet, TARGET_RTP);
  totalBet += bet;
  totalReturn += result.totalWin;
}

const rtp = (totalReturn / totalBet) * 100;
console.log(`Simulated RTP over ${TRIES.toLocaleString()} spins: ${(rtp).toFixed(4)}%`);
console.log(`Configured RTP target: ${TARGET_RTP.toFixed(2)}%`);
console.log(`Total bet: ${totalBet.toLocaleString()}`);
console.log(`Total return: ${totalReturn.toLocaleString()}`);

const tolerance = TRIES >= 1_000_000 ? 5 : TRIES >= 100_000 ? 10 : 30;
if (!Number.isFinite(rtp) || Math.abs(rtp - TARGET_RTP) > tolerance) {
  console.error(`Simulated RTP is outside the ${tolerance}-point sanity tolerance.`);
  process.exitCode = 1;
}
