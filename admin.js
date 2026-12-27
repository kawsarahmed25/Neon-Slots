function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;'
  })[character]);
}

function renderPlayers(players) {
  const playersBody = document.getElementById('playersTable');
  playersBody.innerHTML = players.map((player) => `
      <tr>
        <td>${player.id}</td>
        <td>${escapeHtml(player.username)}</td>
        <td>${Number(player.balance).toLocaleString()}</td>
        <td>${player.is_admin ? 'Yes' : 'No'}</td>
      </tr>
  `).join('');
}

function renderSpins(spins) {
  const spinsBody = document.getElementById('spinsTable');
  spinsBody.innerHTML = spins.slice(0, 15).map((spin) => `
      <tr>
        <td>${spin.id}</td>
        <td>${escapeHtml(spin.username || spin.user_id)}</td>
        <td>${escapeHtml(spin.game_id)}</td>
        <td>${spin.bet}</td>
        <td>${spin.win}</td>
      </tr>
  `).join('');
}

function renderConfigs(configs) {
  const configsContainer = document.getElementById('configsTable');
  configsContainer.innerHTML = configs.map((config) => `
      <div class="config-row">
        <label>
          Game
          <input value="${escapeHtml(config.game_id)}" disabled />
        </label>
        <label>
          RTP
          <input data-field="rtp" data-game="${escapeHtml(config.game_id)}" value="${escapeHtml(config.rtp)}" />
        </label>
        <label>
          Min bet
          <input data-field="minBet" data-game="${escapeHtml(config.game_id)}" value="${escapeHtml(config.minBet)}" />
        </label>
        <label>
          Max bet
          <input data-field="maxBet" data-game="${escapeHtml(config.game_id)}" value="${escapeHtml(config.maxBet)}" />
        </label>
        <button class="primary-btn save-config-btn" data-game="${escapeHtml(config.game_id)}">Save</button>
      </div>
  `).join('');

  bindSaveButtons();
}

const sectionDefinitions = {
  players: {
    label: 'player accounts',
    endpoint: '/api/admin/players',
    key: 'players',
    render: renderPlayers
  },
  spins: {
    label: 'recent spins',
    endpoint: '/api/admin/spins?limit=200',
    key: 'spins',
    render: renderSpins
  },
  configs: {
    label: 'game configurations',
    endpoint: '/api/admin/configs',
    key: 'configs',
    render: renderConfigs
  }
};

const activeRequests = new Map();
let adminLoadPromise = null;
let adminSessionVerified = false;

function setSectionStatus(section, state, message) {
  const status = document.getElementById(`${section}Status`);
  const retryButton = document.querySelector(`[data-retry="${section}"]`);
  if (status) {
    status.dataset.state = state;
    status.textContent = message;
  }
  if (retryButton) retryButton.hidden = state !== 'error';
}

function cancelAdminRequests() {
  activeRequests.forEach((controller) => controller.abort());
  activeRequests.clear();
}

window.cancelAdminRequests = cancelAdminRequests;

async function loadSection(section) {
  if (activeRequests.has(section)) return;

  const definition = sectionDefinitions[section];
  if (!definition) return;

  const controller = new AbortController();
  activeRequests.set(section, controller);
  setSectionStatus(section, 'loading', `Loading ${definition.label}...`);

  try {
    const data = await apiRequest(definition.endpoint, { signal: controller.signal }, true);
    if (controller.signal.aborted) return;

    const items = Array.isArray(data[definition.key]) ? data[definition.key] : [];
    definition.render(items);
    setSectionStatus(
      section,
      items.length ? 'success' : 'empty',
      items.length ? `Loaded ${items.length} ${definition.label}.` : `No ${definition.label} found.`
    );
  } catch (error) {
    if (controller.signal.aborted) return;
    if (error.status === 401 || error.status === 403) {
      setToken('');
      setCurrentUser(null);
      window.location.replace('/login');
      return;
    }
    setSectionStatus(section, 'error', error.message || `Could not load ${definition.label}.`);
  } finally {
    if (activeRequests.get(section) === controller) activeRequests.delete(section);
  }
}

async function loadAdminData() {
  if (adminLoadPromise) return adminLoadPromise;
  adminLoadPromise = loadAdminDataOnce().finally(() => {
    adminLoadPromise = null;
  });
  return adminLoadPromise;
}

async function loadAdminDataOnce() {
  if (!getToken()) {
    window.location.replace('/login');
    return;
  }

  Object.keys(sectionDefinitions).forEach((section) => {
    setSectionStatus(section, 'loading', 'Verifying admin session...');
  });

  let user;
  try {
    user = await validateCurrentSession();
  } catch (error) {
    if (error.status === 401 || error.status === 404) {
      setToken('');
      setCurrentUser(null);
      window.location.replace('/login');
      return;
    }
    Object.keys(sectionDefinitions).forEach((section) => {
      setSectionStatus(section, 'error', error.message || 'Could not verify session.');
    });
    return;
  }

  if (!user || !user.is_admin) {
    window.location.replace('/');
    return;
  }

  adminSessionVerified = true;
  Object.keys(sectionDefinitions).forEach((section) => void loadSection(section));
}

function bindSaveButtons() {
  document.querySelectorAll('.save-config-btn').forEach((button) => {
    button.addEventListener('click', async () => {
      const gameId = button.dataset.game;
      const row = button.closest('.config-row');
      const rtp = row.querySelector('[data-field="rtp"]').value;
      const minBet = row.querySelector('[data-field="minBet"]').value;
      const maxBet = row.querySelector('[data-field="maxBet"]').value;

      try {
        await apiRequest('/api/admin/configs', {
          method: 'POST',
          body: JSON.stringify({ gameId, rtp, minBet, maxBet })
        }, true);
        alert(`Updated ${gameId}`);
      } catch (error) {
        alert(error.message || 'Update failed');
      }
    });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('logoutBtn')?.addEventListener('click', logout);
  document.querySelectorAll('[data-retry]').forEach((button) => {
    button.addEventListener('click', () => {
      if (adminSessionVerified) {
        void loadSection(button.dataset.retry);
      } else {
        void loadAdminData();
      }
    });
  });
  loadAdminData();
});
