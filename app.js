(function () {
  const API = window.APP_CONFIG.API_BASE.replace(/\/+$/, '');
  const $ = (id) => document.getElementById(id);
  const esc = window.escapeHtml;

  const store = {
    get(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* プライベートモード等 */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* noop */ } },
  };

  const MODEL_LABEL = { flash38: '✨ 3.8 Flash', flash36: '✨ 3.6 Flash', lite: 'Flash Lite', hydrogen: '🎯 Hydrogen' };

  const state = {
    token: store.get('fc_token'),
    user: null,
    sessions: [],
    currentId: null,
    messages: [],
    status: null,
    historyRounds: 10,
    sending: false,
    menuSessionId: null,
  };

  // ---------- API ----------
  async function api(path, { method = 'GET', body } = {}) {
    let res;
    try {
      res = await fetch(API + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(state.token ? { authorization: `Bearer ${state.token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw Object.assign(new Error('通信できませんでした。電波の良い所でもう一度お試しください。'), { status: 0 });
    }
    let data = null;
    try { data = await res.json(); } catch { /* noop */ }
    if (res.status === 401 && path !== '/api/login') {
      logout(true);
      throw Object.assign(new Error('ログインし直してください'), { status: 401 });
    }
    if (res.status === 403 && data?.error === 'must_change') showPwView();
    if (!res.ok) throw Object.assign(new Error(data?.message || `エラー（${res.status}）`), { status: res.status, data });
    return data;
  }

  // ---------- 汎用UI ----------
  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 2600);
  }

  // フォーム付きダイアログ。fields: [{name,label,value,multiline}]。OKで値オブジェクト、キャンセルで null
  function dialog({ title, message = '', fields = [], okText = 'OK', danger = false }) {
    return new Promise((resolve) => {
      $('modal-title').textContent = title;
      const body = $('modal-body');
      body.innerHTML = message ? `<p>${esc(message)}</p>` : '';
      for (const f of fields) {
        const label = document.createElement('label');
        label.textContent = f.label;
        const el = document.createElement(f.multiline ? 'textarea' : 'input');
        el.name = f.name;
        if (f.type) el.type = f.type;
        if (f.autocomplete) el.autocomplete = f.autocomplete;
        el.value = f.value || '';
        label.appendChild(el);
        body.appendChild(label);
      }
      const ok = $('modal-ok');
      ok.textContent = okText;
      ok.style.background = danger ? 'var(--danger)' : '';
      ok.style.borderColor = danger ? 'var(--danger)' : '';
      $('modal').hidden = false;
      (body.querySelector('input,textarea') || ok).focus();
      const done = (val) => {
        $('modal').hidden = true;
        ok.onclick = null;
        $('modal-cancel').onclick = null;
        $('modal').onkeydown = null;
        resolve(val);
      };
      ok.onclick = () => {
        const v = {};
        body.querySelectorAll('input,textarea').forEach((el) => (v[el.name] = el.value));
        done(v);
      };
      $('modal-cancel').onclick = () => done(null);
      $('modal').onkeydown = (e) => {
        if (e.key === 'Escape') done(null);
        if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !e.isComposing) ok.click();
      };
    });
  }

  // ---------- ログイン ----------
  function showLogin() {
    $('app-view').hidden = true;
    $('pw-view').hidden = true;
    $('login-view').hidden = false;
    $('login-name').value = store.get('fc_login', '');
    ($('login-name').value ? $('login-pass') : $('login-name')).focus();
  }

  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('login-error').textContent = '';
    const loginId = $('login-name').value.trim();
    const pass = $('login-pass').value;
    try {
      const r = await api('/api/login', { method: 'POST', body: { loginId, passphrase: pass } });
      state.token = r.token;
      store.set('fc_token', r.token);
      store.set('fc_login', loginId);
      $('login-pass').value = '';
      if (r.user.mustChange) {
        showPwView();
        $('pw-current').value = pass; // 直前に入力した初期合言葉
        $('pw-next').focus();
        return;
      }
      await startApp();
    } catch (err) {
      $('login-error').textContent = err.message;
    }
  });

  function logout(expired) {
    state.token = null;
    store.del('fc_token');
    state.sessions = [];
    state.messages = [];
    state.currentId = null;
    showLogin();
    if (expired) $('login-error').textContent = 'ログインの期限が切れました。もう一度ログインしてください。';
  }
  $('logout').addEventListener('click', () => logout(false));
  $('pw-logout').addEventListener('click', () => logout(false));

  // ---------- 合言葉の変更 ----------
  function showPwView() {
    $('login-view').hidden = true;
    $('app-view').hidden = true;
    $('pw-view').hidden = false;
    $('pw-error').textContent = '';
  }

  async function changePassword(current, next, next2) {
    if (next !== next2) throw new Error('新しい合言葉が確認用と一致しません');
    if ([...next].length < 10) throw new Error('新しい合言葉は10文字以上にしてください');
    const r = await api('/api/password', { method: 'POST', body: { current, next } });
    state.token = r.token; // 合言葉を変えると以前のログインは無効になるので受け取り直す
    store.set('fc_token', r.token);
  }

  $('pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('pw-error').textContent = '';
    try {
      await changePassword($('pw-current').value, $('pw-next').value, $('pw-next2').value);
      ['pw-current', 'pw-next', 'pw-next2'].forEach((id) => ($(id).value = ''));
      $('pw-view').hidden = true;
      await startApp();
      toast('合言葉を設定しました');
    } catch (err) {
      $('pw-error').textContent = err.message;
    }
  });

  $('change-pw').addEventListener('click', async () => {
    const pw = (name, label, autocomplete) => ({ name, label, type: 'password', autocomplete });
    const v = await dialog({
      title: '🔑 合言葉の変更',
      message: '変更すると、他の端末でのログインは解除されます。',
      fields: [
        pw('current', '今の合言葉', 'current-password'),
        pw('next', '新しい合言葉（10文字以上）', 'new-password'),
        pw('next2', '新しい合言葉（確認）', 'new-password'),
      ],
      okText: '変更',
    });
    if (!v) return;
    try {
      await changePassword(v.current, v.next, v.next2);
      toast('合言葉を変更しました');
    } catch (err) {
      toast(err.message);
    }
  });

  async function startApp() {
    const me = await api('/api/me');
    if (me.user.mustChange) {
      showPwView();
      return;
    }
    state.user = me.user;
    state.status = me.status;
    state.historyRounds = me.historyRounds || 10;
    $('me-name').textContent = `👤 ${me.user.name}`;
    $('login-view').hidden = true;
    $('pw-view').hidden = true;
    $('app-view').hidden = false;
    $('opt-hp').checked = store.get('fc_hp') === '1';
    $('opt-web').checked = store.get('fc_web') === '1';
    await loadSessions();
    newChat();
    renderStatus();
  }

  // ---------- セッション一覧 ----------
  async function loadSessions() {
    const r = await api('/api/sessions');
    state.sessions = r.sessions;
    renderSessions();
  }

  function renderSessions() {
    const list = $('session-list');
    list.innerHTML = '';
    if (!state.sessions.length) {
      list.innerHTML = '<div class="session-empty">まだ会話はありません</div>';
      return;
    }
    const pinned = state.sessions.filter((s) => s.pinned);
    const others = state.sessions.filter((s) => !s.pinned);
    const group = (label, items) => {
      if (!items.length) return;
      const g = document.createElement('div');
      g.className = 'session-group';
      g.textContent = label;
      list.appendChild(g);
      for (const s of items) list.appendChild(sessionButton(s));
    };
    if (pinned.length) {
      group('📌 ピン留め', pinned);
      group('最近', others);
    } else {
      for (const s of others) list.appendChild(sessionButton(s));
    }
  }

  function sessionButton(s) {
    const b = document.createElement('button');
    b.className = 'session-item' + (s.id === state.currentId ? ' active' : '');
    b.dataset.id = s.id;
    b.innerHTML = `${s.pinned ? '<span aria-label="ピン留め">📌</span>' : ''}<span class="t">${esc(s.title)}</span>`;
    b.title = s.title;

    // 長押し（スマホ）でメニュー
    let timer = null;
    let longPressed = false;
    let start = null;
    b.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      longPressed = false;
      start = { x: e.clientX, y: e.clientY };
      timer = setTimeout(() => {
        longPressed = true;
        openMenu(s.id, start.x, start.y);
      }, 550);
    });
    const cancel = () => clearTimeout(timer);
    b.addEventListener('pointerup', cancel);
    b.addEventListener('pointercancel', cancel);
    b.addEventListener('pointerleave', cancel);
    b.addEventListener('pointermove', (e) => {
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancel();
    });
    b.addEventListener('click', (e) => {
      if (longPressed) { e.preventDefault(); longPressed = false; return; }
      openSession(s.id);
    });
    // 右クリック（PC）でメニュー
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      clearTimeout(timer);
      openMenu(s.id, e.clientX, e.clientY);
    });
    return b;
  }

  function openMenu(id, x, y) {
    const s = state.sessions.find((v) => v.id === id);
    if (!s) return;
    state.menuSessionId = id;
    const menu = $('ctx-menu');
    menu.querySelector('[data-act="pin"]').textContent = s.pinned ? '📌 ピン留めを外す' : '📌 ピン留め';
    menu.hidden = false;
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
  }
  function closeMenu() {
    $('ctx-menu').hidden = true;
  }
  document.addEventListener('pointerdown', (e) => {
    if (!$('ctx-menu').hidden && !$('ctx-menu').contains(e.target)) closeMenu();
  });
  document.addEventListener('keydown', (e) => e.key === 'Escape' && closeMenu());

  $('ctx-menu').addEventListener('click', async (e) => {
    const act = e.target.closest('button')?.dataset.act;
    const id = state.menuSessionId;
    const s = state.sessions.find((v) => v.id === id);
    closeMenu();
    if (!act || !s) return;
    try {
      if (act === 'rename') {
        const v = await dialog({ title: '会話の名前を変更', fields: [{ name: 'title', label: '名前', value: s.title }], okText: '変更' });
        if (!v || !v.title.trim()) return;
        await api(`/api/sessions/${id}`, { method: 'PATCH', body: { title: v.title.trim() } });
        s.title = v.title.trim().slice(0, 60);
        if (id === state.currentId) $('chat-title').textContent = s.title;
      } else if (act === 'pin') {
        await api(`/api/sessions/${id}`, { method: 'PATCH', body: { pinned: !s.pinned } });
        s.pinned = s.pinned ? 0 : 1;
        toast(s.pinned ? 'ピン留めしました' : 'ピン留めを外しました');
      } else if (act === 'delete') {
        const v = await dialog({
          title: '会話を削除',
          message: `「${s.title}」を削除します。元に戻せません。`,
          okText: '削除',
          danger: true,
        });
        if (!v) return;
        await api(`/api/sessions/${id}`, { method: 'DELETE' });
        state.sessions = state.sessions.filter((v2) => v2.id !== id);
        if (id === state.currentId) newChat();
        toast('削除しました');
      }
      sortSessions();
      renderSessions();
    } catch (err) {
      toast(err.message);
    }
  });

  function sortSessions() {
    state.sessions.sort((a, b) => b.pinned - a.pinned || b.updated_at - a.updated_at);
  }

  // ---------- サイドバー開閉 ----------
  const mobile = () => matchMedia('(max-width: 767px)').matches;
  function setSidebar(open) {
    const app = $('app-view');
    if (mobile()) {
      app.classList.toggle('sidebar-open', open);
      $('scrim').hidden = !open;
    } else {
      app.classList.toggle('sidebar-collapsed', !open);
    }
    $('menu-btn').setAttribute('aria-expanded', String(open));
  }
  const sidebarOpen = () =>
    mobile() ? $('app-view').classList.contains('sidebar-open') : !$('app-view').classList.contains('sidebar-collapsed');
  $('menu-btn').addEventListener('click', () => setSidebar(!sidebarOpen()));
  $('scrim').addEventListener('click', () => setSidebar(false));

  // ---------- 会話表示 ----------
  function newChat() {
    state.currentId = null;
    state.messages = [];
    $('chat-title').textContent = '新しい会話';
    renderMessages();
    renderSessions();
    if (mobile()) setSidebar(false);
    if (!mobile()) $('input').focus();
  }
  $('new-chat').addEventListener('click', newChat);
  $('long-new').addEventListener('click', newChat);

  async function openSession(id) {
    if (state.sending) return;
    state.currentId = id;
    const s = state.sessions.find((v) => v.id === id);
    $('chat-title').textContent = s ? s.title : '';
    renderSessions();
    if (mobile()) setSidebar(false);
    $('messages').innerHTML = '<div class="welcome thinking">読み込み中</div>';
    try {
      const r = await api(`/api/sessions/${id}/messages`);
      if (state.currentId !== id) return;
      state.messages = r.messages;
      renderMessages();
    } catch (err) {
      $('messages').innerHTML = `<div class="msg"><div class="msg-error">${esc(err.message)}</div></div>`;
    }
  }

  function renderMessages() {
    const box = $('messages');
    box.innerHTML = '';
    if (!state.messages.length) {
      box.innerHTML = `
        <div class="welcome">
          <h3>何を調べますか？</h3>
          <p>🎯高精度：むずかしい質問向け（1日の回数が少なめ）<br>🔍Web検索：最新の情報が必要なとき</p>
          <p>回答の 💡 を押すと要点を共有メモに保存でき、次からの質問で参考にします。</p>
        </div>`;
    }
    for (const m of state.messages) box.appendChild(messageEl(m));
    updateLongBanner();
    box.scrollTop = box.scrollHeight;
  }

  function messageEl(m) {
    const wrap = document.createElement('div');
    wrap.className = `msg ${m.role}`;
    wrap.dataset.id = m.id;
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    if (m.role === 'user') {
      bubble.textContent = m.content;
      wrap.appendChild(bubble);
      return wrap;
    }
    bubble.innerHTML = window.renderMarkdown(m.content);
    wrap.appendChild(bubble);
    const meta = m.meta || {};
    const mm = document.createElement('div');
    mm.className = 'msg-meta';
    for (const n of meta.notices || []) {
      const d = document.createElement('div');
      d.className = 'msg-notice';
      d.textContent = `ℹ ${n}`;
      mm.appendChild(d);
    }
    if (meta.sources?.length) {
      const d = document.createElement('div');
      d.className = 'msg-sources-wrap';
      d.innerHTML =
        `<div>🔗 参照URL${meta.searchQuery ? `（検索語：${esc(meta.searchQuery)}）` : ''}</div>` +
        '<ol class="msg-sources">' +
        meta.sources
          .filter((s) => /^https?:\/\//.test(s.url))
          .map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title || s.url)}</a></li>`)
          .join('') +
        '</ol>';
      mm.appendChild(d);
    }
    if (meta.notes?.length) {
      const d = document.createElement('div');
      d.className = 'msg-notes';
      d.textContent = `📎 共有メモを参照：${meta.notes.map((n) => n.title).join('、')}`;
      mm.appendChild(d);
    }
    const actions = document.createElement('div');
    actions.className = 'msg-actions';
    const badge = document.createElement('span');
    badge.className = 'badge' + (meta.model === 'hydrogen' ? ' hp' : '');
    badge.textContent = MODEL_LABEL[meta.model] || 'Flash Lite';
    actions.appendChild(badge);
    if (m.id) {
      const save = document.createElement('button');
      save.className = 'ghost small note-btn';
      save.textContent = '💡 メモに保存';
      save.addEventListener('click', () => saveNote(m, save));
      actions.appendChild(save);
      const copy = document.createElement('button');
      copy.className = 'ghost small';
      copy.textContent = '📋 コピー';
      copy.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(m.content); toast('コピーしました'); } catch { toast('コピーできませんでした'); }
      });
      actions.appendChild(copy);
    }
    mm.appendChild(actions);
    wrap.appendChild(mm);
    return wrap;
  }

  function updateLongBanner() {
    const rounds = state.messages.filter((m) => m.role === 'user').length;
    $('long-banner').hidden = rounds < state.historyRounds;
  }

  // ---------- 送信 ----------
  const input = $('input');
  function autosize() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight + 2, innerHeight * 0.4)}px`;
  }
  input.addEventListener('input', autosize);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) {
      e.preventDefault();
      $('composer').requestSubmit();
    }
  });
  $('opt-hp').addEventListener('change', (e) => { store.set('fc_hp', e.target.checked ? '1' : '0'); renderStatus(); });
  $('opt-web').addEventListener('change', (e) => { store.set('fc_web', e.target.checked ? '1' : '0'); renderStatus(); });

  $('composer').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || state.sending) return;
    if (state.status && state.status.normal.remaining <= 0 && !($('opt-hp').checked && state.status.hydrogen.remaining > 0)) {
      renderStatus();
      return;
    }
    state.sending = true;
    $('send').disabled = true;
    const sessionIdAtSend = state.currentId;

    if (!state.messages.length) $('messages').innerHTML = '';
    const userEl = messageEl({ role: 'user', content: text });
    const pending = document.createElement('div');
    pending.className = 'msg model';
    pending.innerHTML = `<div class="bubble thinking">${$('opt-web').checked ? 'Webを調べて、じっくり考え中' : 'じっくり考え中'}</div>`;
    $('messages').append(userEl, pending);
    $('messages').scrollTop = $('messages').scrollHeight;
    input.value = '';
    autosize();

    try {
      const r = await api('/api/chat', {
        method: 'POST',
        body: {
          sessionId: sessionIdAtSend,
          message: text,
          highPrecision: $('opt-hp').checked,
          webSearch: $('opt-web').checked,
        },
      });
      state.status = r.status;
      const idx = state.sessions.findIndex((s) => s.id === r.session.id);
      if (idx >= 0) state.sessions[idx] = r.session;
      else state.sessions.unshift(r.session);
      sortSessions();
      if (state.currentId === sessionIdAtSend) {
        state.currentId = r.session.id;
        state.messages.push(r.userMessage, r.reply);
        $('chat-title').textContent = r.session.title;
        userEl.dataset.id = r.userMessage.id;
        pending.replaceWith(messageEl(r.reply));
        updateLongBanner();
      }
      renderSessions();
    } catch (err) {
      pending.innerHTML = `<div class="msg-error">${esc(err.message)}</div>`;
      if (!input.value) { input.value = text; autosize(); }
      if (err.data?.error === 'limit') refreshStatus();
    } finally {
      state.sending = false;
      $('send').disabled = false;
      renderStatus();
    }
  });

  // ---------- 💡 共有メモ ----------
  async function saveNote(m, btn) {
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = '💡 要約中…';
    try {
      const d = await api('/api/notes/draft', { method: 'POST', body: { messageId: m.id } });
      state.status = d.status;
      renderStatus();
      const v = await dialog({
        title: '💡 共有メモに保存',
        message: 'この内容は、あなたの別の会話で関係のある質問をしたときに参考にされます。必要なら直してから保存してください。',
        fields: [
          { name: 'title', label: 'タイトル', value: d.title },
          { name: 'content', label: '内容', value: d.content, multiline: true },
        ],
        okText: '保存',
      });
      if (!v) return;
      await api('/api/notes', { method: 'POST', body: { title: v.title, content: v.content, sourceMessageId: m.id } });
      toast('共有メモに保存しました');
      btn.textContent = '💡 保存済み';
      return;
    } catch (err) {
      toast(err.message);
    } finally {
      btn.disabled = false;
      if (btn.textContent === '💡 要約中…') btn.textContent = label;
    }
  }

  // ---------- 残り回数・上限表示 ----------
  async function refreshStatus() {
    try {
      state.status = (await api('/api/me')).status;
      renderStatus();
    } catch { /* noop */ }
  }

  function renderStatus() {
    const s = state.status;
    if (!s) return;
    $('usage-line').textContent =
      `今日の残り 通常${s.normal.remaining}${s.smart.limit ? `（うち✨${s.smart.remaining}）` : ''}・高精度${s.hydrogen.remaining}・検索${s.search.remaining}（家族で共有）／17時リセット`;
    $('usage-line').title = `${s.resetText}にリセットされます`;
    const banner = $('limit-banner');
    const hp = $('opt-hp').checked;
    const web = $('opt-web').checked;
    const msgs = [];
    const blocked = s.normal.remaining <= 0 && !(hp && s.hydrogen.remaining > 0);
    if (blocked) msgs.push(`🚫 今日の利用上限に達しました。${s.resetText}にリセットされます。`);
    else {
      if (hp && s.hydrogen.remaining <= 0) msgs.push(`🎯 高精度モードは今日の上限に達しました（${s.resetText}にリセット）。通常モデルで回答します。`);
      if (web && s.search.remaining <= 0) msgs.push(`🔍 Web検索は今日の上限に達しました（${s.resetText}にリセット）。検索なしで回答します。`);
    }
    banner.textContent = msgs.join('\n');
    banner.style.whiteSpace = 'pre-line';
    banner.hidden = !msgs.length;
    banner.classList.toggle('danger', blocked);
    $('send').disabled = state.sending || blocked;
  }

  // ---------- 起動 ----------
  if ('serviceWorker' in navigator) {
    addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  if (mobile()) {
    setSidebar(false);
    input.placeholder = '調べたいことを入力';
  }
  if (state.token) {
    startApp().catch((err) => {
      if (err.status !== 401) {
        showLogin();
        $('login-error').textContent = err.message;
      }
    });
  } else {
    showLogin();
  }
})();
