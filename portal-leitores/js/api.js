(function () {
  const isLocal =
  window.location.hostname === 'localhost' ||
  window.location.hostname === '127.0.0.1';

const API_BASE = isLocal
  ? `http://${window.location.hostname}:4000/api`
  : 'https://biblioteca-cepim.onrender.com/api';

const GESTAO_URL = isLocal
  ? `http://${window.location.hostname}:3002`
  : 'https://portal-leitores.vercel.app/.vercel.app';

  let csrfTokenMem = null;

  async function ensureCsrfToken(forceRefresh = false) {
    if (csrfTokenMem && !forceRefresh) return csrfTokenMem;
    const res = await fetch(`${API_BASE}/auth/csrf-token`, {
      method: 'GET',
      credentials: 'include',
    });
    if (!res.ok) {
      throw new Error('Não foi possível validar a sessão de segurança.');
    }
    const data = await res.json();
    csrfTokenMem = data.csrfToken;
    return csrfTokenMem;
  }

  async function request(path, options = {}, retryAuth = true) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = new Headers(options.headers || {});
    headers.set('X-Cepim-Portal', 'leitores');
    if (options.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      const token = await ensureCsrfToken();
      headers.set('X-CSRF-Token', token);
    }

    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      credentials: 'include',
      body: options.body ? JSON.stringify(options.body) : undefined,
    });

    if (res.status === 401 && retryAuth && !path.startsWith('/auth/login') && !path.startsWith('/auth/refresh')) {
      try {
        const token = await ensureCsrfToken();
        const refreshRes = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'X-CSRF-Token': token, 'X-Cepim-Portal': 'leitores' },
        });
        if (refreshRes.ok) {
          return request(path, options, false);
        }
      } catch {
        // Ignora erro e propaga 401
      }
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.erro || `Erro (${res.status}).`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  window.PortalApi = {
    API_BASE,
    ensureCsrfToken,
    get: (path) => request(path, { method: 'GET' }),
    post: (path, body) => request(path, { method: 'POST', body }),
    del: (path) => request(path, { method: 'DELETE' }),
  };
})();
