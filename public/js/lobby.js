const state = {
  games: [],
  currentUser: getCurrentUser()
};

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;'
  })[character]);
}

function formatMoney(value) {
  return Number(value || 0).toLocaleString();
}

async function loadGames() {
  try {
    const response = await apiRequest('/api/games');
    state.games = response.games || [];
    renderGames();
  } catch (error) {
    console.error(error);
  }
}

function renderGames() {
  const grid = document.getElementById('gameGrid');
  if (!grid) return;

  const query = document.getElementById('gameSearch')?.value?.toLowerCase() || '';
  const visibleGames = state.games.filter((game) => {
    return !query || game.name.toLowerCase().includes(query) || game.id.toLowerCase().includes(query);
  });

  grid.innerHTML = visibleGames.map((game) => `
    <article class="game-card" data-game-id="${escapeHtml(game.id)}">
      <div class="game-thumb">${escapeHtml(game.name.slice(0, 2).toUpperCase())}</div>
      <div class="game-meta">
        <h3>${escapeHtml(game.name)}</h3>
        <span class="chip">RTP ${game.rtp}</span>
        <span class="chip provider-chip">${escapeHtml(game.provider_name || 'Local')}</span>
      </div>
      <p>${escapeHtml(game.description || 'Neon slot adventure')}</p>
      <div class="game-stats">
        <span>Bet ${game.minBet}-${game.maxBet}</span>
        <span>${escapeHtml(game.id)}</span>
      </div>
      <div class="game-actions">
        <button class="play-demo-btn" data-demo="${escapeHtml(game.id)}">Demo</button>
        <button class="cta play-btn" data-game="${escapeHtml(game.id)}">Play</button>
      </div>
    </article>
  `).join('');

  bindGameActions();
}

function bindGameActions() {
  document.querySelectorAll('.play-btn').forEach((button) => {
    button.addEventListener('click', () => {
      const gameId = button.dataset.game;
      sessionStorage.setItem('selectedGameId', gameId);
      if (!getCurrentUser() || !getToken()) {
        window.location.href = '/login?mode=register';
        return;
      }
      window.location.href = '/play';
    });
  });

  document.querySelectorAll('.play-demo-btn').forEach((button) => {
    button.addEventListener('click', () => {
      const gameId = button.dataset.demo;
      sessionStorage.setItem('selectedGameId', gameId);
      window.location.href = '/play';
    });
  });
}

function setupLobby() {
  const searchInput = document.getElementById('gameSearch');
  if (searchInput) {
    searchInput.addEventListener('input', renderGames);
  }

  document.getElementById('heroPlay')?.addEventListener('click', () => {
    document.getElementById('gameGridPanel')?.scrollIntoView({ behavior: 'smooth' });
  });

  document.getElementById('heroCreate')?.addEventListener('click', () => {
    window.location.href = '/login?mode=register';
  });

  const ageCheck = document.getElementById('ageCheck');
  const ageConfirm = document.getElementById('ageConfirm');
  const gate = document.getElementById('ageGate');
  if (ageConfirm && gate) {
    ageConfirm.addEventListener('click', () => {
      if (ageCheck?.checked) {
        sessionStorage.setItem('neon-slots-age-confirmed', 'true');
        gate.classList.remove('visible');
        return;
      }
      alert('You must confirm that you are 18 or older to continue.');
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  setupLobby();
  loadGames();
  const gate = document.getElementById('ageGate');
  if (gate && sessionStorage.getItem('neon-slots-age-confirmed') !== 'true') {
    gate.classList.add('visible');
  }
});
