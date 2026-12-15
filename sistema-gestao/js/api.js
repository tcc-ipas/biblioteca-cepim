(function () {
  const host = window.location.hostname === 'localhost' ? 'localhost' : '127.0.0.1';
  const isLocal =
  window.location.hostname === 'localhost' ||
  window.location.hostname === '127.0.0.1';

const API_BASE = isLocal
  ? `http://${window.location.hostname}:4000/api`
  : 'https://biblioteca-cepim.onrender.com/api';

const PORTAL_URL = isLocal
  ? `http://${window.location.hostname}:3001`
  : 'https://biblioteca-cepim-azure.vercel.app';

  let csrfTokenMem = null;

  async function ensureCsrfToken(forceRefresh = false) {
    if (csrfTokenMem && !forceRefresh) return csrfTokenMem;
    const res = await fetch(`${API_BASE}/auth/csrf-token`, {
      method: 'GET',
      credentials: 'include',
    });
    if (!res.ok) {
      throw new Error('Não foi possível obter token de segurança CSRF.');
    }
    const data = await res.json();
    csrfTokenMem = data.csrfToken;
    return csrfTokenMem;
  }

  async function request(path, options = {}, retryAuth = true) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = new Headers(options.headers || {});
    headers.set('X-Cepim-Portal', 'gestao');
    const isFormData = options.body instanceof FormData;

    if (!isFormData && options.body && !headers.has('Content-Type')) {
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
      body: isFormData ? options.body : options.body ? JSON.stringify(options.body) : undefined,
    });

    if (res.status === 401 && retryAuth && !path.startsWith('/auth/login') && !path.startsWith('/auth/refresh')) {
      try {
        const token = await ensureCsrfToken();
        const refreshRes = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'X-CSRF-Token': token, 'X-Cepim-Portal': 'gestao' },
        });
        if (refreshRes.ok) {
          return request(path, options, false);
        }
      } catch {
        // Ignora erro no refresh e prossegue para tratar 401
      }
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.erro || `Erro na comunicação (${res.status}).`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

 window.CepimApi = {
    API_BASE,
    PORTAL_URL,
    ensureCsrfToken,
    get: (path) => request(path, { method: 'GET' }),
    post: (path, body) => request(path, { method: 'POST', body }),
    put: (path, body) => request(path, { method: 'PUT', body }),
    patch: (path, body) => request(path, { method: 'PATCH', body }),
    del: (path) => request(path, { method: 'DELETE' }),
    upload: (path, formData) => request(path, { method: 'POST', body: formData }),
  };
})();
