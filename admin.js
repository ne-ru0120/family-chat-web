(function () {
  const API = window.APP_CONFIG.API_BASE.replace(/\/+$/, '');
  const $ = (id) => document.getElementById(id);
  const esc = window.escapeHtml;
  const KINDS = ['flash38', 'flash36', 'lite', 'hydrogen', 'search'];
  const MODEL_LABEL = { flash38: '3.8 Flash', flash36: '3.6 Flash', lite: 'Flash Lite', hydrogen: 'Hydrogen' };

  const ss = {
    get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* noop */ } },
    del(k) { try { sessionStorage.removeItem(k); } catch { /* noop */ } },
  };
  let token = ss.get('fc_admin');
  let overview = null;
  let tab = 'overview';
  const sel = { chatUser: null, chatSession: null, noteUser: null };

  async function api(path, { method = 'GET', body } = {}) {
    const res = await fetch(API + path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data = null;
    try { data = await res.json(); } catch { /* noop */ }
    if (res.status === 401 && path !== '/api/admin/login') {
      logout();
      throw new Error('ログインし直してください');
    }
    if (!res.ok) throw new Error(data?.message || `エラー（${res.status}）`);
    return data;
  }

  let tt;
  function toast(msg) {
    $('toast').textContent = msg;
    $('toast').hidden = false;
    clearTimeout(tt);
    tt = setTimeout(() => ($('toast').hidden = true), 2600);
  }
  const fmt = (t) => new Date(t).toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' });
  const userName = (id) => overview?.users.find((u) => u.id === id)?.name || `#${id}`;

  // ---------- ログイン ----------
  $('a-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('a-login-error').textContent = '';
    try {
      token = (await api('/api/admin/login', { method: 'POST', body: { password: $('a-pass').value } })).token;
      ss.set('fc_admin', token);
      $('a-pass').value = '';
      await start();
    } catch (err) {
      $('a-login-error').textContent = err.message;
    }
  });
  function logout() {
    token = null;
    ss.del('fc_admin');
    $('a-app').hidden = true;
    $('a-login').hidden = false;
  }
  $('a-logout').addEventListener('click', logout);

  async function start() {
    overview = await api('/api/admin/overview');
    $('a-login').hidden = true;
    $('a-app').hidden = false;
    render();
  }

  document.querySelectorAll('[data-tab]').forEach((b) =>
    b.addEventListener('click', async () => {
      tab = b.dataset.tab;
      document.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
      try { overview = await api('/api/admin/overview'); } catch (err) { toast(err.message); }
      render();
    }),
  );

  function render() {
    ({ overview: renderOverview, users: renderUsers, chats: renderChats, notes: renderNotes, settings: renderSettings })[tab]();
  }

  // ---------- 利用状況 ----------
  function renderOverview() {
    const o = overview;
    const count = (rows, uid, kind) => rows.find((r) => r.user_id === uid && r.kind === kind)?.count || 0;
    const users = o.users;
    const rowsFor = (rows) =>
      users
        .map(
          (u) => `<tr><td>${esc(u.name)}${u.active ? '' : '（停止中）'}</td>` +
            KINDS.map((k) => `<td>${count(rows, u.id, k)}</td>`).join('') + '</tr>',
        )
        .join('') +
      `<tr><th>家族合計</th>${KINDS.map((k) => `<th>${count(rows, 0, k)}</th>`).join('')}</tr>`;
    $('a-panel').innerHTML = `
      <h2>今日（${esc(o.day)}・日本時間17時区切り）</h2>
      <div class="grid2">
        ${['flash38', 'flash36']
          .map(
            (k) => `<div class="stat"><div class="v">${count(o.today, 0, k)} / ${o.hardCap[`${k}_day_total`]}</div><div class="l">通常 ${MODEL_LABEL[k]}（全体上限／無料枠20）${
              count(o.today, 0, `${k}:full`) ? '<br><span class="ng">Google側の無料枠切れのため今日は停止中</span>' : ''
            }</div></div>`,
          )
          .join('')}
        <div class="stat"><div class="v">${count(o.today, 0, 'lite')} / ${o.hardCap.lite_day_total}</div><div class="l">通常 Flash Lite（全体上限／無料枠500）</div></div>
        <div class="stat"><div class="v">${count(o.today, 0, 'hydrogen')} / ${o.hardCap.hydrogen_day_total}</div><div class="l">高精度 Hydrogen（全体上限／無料枠20）</div></div>
        <div class="stat"><div class="v">${count(o.today, 0, 'search')} / ${Math.min(o.limits.search_per_day, o.hardCap.search_day_total)}</div><div class="l">Web検索（今日の上限）</div></div>
        <div class="stat"><div class="v">約 ${o.tavily.remainingEstimate}</div><div class="l">Tavily 残りクレジットの目安（${esc(o.tavily.month)}：使用 ${o.tavily.used}／月1,000）</div></div>
      </div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>今日</th><th>3.8 Flash</th><th>3.6 Flash</th><th>Flash Lite</th><th>高精度</th><th>検索</th></tr></thead><tbody>${rowsFor(o.today)}</tbody></table></div>
      <h2>今月（${esc(o.month)}）</h2>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>今月</th><th>3.8 Flash</th><th>3.6 Flash</th><th>Flash Lite</th><th>高精度</th><th>検索</th></tr></thead><tbody>${rowsFor(o.monthUsage)}</tbody></table></div>
      <p class="hint">Tavily の残りは、この仕組みで数えた回数からの目安です。正確な残量は Tavily の管理画面で確認してください。</p>
      <h2>モデル接続確認</h2>
      <p class="hint">使用モデル：${Object.values(o.models).map(esc).join(' ／ ')}（モデル情報の取得のみで、回数は消費しません）</p>
      <div><button id="check-models">確認する</button></div>
      <div id="check-result"></div>`;
    $('check-models').onclick = async () => {
      $('check-result').textContent = '確認中…';
      try {
        const r = await api('/api/admin/check-models', { method: 'POST' });
        $('check-result').innerHTML = Object.values(r)
          .map((x) => `<div class="${x.ok ? 'ok' : 'ng'}">${x.ok ? '✅' : '❌'} ${esc(x.model)}：${esc(String(x.message || x.status))}</div>`)
          .join('');
      } catch (err) {
        $('check-result').textContent = err.message;
      }
    };
  }

  // ---------- ユーザー ----------
  const rand = (n, chars) => Array.from(crypto.getRandomValues(new Uint32Array(n)), (x) => chars[x % chars.length]).join('');
  const WORDS = ['sora', 'umi', 'hana', 'kaze', 'mori', 'yuki', 'hoshi', 'tsuki', 'kumo', 'niji', 'sakura', 'momiji'];
  const genLoginId = () => `${WORDS[crypto.getRandomValues(new Uint32Array(1))[0] % WORDS.length]}-${rand(4, '0123456789')}`;
  const PASS_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789'; // 見間違えやすい l,i,o,0,1 を除く
  const genInitialPass = () => `${rand(4, PASS_CHARS)}-${rand(4, PASS_CHARS)}-${rand(4, PASS_CHARS)}`;

  function credentialBox(title, loginId, pass) {
    return `<div class="amsg" id="cred-box"><strong>${esc(title)}</strong>
      <p class="hint">次の2つを本人に直接伝えてください（この画面を閉じると初期合言葉は二度と表示されません）。
      本人が初めてログインすると、自分だけの合言葉（10文字以上）に変更する画面が出ます。</p>
      <div>ログインID：<code id="cred-id">${esc(loginId)}</code></div>
      <div>初期合言葉：<code id="cred-pass">${esc(pass)}</code></div></div>`;
  }

  function renderUsers(notice = '') {
    $('a-panel').innerHTML = `
      ${notice}
      <h2>ユーザー</h2>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>表示名</th><th>ログインID</th><th>状態</th><th>登録日</th><th></th></tr></thead><tbody>
        ${overview.users
          .map(
            (u) => `<tr data-id="${u.id}"><td>${esc(u.name)}</td>
            <td><code>${esc(u.login_id)}</code>${u.login_id === u.name ? '<br><small class="ng">⚠ 表示名と同じで推測されやすいので変更をおすすめします</small>' : ''}</td>
            <td>${u.active ? (u.must_change ? '初回の合言葉設定待ち' : '利用中') : '<span class="ng">停止中</span>'}</td>
            <td>${fmt(u.created_at)}</td>
            <td><button class="small" data-act="toggle">${u.active ? '停止' : '再開'}</button>
                <button class="small" data-act="reset">合言葉リセット</button>
                <button class="small" data-act="loginid">ID変更</button></td></tr>`,
          )
          .join('') || '<tr><td colspan="5">まだいません</td></tr>'}
      </tbody></table></div>
      <h2>ユーザーを追加</h2>
      <form id="add-user" class="row">
        <label>表示名（画面に出る名前）<input name="name" required maxlength="20" placeholder="例：自分"></label>
        <label>ログインID（英数字4〜32文字）<input name="loginId" required minlength="4" maxlength="32" autocapitalize="off" spellcheck="false"></label>
        <label>初期合言葉（8文字以上）<input name="passphrase" required minlength="8" autocapitalize="off" spellcheck="false"></label>
        <button type="button" id="gen-cred">🎲 IDと初期合言葉を作る</button>
        <button class="primary" type="submit">追加</button>
      </form>
      <p class="hint">ログインIDは推測されにくいものにしてください（表示名と同じにしない）。合言葉は本人が初回ログイン時に変更するので、管理担当は知らないままになります。
      家族には「会話と共有メモは管理ページで見られる」ことを事前に伝えておきましょう。</p>`;
    $('gen-cred').onclick = () => {
      $('add-user').loginId.value = genLoginId();
      $('add-user').passphrase.value = genInitialPass();
    };
    $('add-user').onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const body = { name: f.get('name'), loginId: f.get('loginId'), passphrase: f.get('passphrase') };
      try {
        await api('/api/admin/users', { method: 'POST', body });
        overview = await api('/api/admin/overview');
        renderUsers(credentialBox(`${body.name} さんを追加しました`, body.loginId, body.passphrase));
      } catch (err) {
        toast(err.message);
      }
    };
    $('a-panel').querySelectorAll('tr[data-id] button').forEach((b) => {
      b.onclick = async () => {
        const id = Number(b.closest('tr').dataset.id);
        const u = overview.users.find((x) => x.id === id);
        let notice = '';
        try {
          if (b.dataset.act === 'toggle') {
            if (u.active && !confirm(`${u.name} さんを停止します。ログイン中の端末も使えなくなります。`)) return;
            await api(`/api/admin/users/${id}`, { method: 'PATCH', body: { active: !u.active } });
          } else if (b.dataset.act === 'reset') {
            const p = prompt(
              `${u.name} さんの合言葉をリセットします。新しい初期合言葉（8文字以上）を確認してOKを押してください。
ログイン中の端末は使えなくなり、次回ログイン時に本人が合言葉を決め直します。`,
              genInitialPass(),
            );
            if (!p) return;
            await api(`/api/admin/users/${id}`, { method: 'PATCH', body: { passphrase: p } });
            notice = credentialBox(`${u.name} さんの合言葉をリセットしました`, u.login_id, p);
          } else {
            const v = prompt(`${u.name} さんの新しいログインID（英数字4〜32文字）`, genLoginId());
            if (!v) return;
            await api(`/api/admin/users/${id}`, { method: 'PATCH', body: { loginId: v.trim() } });
            notice = `<div class="amsg"><strong>${esc(u.name)} さんのログインIDを <code>${esc(v.trim())}</code> に変更しました。</strong>
              <p class="hint">ログイン中の端末はそのまま使えます。次にログインするときから新しいIDを使うよう伝えてください。</p></div>`;
          }
          overview = await api('/api/admin/overview');
          renderUsers(notice);
          if (!notice) toast('変更しました');
        } catch (err) {
          toast(err.message);
        }
      };
    });
  }

  function userPicker(current, onPick) {
    return overview.users
      .map((u) => `<button class="small ${u.id === current ? 'primary' : ''}" data-uid="${u.id}">${esc(u.name)}</button>`)
      .join(' ');
  }

  // ---------- 会話 ----------
  async function renderChats() {
    if (!sel.chatUser && overview.users[0]) sel.chatUser = overview.users[0].id;
    $('a-panel').innerHTML = `
      <h2>会話</h2>
      <div class="row" id="chat-users">${userPicker(sel.chatUser)}</div>
      <div class="split"><div class="list" id="chat-sessions">読み込み中…</div><div id="chat-messages" class="list" style="max-height:none"></div></div>`;
    $('chat-users').querySelectorAll('button').forEach((b) => {
      b.onclick = () => { sel.chatUser = Number(b.dataset.uid); sel.chatSession = null; renderChats(); };
    });
    if (!sel.chatUser) { $('chat-sessions').textContent = 'ユーザーがいません'; return; }
    const { sessions } = await api(`/api/admin/users/${sel.chatUser}/sessions`);
    $('chat-sessions').innerHTML =
      sessions
        .map((s) => `<button class="${s.id === sel.chatSession ? 'active' : ''}" data-sid="${esc(s.id)}">${s.pinned ? '📌 ' : ''}${esc(s.title)}<br><small>${fmt(s.updated_at)}</small></button>`)
        .join('') || '会話はありません';
    $('chat-sessions').querySelectorAll('button').forEach((b) => {
      b.onclick = () => { sel.chatSession = b.dataset.sid; renderChats(); };
    });
    if (sel.chatSession) await renderSessionMessages(sessions.find((s) => s.id === sel.chatSession));
  }

  async function renderSessionMessages(session) {
    const box = $('chat-messages');
    if (!session) { box.innerHTML = ''; return; }
    const { messages } = await api(`/api/admin/sessions/${session.id}/messages`);
    box.innerHTML =
      `<div class="row"><strong style="flex:1">${esc(session.title)}</strong><button class="small danger-text" id="del-session">会話を削除</button></div>` +
      messages
        .map(
          (m) => `<div class="amsg" data-mid="${m.id}"><div class="who"><span>${m.role === 'user' ? '👤 質問' : `🤖 回答（${MODEL_LABEL[m.meta?.model] || 'Flash Lite'}）`} ${fmt(m.created_at)}</span>
            <span><button class="small" data-act="edit">修正</button> <button class="small danger-text" data-act="del">削除</button></span></div>
            <pre>${esc(m.content)}</pre>${(m.meta?.failed || [])
              .map((f) => `<p class="hint ng">⚠ ${MODEL_LABEL[f.model] || esc(f.model)} は失敗して切替（${esc(String(f.status))}）：${esc(f.message)}</p>`)
              .join('')}</div>`,
        )
        .join('');
    $('del-session').onclick = async () => {
      if (!confirm(`「${session.title}」を削除します。元に戻せません。`)) return;
      await api(`/api/admin/sessions/${session.id}`, { method: 'DELETE' });
      sel.chatSession = null;
      toast('削除しました');
      renderChats();
    };
    box.querySelectorAll('.amsg button').forEach((b) => {
      b.onclick = async () => {
        const el = b.closest('.amsg');
        const id = el.dataset.mid;
        const m = messages.find((x) => String(x.id) === id);
        try {
          if (b.dataset.act === 'del') {
            if (!confirm('このメッセージを削除します。元に戻せません。')) return;
            await api(`/api/admin/messages/${id}`, { method: 'DELETE' });
            toast('削除しました');
            renderSessionMessages(session);
          } else {
            el.querySelector('pre').outerHTML = `<textarea>${esc(m.content)}</textarea><div class="row"><button class="small primary" data-save>保存</button></div>`;
            b.disabled = true;
            el.querySelector('[data-save]').onclick = async () => {
              await api(`/api/admin/messages/${id}`, { method: 'PATCH', body: { content: el.querySelector('textarea').value } });
              toast('保存しました');
              renderSessionMessages(session);
            };
          }
        } catch (err) {
          toast(err.message);
        }
      };
    });
  }

  // ---------- 共有メモ ----------
  async function renderNotes() {
    if (!sel.noteUser && overview.users[0]) sel.noteUser = overview.users[0].id;
    $('a-panel').innerHTML = `
      <h2>共有メモ（人ごと）</h2>
      <div class="row" id="note-users">${userPicker(sel.noteUser)}</div>
      <div id="note-list" class="list" style="max-height:none">読み込み中…</div>`;
    $('note-users').querySelectorAll('button').forEach((b) => {
      b.onclick = () => { sel.noteUser = Number(b.dataset.uid); renderNotes(); };
    });
    if (!sel.noteUser) { $('note-list').textContent = 'ユーザーがいません'; return; }
    const { notes } = await api(`/api/admin/users/${sel.noteUser}/notes`);
    $('note-list').innerHTML =
      notes
        .map(
          (n) => `<div class="amsg" data-nid="${n.id}"><div class="who"><span>${fmt(n.updated_at)}</span>
          <span><button class="small" data-act="edit">修正</button> <button class="small danger-text" data-act="del">削除</button></span></div>
          <strong>${esc(n.title)}</strong><pre>${esc(n.content)}</pre></div>`,
        )
        .join('') || `${esc(userName(sel.noteUser))} さんの共有メモはありません`;
    $('note-list').querySelectorAll('button').forEach((b) => {
      b.onclick = async () => {
        const el = b.closest('.amsg');
        const id = el.dataset.nid;
        const n = notes.find((x) => String(x.id) === id);
        try {
          if (b.dataset.act === 'del') {
            if (!confirm(`共有メモ「${n.title}」を削除します。元に戻せません。`)) return;
            await api(`/api/admin/notes/${id}`, { method: 'DELETE' });
            toast('削除しました');
            renderNotes();
          } else {
            el.innerHTML = `<label>タイトル<input value="${esc(n.title)}" data-f="title"></label>
              <label>内容<textarea data-f="content">${esc(n.content)}</textarea></label>
              <div class="row"><button class="small primary" data-save>保存</button><button class="small" data-cancel>キャンセル</button></div>`;
            el.querySelector('[data-cancel]').onclick = renderNotes;
            el.querySelector('[data-save]').onclick = async () => {
              await api(`/api/admin/notes/${id}`, {
                method: 'PATCH',
                body: { title: el.querySelector('[data-f=title]').value, content: el.querySelector('[data-f=content]').value },
              });
              toast('保存しました');
              renderNotes();
            };
          }
        } catch (err) {
          toast(err.message);
        }
      };
    });
  }

  // ---------- 上限設定 ----------
  function renderSettings() {
    const l = overview.limits;
    const mx = overview.limitMax;
    $('a-panel').innerHTML = `
      <h2>1日の上限回数（日本時間17時にリセット）</h2>
      <form id="limits" class="row">
        <label>通常 3.8 Flash・3.6 Flash（1人あたり・それぞれの回数・0で使わない・最大${mx.flash_per_user}）<input type="number" name="flash_per_user" min="0" max="${mx.flash_per_user}" value="${l.flash_per_user}"></label>
        <label>通常 Flash Lite（1人あたり・最大${mx.lite_per_user}）<input type="number" name="lite_per_user" min="0" max="${mx.lite_per_user}" value="${l.lite_per_user}"></label>
        <label>高精度 Hydrogen（1人あたり・最大${mx.hydrogen_per_user}）<input type="number" name="hydrogen_per_user" min="0" max="${mx.hydrogen_per_user}" value="${l.hydrogen_per_user}"></label>
        <label>Web検索（家族全体・最大${mx.search_per_day}）<input type="number" name="search_per_day" min="0" max="${mx.search_per_day}" value="${l.search_per_day}"></label>
        <button class="primary" type="submit">保存</button>
      </form>
      <p class="hint">1人あたりの上限とは別に、家族全体でも 3.8 Flash ${overview.hardCap.flash38_day_total}回／3.6 Flash ${overview.hardCap.flash36_day_total}回／Flash Lite ${overview.hardCap.lite_day_total}回／Hydrogen ${overview.hardCap.hydrogen_day_total}回／検索 ${overview.hardCap.search_day_total}回（月${overview.hardCap.search_month_total}回）を超えないようにプログラムで固定しています（無料枠より少なめ）。</p>`;
    $('limits').onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const body = {};
      for (const [k, v] of f.entries()) body[k] = Number(v);
      try {
        overview.limits = (await api('/api/admin/settings', { method: 'PUT', body })).limits;
        toast('保存しました');
        renderSettings();
      } catch (err) {
        toast(err.message);
      }
    };
  }

  if (token) start().catch(() => logout());
  else logout();
})();
