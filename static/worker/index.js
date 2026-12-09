/* 축하 한마디(게시판) 서버. 클라우드플레어 워커에서 돌고 글은 D1 데이터베이스에 저장한다.
   응답 형식은 원본 with-guestbook/server/server.mjs 와 같다. 화면(js/config.js)이 그 형식을 기대한다.
     GET  /api/approvals            -> { count, recent: [{ id, ts, msg, name }] }
     GET  /api/approvals?before=id  -> 그보다 오래된 20건
     POST /api/approvals { message, name } -> { count }   (name은 방명록 이름, 최대 10자, 비워도 됨)
   관리 화면은 /admin 이다. 비밀번호(워커 비밀값 ADMIN_KEY)를 넣어야 목록 전체를 보고 글을 지울 수 있다.
     GET  /api/admin/list            -> { count, items: [{ id, ts, msg, name }] }   (X-Admin-Key 필요)
     POST /api/admin/delete { id }   -> { count, deleted }                          (X-Admin-Key 필요) */

const MAX_MSG = 50;            // 화면의 글자수 표시와 같은 값
const MAX_NAME = 10;           // 방명록 이름 길이
const PAGE = 20;               // 한 번에 내려주는 건수
const MAX_BODY = 4 * 1024;     // 요청 본문 상한
const RATE_LIMIT_SECONDS = 50; // 화면은 60초를 보여주고 서버는 조금 짧게 막는다

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

const toItem = (r) => ({ id: `${r.ms}-${r.seq}`, ts: r.ts, msg: r.msg ?? '', name: r.name ?? '' });

function cursorSeq(id) {
  const m = /^(\d+)-(\d+)$/.exec(String(id || ''));
  return m ? Number(m[2]) : null;
}

/* 한 줄로 만들고, 태그 문자를 막고, 길이를 자른다. 결합문자·제어문자·보이지 않는 문자를 없앤다. */
function sanitize(input, max = MAX_MSG) {
  const stripped = String(input ?? '').replace(/\p{M}+/gu, '');
  let out = '';
  for (const ch of stripped) {
    const c = ch.codePointAt(0) ?? 0;
    if (c === 9 || c === 10 || c === 13) { out += ' '; continue; }
    if (c < 0x20 || (c >= 0x7f && c <= 0x9f)) continue;
    if (c === 0x200b || c === 0x200c || c === 0x200e || c === 0x200f ||
        (c >= 0x202a && c <= 0x202e) || c === 0x2060 || c === 0xfeff) continue;
    out += ch;
  }
  return [...out.replace(/[<>]/g, '').trim()].slice(0, max).join('');
}

async function count(db) {
  const row = await db.prepare('SELECT COUNT(*) AS c FROM approvals').first();
  return Number(row?.c ?? 0);
}

/* 같은 주소(IP)의 연속 등록을 막는다. 저장소 오류에는 통과시킨다. */
async function rateLimited(db, ip) {
  if (!ip) return false;
  const now = Math.floor(Date.now() / 1000);
  try {
    await db.prepare('DELETE FROM ratelimit WHERE exp < ?').bind(now).run();
    const row = await db.prepare('SELECT exp FROM ratelimit WHERE ip = ?').bind(ip).first();
    if (row && Number(row.exp) > now) return true;
    await db.prepare(
      'INSERT INTO ratelimit (ip, exp) VALUES (?, ?) ON CONFLICT(ip) DO UPDATE SET exp = excluded.exp',
    ).bind(ip, now + RATE_LIMIT_SECONDS).run();
    return false;
  } catch {
    return false;
  }
}

async function handleApi(request, env) {
  const db = env.DB;
  const url = new URL(request.url);

  if (request.method === 'GET') {
    try {
      const before = url.searchParams.get('before');
      let rows;
      if (before) {
        const seq = cursorSeq(before);
        if (seq === null) return json(400, { count: await count(db), error: 'bad cursor' });
        rows = await db.prepare('SELECT seq, ms, ts, msg, name FROM approvals WHERE seq < ? ORDER BY seq DESC LIMIT ?')
          .bind(seq, PAGE).all();
      } else {
        rows = await db.prepare('SELECT seq, ms, ts, msg, name FROM approvals ORDER BY seq DESC LIMIT ?')
          .bind(PAGE).all();
      }
      return json(200, { count: await count(db), recent: (rows.results || []).map(toItem) });
    } catch (e) {
      console.error('approvals read failed:', e.message);
      return json(503, { count: 0, error: 'store unavailable' });
    }
  }

  if (request.method === 'POST') {
    // 다른 사이트에서 대신 글을 올리지 못하게, 요청이 온 곳이 이 초대장 주소인지 본다.
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return json(403, { error: 'forbidden' });

    const ip = request.headers.get('CF-Connecting-IP') || '';
    if (await rateLimited(db, ip)) return json(429, { count: await count(db), error: 'rate limited' });

    let body = {};
    try {
      const text = await request.text();
      if (text.length > MAX_BODY) return json(413, { error: 'too large' });
      body = JSON.parse(text || '{}');
    } catch { body = {}; }

    const msg = sanitize(body.message);
    const name = sanitize(body.name, MAX_NAME);
    try {
      await db.prepare('INSERT INTO approvals (ms, ts, msg, ip, name) VALUES (?, ?, ?, ?, ?)')
        .bind(Date.now(), new Date().toISOString(), msg, ip, name).run();
      return json(200, { count: await count(db) });
    } catch (e) {
      console.error('approval write failed:', e.message);
      return json(503, { error: 'store unavailable' });
    }
  }

  return json(405, { error: 'method not allowed' });
}

/* ───────── 관리 화면 ───────── */

/* 비밀번호 비교. 길이·내용 차이가 응답 시간으로 드러나지 않게 해시끼리 비교한다. */
async function isAdmin(request, env) {
  const want = env.ADMIN_KEY || '';
  const got = request.headers.get('X-Admin-Key') || '';
  if (!want || !got) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(want)),
    crypto.subtle.digest('SHA-256', enc.encode(got)),
  ]);
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function handleAdminApi(request, env, pathname) {
  const db = env.DB;
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return json(403, { error: 'forbidden' });
  if (!(await isAdmin(request, env))) return json(401, { error: 'unauthorized' });

  try {
    if (pathname === '/api/admin/list' && request.method === 'GET') {
      const rows = await db.prepare('SELECT seq, ms, ts, msg, name FROM approvals ORDER BY seq DESC LIMIT 1000').all();
      return json(200, { count: await count(db), items: (rows.results || []).map(toItem) });
    }
    if (pathname === '/api/admin/delete' && request.method === 'POST') {
      let body = {};
      try { body = JSON.parse((await request.text()) || '{}'); } catch { body = {}; }
      const seq = cursorSeq(body.id);
      if (seq === null) return json(400, { error: 'bad id' });
      const r = await db.prepare('DELETE FROM approvals WHERE seq = ?').bind(seq).run();
      return json(200, { count: await count(db), deleted: Number(r.meta?.changes ?? 0) });
    }
  } catch (e) {
    console.error('admin failed:', e.message);
    return json(503, { error: 'store unavailable' });
  }
  return json(404, { error: 'not found' });
}

const ADMIN_HTML = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>방명록 관리</title>
<style>
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,"Malgun Gothic",sans-serif;background:#f6efe9;color:#3a2f2a;line-height:1.5}
main{max-width:560px;margin:0 auto;padding:20px 14px 60px}
h1{font-size:20px;margin:6px 0 4px}
.sub{font-size:13px;color:#8a7a70;margin:0 0 16px}
.card{background:#fff;border:1px solid #eadfd6;border-radius:12px;padding:14px}
input{width:100%;padding:12px;border:1px solid #d9cabd;border-radius:10px;font-size:16px}
button{font:inherit;border:0;border-radius:10px;padding:11px 14px;cursor:pointer}
.primary{width:100%;margin-top:10px;background:#c9826b;color:#fff;font-weight:600}
.bar{display:flex;justify-content:space-between;align-items:center;margin:0 0 10px;font-size:14px}
.ghost{background:#efe4db;color:#5b4a41;padding:8px 12px;font-size:13px}
.item{display:flex;gap:10px;align-items:flex-start;background:#fff;border:1px solid #eadfd6;border-radius:12px;padding:12px;margin-bottom:8px}
.item .txt{flex:1;min-width:0;word-break:break-all}
.item b{color:#a8604b}
.item time{display:block;font-size:12px;color:#a09188;margin-top:2px}
.del{background:#fbe5e1;color:#b3402d;font-size:13px;padding:8px 12px;flex:none}
.msg{font-size:13px;color:#b3402d;min-height:20px;margin-top:8px}
.empty{text-align:center;color:#a09188;padding:30px 0;font-size:14px}
[hidden]{display:none!important}
</style></head><body><main>
<h1>방명록 관리</h1>
<p class="sub">하민이 첫돌 초대장 방명록이야. 지운 글은 되돌릴 수 없어.</p>

<section id="login" class="card">
  <input id="key" type="password" placeholder="관리 비밀번호" autocomplete="current-password">
  <button class="primary" id="go">들어가기</button>
  <div class="msg" id="loginMsg"></div>
</section>

<section id="panel" hidden>
  <div class="bar"><span id="total"></span>
    <span><button class="ghost" id="reload">새로고침</button> <button class="ghost" id="out">나가기</button></span></div>
  <div id="list"></div>
  <div class="msg" id="panelMsg"></div>
</section>
</main>
<script>
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var key = sessionStorage.getItem('adminKey') || '';

  function api(path, opt) {
    opt = opt || {};
    opt.headers = Object.assign({ 'X-Admin-Key': key, 'Content-Type': 'application/json' }, opt.headers || {});
    return fetch(path, opt).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; });
    });
  }
  function fmt(ts) {
    var d = new Date(ts);
    if (isNaN(d)) return ts || '';
    return d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  }
  function show(items, count) {
    $('login').hidden = true; $('panel').hidden = false;
    $('total').textContent = '전체 ' + count + '건';
    var list = $('list'); list.textContent = '';
    if (!items.length) { var e = document.createElement('div'); e.className = 'empty'; e.textContent = '아직 글이 없어.'; list.appendChild(e); return; }
    items.forEach(function (it) {
      var row = document.createElement('div'); row.className = 'item';
      var txt = document.createElement('div'); txt.className = 'txt';
      var b = document.createElement('b'); b.textContent = it.name || '(이름 없음)';
      txt.appendChild(b); txt.appendChild(document.createTextNode(' ' + (it.msg || '(내용 없음)')));
      var t = document.createElement('time'); t.textContent = fmt(it.ts); txt.appendChild(t);
      var del = document.createElement('button'); del.className = 'del'; del.textContent = '삭제';
      del.addEventListener('click', function () {
        if (!confirm('이 글을 지울까? 되돌릴 수 없어.\\n\\n' + (it.name || '(이름 없음)') + ': ' + (it.msg || ''))) return;
        del.disabled = true;
        api('/api/admin/delete', { method: 'POST', body: JSON.stringify({ id: it.id }) }).then(function (r) {
          if (r.status === 200 && r.body.deleted) { load(); }
          else { del.disabled = false; $('panelMsg').textContent = '지우지 못했어. (' + r.status + ')'; }
        });
      });
      row.appendChild(txt); row.appendChild(del); list.appendChild(row);
    });
  }
  function load() {
    $('panelMsg').textContent = '';
    return api('/api/admin/list').then(function (r) {
      if (r.status === 200) { sessionStorage.setItem('adminKey', key); show(r.body.items || [], r.body.count || 0); return true; }
      sessionStorage.removeItem('adminKey');
      $('panel').hidden = true; $('login').hidden = false;
      $('loginMsg').textContent = r.status === 401 ? '비밀번호가 맞지 않아.' : '불러오지 못했어. (' + r.status + ')';
      return false;
    });
  }
  $('go').addEventListener('click', function () { key = $('key').value.trim(); if (key) load(); });
  $('key').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('go').click(); });
  $('reload').addEventListener('click', load);
  $('out').addEventListener('click', function () { sessionStorage.removeItem('adminKey'); key = ''; $('key').value = ''; $('panel').hidden = true; $('login').hidden = false; $('loginMsg').textContent = ''; });
  if (key) load();
})();
</script></body></html>`;

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/approvals') return handleApi(request, env);
    if (pathname.startsWith('/api/admin/')) return handleAdminApi(request, env, pathname);
    if (pathname === '/admin' || pathname === '/admin/') {
      return new Response(ADMIN_HTML, {
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' },
      });
    }
    if (pathname.startsWith('/api')) return json(404, { error: 'not found' });
    return env.ASSETS.fetch(request);
  },
};
