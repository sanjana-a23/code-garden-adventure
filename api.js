(function () {
  const isHttp = location.protocol === 'http:' || location.protocol === 'https:';
  const KEY_MAP = {
    cga_ch: 'hero',
    cga_st: 'settings',
    cga_coins: 'coins',
    cga_lv: 'levels',
    cga_stk: 'stickers',
    cga_out: 'outputs'
  };

  let apiBase = isHttp ? '' : 'http://localhost:8080';
  let backendOnline = false;
  let syncTimer = null;
  let pendingState = {};

  async function tryFetch(url, opts) {
    try {
      const r = await fetch(url, Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts || {}));
      if (!r.ok) return null;
      return await r.json();
    } catch (e) {
      return null;
    }
  }

  async function ensureBase() {
    if (backendOnline) return apiBase;
    if (isHttp) {
      const h = await tryFetch('/api/health');
      if (h && h.ok) {
        apiBase = '';
        backendOnline = true;
        return apiBase;
      }
    }
    const fallbackBases = ['http://localhost:8080', 'http://127.0.0.1:8080'];
    for (let i = 0; i < fallbackBases.length; i++) {
      if (isHttp && location.origin === fallbackBases[i]) continue;
      const h = await tryFetch(fallbackBases[i] + '/api/health');
      if (h && h.ok) {
        apiBase = fallbackBases[i];
        backendOnline = true;
        return apiBase;
      }
    }
    return null;
  }

  async function req(url, opts) {
    if (!backendOnline) {
      const base = await ensureBase();
      if (base === null) return null;
    }
    return await tryFetch(apiBase + url, opts);
  }

  function flushState() {
    if (!Object.keys(pendingState).length) return;
    const payload = pendingState;
    pendingState = {};
    req('/api/state', { method: 'POST', body: JSON.stringify(payload) });
  }

  function queueStateSave(lsKey, val) {
    const field = KEY_MAP[lsKey];
    if (!field) return;
    pendingState[field] = val;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(flushState, 180);
  }

  function saveSession(val) {
    req('/api/state', { method: 'POST', body: JSON.stringify({ session: val }) });
  }

  async function getLeaderboard() {
    const res = await req('/api/leaderboard');
    if (res && res.ok && Array.isArray(res.leaderboard)) {
      try { localStorage.setItem('cga_lb', JSON.stringify(res.leaderboard)); } catch (e) {}
      return res.leaderboard;
    }
    return null;
  }

  async function postLeaderboard(entry) {
    const res = await req('/api/leaderboard', { method: 'POST', body: JSON.stringify(entry) });
    if (res && res.ok && Array.isArray(res.leaderboard)) {
      try { localStorage.setItem('cga_lb', JSON.stringify(res.leaderboard)); } catch (e) {}
    }
    return res;
  }

  async function clearLeaderboard() {
    const res = await req('/api/leaderboard', { method: 'DELETE' });
    if (res && res.ok) {
      try { localStorage.setItem('cga_lb', '[]'); } catch (e) {}
    }
    return res;
  }

  async function saveCode(code, title) {
    return await req('/api/codes', { method: 'POST', body: JSON.stringify({ code: code, title: title || '' }) });
  }

  async function listCodes() {
    const res = await req('/api/codes');
    return (res && res.ok && Array.isArray(res.codes)) ? res.codes : [];
  }

  async function saveOutput(code, output) {
    return await req('/api/output', { method: 'POST', body: JSON.stringify({ code: code, output: output }) });
  }

  async function analyzeCode(code) {
    return await req('/api/analyze', { method: 'POST', body: JSON.stringify({ code: code }) });
  }

  async function parsePdf(base64Data) {
    return await req('/api/parse-pdf', { method: 'POST', body: JSON.stringify({ data: base64Data }) });
  }

  async function hydrate() {
    const base = await ensureBase();
    if (base === null) return { online: false };
    const data = await tryFetch(apiBase + '/api/state');
    if (!data || !data.ok) return { online: false };
    const st = data.state || {};
    Object.keys(KEY_MAP).forEach(function (lsKey) {
      const field = KEY_MAP[lsKey];
      if (st[field] !== undefined && st[field] !== null) {
        try {
          const cur = localStorage.getItem(lsKey);
          const isEmptyObj = typeof st[field] === 'object' && !Array.isArray(st[field]) && Object.keys(st[field]).length === 0;
          if (!cur || !isEmptyObj) {
            localStorage.setItem(lsKey, JSON.stringify(st[field]));
          }
        } catch (e) {}
      }
    });
    if (Array.isArray(data.leaderboard)) {
      try {
        localStorage.setItem('cga_lb', JSON.stringify(data.leaderboard));
      } catch (e) {}
    }
    if (st.session) {
      try {
        if (!sessionStorage.getItem('cga')) {
          sessionStorage.setItem('cga', JSON.stringify(st.session));
        }
      } catch (e) {}
    }
    return {
      online: true,
      codes: data.codes || [],
      state: st,
      leaderboard: data.leaderboard || [],
      apiBase: apiBase
    };
  }

  window.CGA_API = {
    isHttp: isHttp,
    isOnline: function () { return backendOnline; },
    hydrate: hydrate,
    queueStateSave: queueStateSave,
    saveSession: saveSession,
    getLeaderboard: getLeaderboard,
    postLeaderboard: postLeaderboard,
    clearLeaderboard: clearLeaderboard,
    saveCode: saveCode,
    listCodes: listCodes,
    saveOutput: saveOutput,
    analyzeCode: analyzeCode,
    parsePdf: parsePdf
  };
})();
