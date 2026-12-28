function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  })[character]);
}

function formatMoney(value) { return Number(value || 0).toLocaleString(); }

// --- Tabs -------------------------------------------------------------------
function setupTabs() {
  document.querySelectorAll('.admin-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.admin-tab').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.admin-tabpanel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`)?.classList.add('active');
    });
  });
  document.querySelectorAll('[data-quick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.quick;
      document.querySelector(`.admin-tab[data-tab="${tab}"]`)?.click();
    });
  });
}

// --- Dashboard --------------------------------------------------------------
async function loadDashboard() {
  try {
    const d = await apiRequest('/api/admin/dashboard', {}, true);
    document.getElementById('statPlayers').textContent = formatMoney(d.players);
    document.getElementById('statSpins').textContent = formatMoney(d.spins);
    document.getElementById('statWagered').textContent = formatMoney(d.wagered);
    document.getElementById('statPayout').textContent = formatMoney(d.payout);
    document.getElementById('statGames').textContent = formatMoney(d.games);
    document.getElementById('statProviders').textContent = formatMoney(d.providers);
  } catch (e) { console.error(e); }
}

// --- Players ----------------------------------------------------------------
function renderPlayers(players) {
  const body = document.getElementById('playersTable');
  body.innerHTML = players.map((player) => `
    <tr>
      <td>${player.id}</td>
      <td>${escapeHtml(player.username)}${player.banned ? ' <span class="badge danger">banned</span>' : ''}</td>
      <td>${formatMoney(player.balance)}</td>
      <td>${player.is_admin ? 'Yes' : 'No'}</td>
      <td class="actions-cell">
        <button class="small-btn" data-action="credit" data-id="${player.id}">Credit</button>
        <button class="small-btn" data-action="ban" data-id="${player.id}" data-banned="${player.banned}">${player.banned ? 'Unban' : 'Ban'}</button>
        <button class="small-btn danger-btn" data-action="delete" data-id="${player.id}">Delete</button>
      </td>
    </tr>
  `).join('');

  body.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      const action = btn.dataset.action;
      try {
        if (action === 'credit') {
          const amt = prompt('Amount to add (negative to remove):');
          if (amt === null) return;
          const n = Number(amt);
          if (!Number.isInteger(n)) { alert('Integer required'); return; }
          await apiRequest(`/api/admin/players/${id}/credit`, { method: 'POST', body: JSON.stringify({ amount: n }) }, true);
          await loadSection('players');
          await loadDashboard();
        } else if (action === 'ban') {
          const banned = btn.dataset.banned === '1' ? 0 : 1;
          await apiRequest(`/api/admin/players/${id}/ban`, { method: 'POST', body: JSON.stringify({ banned: banned === 1 }) }, true);
          await loadSection('players');
        } else if (action === 'delete') {
          if (!confirm('Delete this player and their spin history?')) return;
          await apiRequest(`/api/admin/players/${id}`, { method: 'DELETE' }, true);
          await loadSection('players');
          await loadDashboard();
        }
      } catch (e) { alert(e.message || 'Action failed'); }
    });
  });
}

// --- Spins ------------------------------------------------------------------
function renderSpins(spins) {
  const body = document.getElementById('spinsTable');
  body.innerHTML = spins.map((spin) => `
    <tr>
      <td>${spin.id}</td>
      <td>${escapeHtml(spin.username || spin.user_id)}</td>
      <td>${escapeHtml(spin.game_id)}</td>
      <td>${spin.bet}</td>
      <td>${spin.win}</td>
      <td>${escapeHtml(spin.created_at)}</td>
    </tr>
  `).join('');
}

// --- Configs / Games --------------------------------------------------------
function renderConfigs(configs) {
  const container = document.getElementById('configsTable');
  container.innerHTML = configs.map((config) => `
    <div class="config-row">
      <label>Game <input value="${escapeHtml(config.game_id)}" disabled /></label>
      <label>Provider <input value="${escapeHtml(config.provider_id || 'local')}" disabled /></label>
      <label>RTP <input data-field="rtp" data-game="${escapeHtml(config.game_id)}" value="${escapeHtml(config.rtp)}" /></label>
      <label>Min <input data-field="minBet" data-game="${escapeHtml(config.game_id)}" value="${escapeHtml(config.minBet)}" /></label>
      <label>Max <input data-field="maxBet" data-game="${escapeHtml(config.game_id)}" value="${escapeHtml(config.maxBet)}" /></label>
      <label>On <input data-field="enabled" data-game="${escapeHtml(config.game_id)}" type="checkbox" ${config.enabled ? 'checked' : ''} /></label>
      <button class="primary-btn save-config-btn" data-game="${escapeHtml(config.game_id)}">Save</button>
      <button class="small-btn danger-btn delete-game-btn" data-game="${escapeHtml(config.game_id)}">Delete</button>
    </div>
  `).join('');

  container.querySelectorAll('.save-config-btn').forEach((button) => {
    button.addEventListener('click', async () => {
      const gameId = button.dataset.game;
      const row = button.closest('.config-row');
      const rtp = row.querySelector('[data-field="rtp"]').value;
      const minBet = row.querySelector('[data-field="minBet"]').value;
      const maxBet = row.querySelector('[data-field="maxBet"]').value;
      const enabled = row.querySelector('[data-field="enabled"]').checked;
      try {
        await apiRequest('/api/admin/configs', {
          method: 'POST',
          body: JSON.stringify({ gameId, rtp, minBet, maxBet, enabled })
        }, true);
        alert(`Updated ${gameId}`);
        await loadSection('configs');
      } catch (e) { alert(e.message || 'Update failed'); }
    });
  });
  container.querySelectorAll('.delete-game-btn').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!confirm(`Delete game ${button.dataset.game}?`)) return;
      try {
        await apiRequest(`/api/admin/games/${encodeURIComponent(button.dataset.game)}`, { method: 'DELETE' }, true);
        await loadSection('configs');
        await loadDashboard();
      } catch (e) { alert(e.message || 'Delete failed'); }
    });
  });
}

// --- Providers --------------------------------------------------------------
function renderProviders(providers) {
  const container = document.getElementById('providersTable');
  container.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead><tr><th>ID</th><th>Name</th><th>Type</th><th>Launch URL</th><th>Enabled</th><th>Actions</th></tr></thead>
        <tbody>
          ${providers.map((p) => `
            <tr>
              <td>${escapeHtml(p.provider_id)}</td>
              <td>${escapeHtml(p.name)}</td>
              <td>${escapeHtml(p.type)}</td>
              <td>${escapeHtml(p.launch_url || '-')}</td>
              <td>${p.enabled ? 'Yes' : 'No'}</td>
              <td class="actions-cell">
                <button class="small-btn" data-action="toggle-provider" data-id="${escapeHtml(p.provider_id)}" data-enabled="${p.enabled}">${p.enabled ? 'Disable' : 'Enable'}</button>
                ${p.provider_id !== 'local' ? `<button class="small-btn danger-btn" data-action="delete-provider" data-id="${escapeHtml(p.provider_id)}">Delete</button>` : ''}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;

  container.querySelectorAll('[data-action="toggle-provider"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      const enabled = btn.dataset.enabled !== '1';
      try {
        await apiRequest(`/api/admin/providers/${encodeURIComponent(id)}`, {
          method: 'POST',
          body: JSON.stringify({ enabled })
        }, true);
        await loadSection('providers');
      } catch (e) { alert(e.message || 'Update failed'); }
    });
  });
  container.querySelectorAll('[data-action="delete-provider"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm(`Delete provider ${btn.dataset.id}?`)) return;
      try {
        await apiRequest(`/api/admin/providers/${encodeURIComponent(btn.dataset.id)}`, { method: 'DELETE' }, true);
        await loadSection('providers');
        await loadDashboard();
      } catch (e) { alert(e.message || 'Delete failed'); }
    });
  });
}

// --- Audit ------------------------------------------------------------------
function renderAudit(rows) {
  const body = document.getElementById('auditTable');
  body.innerHTML = rows.map((r) => `
    <tr>
      <td>${escapeHtml(r.created_at)}</td>
      <td>${escapeHtml(r.actor_username || '-')}</td>
      <td>${escapeHtml(r.action)}</td>
      <td>${escapeHtml(r.details || r.target || '-')}</td>
    </tr>
  `).join('');
}

// --- Section loader ---------------------------------------------------------
const sectionDefinitions = {
  players: { label: 'player accounts', endpoint: '/api/admin/players', key: 'players', render: renderPlayers },
  spins: { label: 'recent spins', endpoint: '/api/admin/spins?limit=200', key: 'spins', render: renderSpins },
  configs: { label: 'game configurations', endpoint: '/api/admin/configs', key: 'configs', render: renderConfigs },
  providers: { label: 'providers', endpoint: '/api/admin/providers', key: 'providers', render: renderProviders },
  audit: { label: 'audit log', endpoint: '/api/admin/audit?limit=200', key: 'audit', render: renderAudit }
};

const activeRequests = new Map();
let adminLoadPromise = null;
let adminSessionVerified = false;

function setSectionStatus(section, state, message) {
  const status = document.getElementById(`${section}Status`);
  const retryButton = document.querySelector(`[data-retry="${section}"]`);
  if (status) { status.dataset.state = state; status.textContent = message; }
  if (retryButton) retryButton.hidden = state !== 'error';
}

function cancelAdminRequests() {
  activeRequests.forEach((c) => c.abort());
  activeRequests.clear();
}
window.cancelAdminRequests = cancelAdminRequests;

async function loadSection(section) {
  if (activeRequests.has(section)) return;
  const def = sectionDefinitions[section];
  if (!def) return;
  const controller = new AbortController();
  activeRequests.set(section, controller);
  setSectionStatus(section, 'loading', `Loading ${def.label}...`);
  try {
    const data = await apiRequest(def.endpoint, { signal: controller.signal }, true);
    if (controller.signal.aborted) return;
    const items = Array.isArray(data[def.key]) ? data[def.key] : [];
    def.render(items);
    setSectionStatus(section, items.length ? 'success' : 'empty', items.length ? `Loaded ${items.length} ${def.label}.` : `No ${def.label} found.`);
  } catch (error) {
    if (controller.signal.aborted) return;
    if (error.status === 401 || error.status === 403) {
      setToken(''); setCurrentUser(null); window.location.replace('/login'); return;
    }
    setSectionStatus(section, 'error', error.message || `Could not load ${def.label}.`);
  } finally {
    if (activeRequests.get(section) === controller) activeRequests.delete(section);
  }
}

async function loadAdminDataOnce() {
  if (!getToken()) { window.location.replace('/login'); return; }
  Object.keys(sectionDefinitions).forEach((s) => setSectionStatus(s, 'loading', 'Verifying admin session...'));
  let user;
  try {
    user = await validateCurrentSession();
  } catch (error) {
    if (error.status === 401 || error.status === 404) {
      setToken(''); setCurrentUser(null); window.location.replace('/login'); return;
    }
    Object.keys(sectionDefinitions).forEach((s) => setSectionStatus(s, 'error', error.message || 'Could not verify session.'));
    return;
  }
  if (!user || !user.is_admin) { window.location.replace('/'); return; }
  adminSessionVerified = true;
  const label = document.getElementById('adminUserLabel');
  if (label) label.textContent = user.username;
  loadDashboard();
  Object.keys(sectionDefinitions).forEach((s) => void loadSection(s));
}

async function loadAdminData() {
  if (adminLoadPromise) return adminLoadPromise;
  adminLoadPromise = loadAdminDataOnce().finally(() => { adminLoadPromise = null; });
  return adminLoadPromise;
}

// --- Forms ------------------------------------------------------------------
function bindForms() {
  const addGame = document.getElementById('addGameForm');
  if (addGame) {
    addGame.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(addGame);
      const payload = {
        gameId: fd.get('game_id'),
        name: fd.get('name'),
        providerId: fd.get('provider_id') || 'local',
        rtp: fd.get('rtp'),
        minBet: fd.get('minBet'),
        maxBet: fd.get('maxBet'),
        accent: fd.get('accent')
      };
      try {
        await apiRequest('/api/admin/games', { method: 'POST', body: JSON.stringify(payload) }, true);
        addGame.reset();
        await loadSection('configs');
        await loadDashboard();
      } catch (err) { alert(err.message || 'Add game failed'); }
    });
  }
  const addProvider = document.getElementById('addProviderForm');
  if (addProvider) {
    addProvider.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(addProvider);
      const payload = {
        providerId: fd.get('provider_id'),
        name: fd.get('name'),
        type: fd.get('type'),
        launchUrl: fd.get('launch_url'),
        enabled: fd.get('enabled') === 'on'
      };
      try {
        await apiRequest('/api/admin/providers', { method: 'POST', body: JSON.stringify(payload) }, true);
        addProvider.reset();
        await loadSection('providers');
        await loadDashboard();
      } catch (err) { alert(err.message || 'Add provider failed'); }
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  setupTabs();
  document.getElementById('logoutBtn')?.addEventListener('click', logout);
  document.querySelectorAll('[data-retry]').forEach((button) => {
    button.addEventListener('click', () => {
      if (adminSessionVerified) void loadSection(button.dataset.retry);
      else void loadAdminData();
    });
  });
  bindForms();
  loadAdminData();
});
