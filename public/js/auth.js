const STORAGE_KEY = 'neon-slots-user';
const TOKEN_KEY = 'neon-slots-token';

function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

function setToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

function getCurrentUser() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;

  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function setCurrentUser(user) {
  if (user) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
  } else {
    localStorage.removeItem(STORAGE_KEY);
  }
}

async function apiRequest(path, options = {}, tokenRequired = false) {
  const { timeoutMs = 10000, signal: callerSignal, ...fetchOptions } = options;
  const headers = { 'Content-Type': 'application/json', ...(fetchOptions.headers || {}) };
  const token = getToken();

  if (tokenRequired || token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const abortFromCaller = () => controller.abort();

  if (callerSignal) {
    if (callerSignal.aborted) {
      abortFromCaller();
    } else {
      callerSignal.addEventListener('abort', abortFromCaller, { once: true });
    }
  }

  try {
    const response = await fetch(path, {
      ...fetchOptions,
      headers,
      cache: 'no-store',
      signal: controller.signal
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || 'Request failed');
      error.status = response.status;
      throw error;
    }

    return data;
  } catch (error) {
    if (timedOut) {
      throw new Error('Request timed out. Please try again.');
    }
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
    callerSignal?.removeEventListener('abort', abortFromCaller);
  }
}

async function validateCurrentSession() {
  if (!getToken()) return null;

  const { user } = await apiRequest('/api/me', {}, true);
  if (user) setCurrentUser(user);
  return user || null;
}

function logout() {
  window.cancelAdminRequests?.();
  setToken('');
  setCurrentUser(null);
  window.location.href = '/';
}

function requireAuth() {
  const token = getToken();
  const user = getCurrentUser();
  if (!token || !user) {
    window.location.href = '/login';
    return false;
  }
  return true;
}

function showMessage(element, text, isError = false) {
  if (!element) return;
  element.textContent = text;
  element.style.color = isError ? '#ff4d6d' : '#9dff00';
}

// Register the service worker from an external file so CSP (script-src 'self') stays strict.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

function renderAuthState() {
  const user = getCurrentUser();
  const loginBtn = document.getElementById('navLogin');
  const registerBtn = document.getElementById('navRegister');

  if (loginBtn && registerBtn) {
    if (user) {
      loginBtn.textContent = 'Account';
      registerBtn.textContent = 'Play';
      registerBtn.onclick = () => (window.location.href = '/play');
      loginBtn.onclick = () => (window.location.href = '/play');
    } else {
      loginBtn.textContent = 'Login';
      registerBtn.textContent = 'Register';
      registerBtn.onclick = () => (window.location.href = '/login?mode=register');
      loginBtn.onclick = () => (window.location.href = '/login');
    }
  }
}

function bindLoginForm() {
  const form = document.getElementById('loginForm');
  const usernameInput = document.getElementById('loginUsername');
  const passwordInput = document.getElementById('loginPassword');
  const authMessage = document.getElementById('authMessage');
  const registerMode = new URLSearchParams(window.location.search).get('mode') === 'register';
  const ageVerified = document.getElementById('ageVerified');

  if (!form || !usernameInput || !passwordInput) return;

  document.getElementById('authSubtitle').textContent = registerMode ? 'Create your virtual-currency account' : 'Sign in to your account';
  document.getElementById('authSubmit').textContent = registerMode ? 'Create account' : 'Login';
  document.getElementById('ageVerifiedRow').hidden = !registerMode;
  const totpRow = document.getElementById('totpRow');
  if (totpRow) totpRow.hidden = registerMode;
  document.getElementById('authSwitchLabel').textContent = registerMode ? 'Already have an account?' : 'New here?';
  const switchLink = document.getElementById('authSwitchLink');
  switchLink.textContent = registerMode ? 'Login' : 'Register';
  switchLink.href = registerMode ? '/login' : '/login?mode=register';

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const username = (usernameInput.value || '').trim();
    const password = passwordInput.value || '';
    const totpCode = (document.getElementById('totpCode')?.value || '').trim();

    if (!username || !password) {
      showMessage(authMessage, 'Please enter both username and password.', true);
      return;
    }

    try {
      if (registerMode && !ageVerified.checked) {
        showMessage(authMessage, 'Please confirm that you are 18 or older.', true);
        return;
      }

      const data = await apiRequest(registerMode ? '/api/register' : '/api/login', {
        method: 'POST',
        body: JSON.stringify(registerMode ? { username, password, ageVerified: true } : { username, password, totpCode })
      });

      setToken(data.token);
      setCurrentUser(data.user);
      if (registerMode) {
        sessionStorage.setItem('neon-slots-age-confirmed', 'true');
      }
      showMessage(authMessage, `${registerMode ? 'Account created' : 'Login successful'}. Redirecting...`);

      if (data.user && data.user.is_admin) {
        window.location.href = '/admin';
      } else if (registerMode && !sessionStorage.getItem('selectedGameId')) {
        window.location.replace('/');
      } else {
        window.location.href = '/play';
      }
    } catch (error) {
      showMessage(authMessage, error.message || 'Login failed.', true);
      form.reset();
    }
  });
}

window.addEventListener('DOMContentLoaded', async () => {
  renderAuthState();
  bindLoginForm();

  if (window.location.pathname !== '/login' || !getToken()) return;

  try {
    const user = await validateCurrentSession();
    if (user) {
      window.location.replace(user.is_admin ? '/admin' : '/play');
    }
  } catch (error) {
    if (error.status === 401 || error.status === 404) {
      setToken('');
      setCurrentUser(null);
      return;
    }
    showMessage(
      document.getElementById('authMessage'),
      error.message || 'Could not verify the saved session. Please try again.',
      true
    );
  }
});
