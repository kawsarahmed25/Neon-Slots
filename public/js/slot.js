const SYMBOLS = ['T', 'J', 'Q', 'K', 'A', 'N', 'W', 'S'];
const SYMBOL_META = {
  W: { label: 'W', className: 'wild' },
  S: { label: 'S', className: 'scatter' },
  A: { label: 'A', className: 'high' },
  K: { label: 'K', className: 'high' },
  Q: { label: 'Q', className: 'high' },
  J: { label: 'J', className: 'high' },
  T: { label: 'T', className: 'high' },
  N: { label: 'N', className: 'high' }
};

const state = {
  balance: 10000,
  bet: 50,
  lastWin: 0,
  isSpinning: false,
  autoplayCount: 0,
  autoplayLimit: 10,
  currentGameId: sessionStorage.getItem('selectedGameId') || 'neon-fruits',
  currentGameConfig: null,
  freeSpins: 0,
  freeSpinMultiplier: 1
};

function formatMoney(v) {
  return Number(v || 0).toLocaleString();
}

function updateHud() {
  document.getElementById('balanceValue').textContent = formatMoney(state.balance);
  document.getElementById('lastWinValue').textContent = formatMoney(state.lastWin);
  document.getElementById('betValue').textContent = formatMoney(state.bet);
}

function setBalance(amount) {
  state.balance = amount;
  updateHud();
}

function buildReelVisuals(reels) {
  const reelEls = document.querySelectorAll('.reel');
  reelEls.forEach((reelEl, reelIndex) => {
    reelEl.innerHTML = '';
    const values = reels[reelIndex] || [];
    values.forEach((symbol) => {
      const meta = SYMBOL_META[symbol] || { label: symbol, className: 'high' };
      const cell = document.createElement('div');
      cell.className = `reel-symbol ${meta.className}`;
      cell.textContent = meta.label;
      reelEl.appendChild(cell);
    });
  });
}

function playTone() {
  const soundOn = document.getElementById('soundToggle')?.checked !== false;
  if (!soundOn) return;

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  const ctx = new AudioCtx();
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = 'square';
  oscillator.frequency.value = 260;
  gain.gain.value = 0.02;
  oscillator.connect(gain);
  gain.connect(ctx.destination);
  oscillator.start();
  oscillator.stop(ctx.currentTime + 0.08);
}

function renderExternalGame(game) {
  const slotArea = document.querySelector('.slot-area');
  if (!slotArea) return;
  slotArea.innerHTML = `<div class="external-game-wrap">
    <p class="hint">This game runs on an external engine. Play-money only.</p>
    <iframe src="${game.launch_url || ''}" title="${game.name}" class="external-game-frame" allowfullscreen></iframe>
  </div>`;
  const controls = document.querySelector('.control-panel');
  if (controls) controls.style.display = 'none';
}

async function loadGameConfig() {
  try {
    const { games } = await apiRequest('/api/games');
    const selected = games.find((game) => game.id === state.currentGameId) || games[0];
    state.currentGameConfig = selected;
    document.getElementById('gameTitle').textContent = selected.name;
    if (selected.provider_type === 'external') {
      renderExternalGame(selected);
      return;
    }
    const betRange = document.getElementById('betRange');
    betRange.min = selected.minBet;
    betRange.max = selected.maxBet;
    betRange.value = Math.min(selected.minBet + 20, selected.maxBet);
    state.bet = Number(betRange.value);
    updateHud();
  } catch (error) {
    console.error(error);
  }
}

async function loadUserProfile() {
  if (!requireAuth()) return;

  try {
    const { user } = await apiRequest('/api/me', {}, true);
    setBalance(user.balance);
    state.currentGameConfig = state.currentGameConfig || (await getGameFromSession());
  } catch (error) {
    console.error(error);
    logout();
  }
}

async function getGameFromSession() {
  const { games } = await apiRequest('/api/games');
  return games.find((game) => game.id === state.currentGameId) || games[0];
}

function handleSpin() {
  if (!requireAuth()) return;
  if (state.isSpinning) return;

  state.isSpinning = true;
  const btn = document.getElementById('spinBtn');
  btn.disabled = true;
  btn.textContent = 'Spinning...';

  const betValue = Number(document.getElementById('betRange').value);
  const turboEnabled = document.getElementById('turboMode').checked;

  apiRequest('/api/spin', {
    method: 'POST',
    body: JSON.stringify({
      gameId: state.currentGameId,
      bet: betValue
    })
  }, true).then((result) => {
    buildReelVisuals(result.reels);
    state.balance = result.newBalance;
    state.lastWin = result.totalWin;
    updateHud();
    const banner = document.getElementById('winBanner');
    banner.textContent = result.totalWin > 0 ? `Win: ${formatMoney(result.totalWin)} credits` : 'No win this round';
    playTone();

    if (state.autoplayCount > 0) {
      state.autoplayCount -= 1;
      if (state.autoplayCount <= 0) {
        document.getElementById('autoplayToggle').checked = false;
      }
    }

    const autoplayOn = document.getElementById('autoplayToggle').checked;
    if (autoplayOn && state.autoplayCount > 0) {
      setTimeout(() => {
        handleSpin();
      }, turboEnabled ? 160 : 450);
    }
  }).catch((error) => {
    document.getElementById('winBanner').textContent = error.message;
  }).finally(() => {
    state.isSpinning = false;
    btn.disabled = false;
    btn.textContent = 'Spin';
  });
}

function bindControls() {
  const betRange = document.getElementById('betRange');
  const autoplayToggle = document.getElementById('autoplayToggle');
  const autoplayLimit = document.getElementById('autoplayLimit');

  betRange.addEventListener('input', () => {
    state.bet = Number(betRange.value);
    document.getElementById('betValue').textContent = formatMoney(state.bet);
  });

  document.getElementById('spinBtn').addEventListener('click', handleSpin);
  document.getElementById('resetBalance').addEventListener('click', async () => {
    try {
      const response = await apiRequest('/api/reset-balance', { method: 'POST' }, true);
      setBalance(response.balance);
    } catch (error) {
      console.error(error);
    }
  });

  autoplayToggle.addEventListener('change', () => {
    if (autoplayToggle.checked) {
      state.autoplayLimit = Number(autoplayLimit.value) || 10;
      state.autoplayCount = state.autoplayLimit;
    } else {
      state.autoplayCount = 0;
    }
  });

  autoplayLimit.addEventListener('input', () => {
    state.autoplayLimit = Number(autoplayLimit.value) || 10;
  });

  document.addEventListener('keydown', (event) => {
    if (event.code === 'Space' && !event.repeat) {
      event.preventDefault();
      handleSpin();
    }
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  bindControls();
  await loadGameConfig();
  await loadUserProfile();

  const initialReels = Array.from({ length: 5 }, () => ['T', 'J', 'Q']);
  buildReelVisuals(initialReels);

  const selectedGameId = sessionStorage.getItem('selectedGameId');
  if (selectedGameId) {
    state.currentGameId = selectedGameId;
    document.getElementById('gameTitle').textContent = selectedGameId.replace(/-/g, ' ').replace(/\b\w/g, (match) => match.toUpperCase());
  }
});
