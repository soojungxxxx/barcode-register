'use strict';
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('bc.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('bc.' + k, JSON.stringify(v)); } catch { /* 저장 공간이 막힌 브라우저 */ } }
};
const newId = () => Date.now().toString(36) + Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join('');

const me = store.get('me', { who: '', pin: '' });
let products = [];
let queue = store.get('queue', []);     // 아직 시트에 저장되지 않은 것
let issues = store.get('issues', []);   // 저장이 거절돼 사람이 봐야 하는 것
let screen = 'login', line = null, offline = false;

/* ---------- 서버 ---------- */
const MSG = {
  PIN: '비밀번호가 맞지 않아요.', NO_PIN: '시트에서 매장 비밀번호를 먼저 정해 주세요.',
  LOCKED: '비밀번호를 여러 번 틀렸어요. 10분 뒤에 다시 해 주세요.',
  HAS_PACK: '이 제품에는 상자 바코드가 이미 있어요.', NO_PRODUCT: '시트에서 제품을 찾을 수 없어요.',
  NOT_FOUND: '되돌릴 기록이 없어요.', BAD_INPUT: '바코드나 수량이 올바르지 않아요.'
};
async function call(body) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 40000);
  try {
    // text/plain 이라야 Apps Script가 사전 요청 없이 받는다
    const r = await fetch(window.API_URL, { method: 'POST', body: JSON.stringify({ pin: me.pin, who: me.who, ...body }), signal: c.signal });
    return await r.json();
  } finally { clearTimeout(t); }
}
async function load() {
  const before = queue.length;
  const r = await call({ action: 'list' });
  if (!r.ok) return r;
  // 받는 사이에 새로 찍은 것이 있거나 보내는 중이면 화면 쪽이 더 최신이다
  if (!before && !queue.length) products = r.products;
  else if (!products.length) { products = r.products; queue.forEach(applyLocal); }
  offline = false;
  return r;
}

/* ---------- 보내기 대기줄 ---------- */
function push(job) { queue.push(job); store.set('queue', queue); applyLocal(job); pump(); }
let pumping = false;
async function pump() {
  if (pumping) return;
  pumping = true;
  let rejected = false;
  while (queue.length) {
    paintSync();
    const job = queue[0];
    let r;
    try { r = await call(job); } catch { r = null; }
    if (!r || r.error === 'BUSY' || r.error === 'SERVER') {
      offline = true; paintSync();
      await new Promise(f => setTimeout(f, 5000));
      continue;
    }
    if (['PIN', 'NO_PIN', 'LOCKED'].includes(r.error)) { offline = true; break; }
    offline = false;
    queue.shift(); store.set('queue', queue);
    if (!r.ok) {
      rejected = true;
      issues.push({ ...job, error: r.error, by: r.by || '' });
      store.set('issues', issues);
    }
  }
  pumping = false;
  if (rejected) { try { await load(); } catch { /* 다음 새로고침 때 맞춘다 */ } render(); toast('저장하지 못한 것이 있어요'); }
  paintSync();
}
function applyLocal(j) {
  const p = products.find(x => x.code === j.code);
  if (j.action === 'save' && p) {
    j.prev ??= { units: [...p.units], pack: p.pack, packQty: p.packQty, count: p.count };
    if (!p.units.includes(j.barcode) && p.pack !== j.barcode) {
      if (j.packQty) { p.pack = j.barcode; p.packQty = j.packQty; } else p.units.push(j.barcode);
    }
    p.absent = false;
    p.count = j.mode === 'set' ? j.count : (p.count || 0) + j.count;
  }
  if (j.action === 'absent') products.forEach(x => { if (j.codes.includes(x.code) && !(j.on && isDone(x))) x.absent = j.on; });
  if (j.action === 'unlink' && p) Object.assign(p, { units: [], pack: '', packQty: 0, count: null });
  if (j.action === 'add' && !p) products.push({ code: j.code, kind: j.kind, brand: j.brand, line: j.line, name: j.name, vol: '', first: true, units: [], pack: '', packQty: 0, count: null });
}

/* ---------- 라인 묶기 ---------- */
const lineKey = p => p.kind === '염모제' ? `${p.brand} ${p.line}`.trim() : p.kind === '산화제' ? '산화제' : p.kind === '판매품' ? `${p.line}` : p.kind;
const label = p => (['산화제', '판매품'].includes(p.kind) && p.brand && !p.name.startsWith(p.brand) ? p.brand + ' ' : '') + p.name;
const dup = p => products.some(q => q !== p && lineKey(q) === lineKey(p) && label(q) === label(p));
const full = p => label(p) + (p.vol && dup(p) ? ` (${p.vol})` : '');
const isDone = p => p.units.length > 0;
const want = p => p.first && (!p.absent || isDone(p));   // 지금 등록할 제품
function lines() {
  const m = new Map();
  products.forEach(p => {
    const sec = p.kind === '염모제' ? '염모제' : p.kind === '판매품' ? '판매품' : '펌제·산화제·기타', k = sec + '|' + lineKey(p);
    if (!m.has(k)) m.set(k, { key: k, sec, name: lineKey(p), items: [] });
    m.get(k).items.push(p);
  });
  const order = ['염모제', '펌제·산화제·기타', '판매품'], none = l => l.items.some(p => p.first) ? 0 : 1;
  return [...m.values()].sort((a, b) => order.indexOf(a.sec) - order.indexOf(b.sec) || none(a) - none(b));
}
const inLine = () => (lines().find(l => l.key === line) || { items: [], name: '' });
const findBarcode = bc => products.find(p => p.units.includes(bc) || p.pack === bc);
const norm = s => { s = String(s).trim(); return /^\d{12}$/.test(s) ? '0' + s : s; };

/* ---------- 화면 ---------- */
const ICON_BACK = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
function render() {
  if (screen === 'login') return drawLogin();
  if (screen === 'home') return drawHome();
  drawScan();
}
function drawLogin(err = '') {
  $('#app').innerHTML = `<form class="login"><h1>바코드 등록</h1><p class="sub">박스를 찍고 제품을 골라 연결해요.</p>
    <label class="f">이름<input name="who" autocomplete="name" maxlength="20" required value="${esc(me.who)}"></label>
    <label class="f">매장 비밀번호<input name="pin" type="password" autocomplete="current-password" required></label>
    <p class="err" role="alert">${esc(err)}</p><button class="big">시작하기</button></form>`;
  $('form').onsubmit = async e => {
    e.preventDefault();
    me.who = e.target.who.value.trim(); me.pin = e.target.pin.value.trim();
    await enter($('.big'));
  };
}
async function enter(btn) {
  if (!window.API_URL) return drawLogin('아직 시트와 연결되지 않았어요.');
  if (btn) { btn.disabled = true; btn.textContent = '불러오는 중'; }
  let r;
  try { r = await load(); } catch { return drawLogin('연결하지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.'); }
  if (!r.ok) return drawLogin(MSG[r.error] || '잠시 후 다시 해 주세요.');
  store.set('me', me);
  screen = 'home'; render(); pump();
}
function drawHome() {
  const must = products.filter(want), done = must.filter(isDone).length, all = products.filter(isDone).length;
  let html = `<div class="top"><span class="sub">${esc(me.who)}님</span><button class="sync" id="sync"></button></div>
    <div class="hero"><p class="sub">지금 등록할 제품</p><p class="num">${done}<small> / ${must.length}개</small></p>
    <div class="bar"><i style="width:${must.length ? done / must.length * 100 : 0}%"></i></div>
    ${all > done ? `<p class="sub" style="margin-top:10px">첫 입고 때 등록할 제품도 ${all - done}개 끝냈어요</p>` : ''}</div>`;
  issues.forEach((x, i) => {
    const p = products.find(q => q.code === x.code), o = products.find(q => q.code === x.by);
    html += `<div class="issue"><b>${esc(p ? `${lineKey(p)} ${full(p)}` : x.name || x.code || '')} 저장 안 됨</b>
      <p class="sub">${x.error === 'TAKEN' ? `이 바코드는 다른 분이 ${esc(o ? `${lineKey(o)} ${full(o)}` : x.by)}에 먼저 연결했어요. 박스를 다시 확인해 주세요.` : esc(MSG[x.error] || '다시 등록해 주세요.')}</p>
      <button class="link" data-issue="${i}">확인했어요</button></div>`;
  });
  let sec = '';
  lines().forEach(l => {
    if (l.sec !== sec) { sec = l.sec; html += `<p class="sec">${esc(sec)}</p>`; }
    const m = l.items.filter(want), d = m.filter(isDone).length;
    html += `<button class="row" data-line="${esc(l.key)}"><b>${esc(l.name)}</b><span class="${m.length && d === m.length ? 'done' : ''}">${!m.length ? '첫 입고 때' : d === m.length ? '다 했어요' : `${d} / ${m.length}`}</span></button>`;
  });
  $('#app').innerHTML = html;
  $('#sync').onclick = refresh;
  $('#app').querySelectorAll('[data-line]').forEach(b => b.onclick = () => { line = b.dataset.line; go('scan'); });
  $('#app').querySelectorAll('[data-issue]').forEach(b => b.onclick = () => { issues.splice(+b.dataset.issue, 1); store.set('issues', issues); render(); });
  paintSync();
}
function go(s) {
  if (s === 'scan') history.pushState({ s }, '');
  screen = s; closeSheet(); render(); scrollTo(0, 0);
}
addEventListener('popstate', () => { if (screen === 'scan') { stopCam(); screen = 'home'; closeSheet(); render(); } });
async function refresh() {
  if (queue.length) return pump();
  try {
    const r = await load();
    if (!r.ok) { if (['PIN', 'NO_PIN'].includes(r.error)) { stopCam(); screen = 'login'; drawLogin(MSG[r.error]); } return; }
  } catch { offline = true; }
  if (screen === 'home') render(); else if (screen === 'scan') drawChips();
  paintSync();
}
function paintSync() {
  const el = $('#sync'); if (!el) return;
  el.className = 'sync' + (offline ? ' bad' : '');
  el.textContent = offline ? (queue.length ? `저장 대기 ${queue.length}개` : '연결 안 됨') : queue.length ? `저장 중 ${queue.length}` : '저장됨';
}
function drawScan() {
  const l = inLine();
  $('#app').innerHTML = `<div class="top"><button class="back" aria-label="뒤로">${ICON_BACK}</button><h2 style="flex:1">${esc(l.name)}</h2><button class="sync" id="sync"></button></div>
    <div class="cam"><video playsinline muted autoplay></video><div class="aim"></div><p>박스 바코드를 네모 안에 맞춰 주세요</p></div>
    <div class="under"><span class="sub" id="left"></span><button class="link" id="type">숫자로 입력</button></div><div id="chips"></div>
    <button class="link" id="new" style="margin-top:16px">목록에 없는 제품이에요</button>`;
  $('.back').onclick = () => history.back();
  $('#sync').onclick = refresh;
  $('#type').onclick = askNumber;
  $('#new').onclick = () => askNew('');
  drawChips(); paintSync(); startCam();
}
function drawChips() {
  const { items } = inLine(), left = items.filter(p => want(p) && !isDone(p)), later = items.filter(p => !want(p) && !isDone(p)), done = items.filter(isDone);
  $('#left').textContent = left.length ? `${left.length}개 남았어요` : '지금 등록할 건 다 했어요';
  const g = (t, a, ok) => a.length ? (t ? `<p class="gap">${t}</p>` : '') + `<div class="chips">${a.map(p => `<button class="chip${ok ? ' ok' : ''}" data-code="${esc(p.code)}">${esc(full(p))}${ok ? `<em>${p.count ?? 0}개</em>` : ''}</button>`).join('')}</div>` : '';
  $('#chips').innerHTML = g('', left) + (left.length ? '<button class="link" id="rest">남은 건 수납장에 없어요</button>' : '') + g('등록한 제품', done, true) + g('수납장에 없는 제품', later);
  if ($('#rest')) $('#rest').onclick = () => askAbsent(left);
  $('#chips').querySelectorAll('[data-code]').forEach(b => b.onclick = () => showProduct(products.find(p => p.code === b.dataset.code)));
}

/* ---------- 아래에서 올라오는 창 ---------- */
let paused = false, focusBack = null;
function openSheet(html) {
  paused = true; focusBack ??= document.activeElement;
  const s = $('#sheet'); s.innerHTML = html; s.hidden = false; $('#dim').hidden = false; s.scrollTop = 0;
  $('#app').inert = true;
  s.tabIndex = -1; s.focus({ preventScroll: true });
}
function closeSheet() {
  $('#sheet').hidden = true; $('#dim').hidden = true; $('#app').inert = false;
  if (focusBack && focusBack.isConnected) focusBack.focus({ preventScroll: true });
  focusBack = null; last = ''; hits = 0;
  setTimeout(() => { paused = !$('#sheet').hidden; }, 500);
}
$('#dim').onclick = closeSheet;
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });

function onCode(raw) {
  const bc = norm(raw), p = findBarcode(bc);
  if (p) return askCount(p, bc);
  pick(bc, false);
}
function pick(bc, showAll) {
  const { items } = inLine(), a = items.filter(p => want(p) && !isDone(p)), b = items.filter(p => !want(p) && !isDone(p)), c = items.filter(isDone);
  const chips = x => `<div class="chips">${x.map(p => `<button class="chip" data-code="${esc(p.code)}">${esc(full(p))}</button>`).join('')}</div>`;
  openSheet(`<h2>어떤 제품이에요?</h2><p class="sub code">${esc(bc)}</p>${a.length ? chips(a) : ''}
    ${b.length ? `<p class="gap">수납장에 없는 제품</p>${chips(b)}` : ''}
    ${c.length ? (showAll || !(a.length + b.length) ? `<p class="gap">이미 등록한 제품에 바코드 더하기</p>${chips(c)}` : '<button class="link" id="more">이미 등록한 제품인데 바코드가 달라요</button>') : ''}
    <div class="stack" style="margin-top:20px"><button class="big soft" id="none">목록에 없는 제품이에요</button><button class="big soft" id="x">다시 찍기</button></div>`);
  $('#sheet').querySelectorAll('[data-code]').forEach(el => el.onclick = () => askCount(products.find(p => p.code === el.dataset.code), bc));
  if ($('#more')) $('#more').onclick = () => pick(bc, true);
  $('#none').onclick = () => askNew(bc);
  $('#x').onclick = closeSheet;
}
function askCount(p, bc) {
  const known = p.units.includes(bc) || p.pack === bc, isPack = p.pack === bc, counted = p.count !== null;
  let mode = 'add';
  openSheet(`<h2>${esc(lineKey(p))} ${esc(full(p))}</h2><p class="sub">${known ? '이미 등록한 바코드예요. ' : ''}${counted ? `지금까지 ${p.count}개 셌어요.` : '수납장에 몇 개 있어요?'}</p>
    ${counted ? '<div class="seg"><button data-m="add" aria-pressed="true">더하기</button><button data-m="set" aria-pressed="false">처음부터 다시 세기</button></div>' : ''}
    <div class="step"><button id="minus" aria-label="하나 빼기">−</button><input id="n" type="number" inputmode="numeric" min="0" max="9999" value="1" aria-label="수량"><button id="plus" aria-label="하나 더하기">+</button></div>
    ${known ? (isPack ? `<p class="sub">${p.packQty}개 든 상자예요. 상자 수를 넣어 주세요.</p>` : '') : `<label class="check"><input type="checkbox" id="pk"><span>여러 개 든 상자 바코드예요</span><input class="q" id="pq" type="number" inputmode="numeric" min="2" max="999" placeholder="몇 개" aria-label="상자에 든 개수" hidden></label>`}
    <p class="err" role="alert"></p>
    <div class="stack"><button class="big" id="ok">저장하기</button>${known ? '<button class="big warn" id="same">다른 제품인데 바코드가 같아요</button>' : ''}<button class="big soft" id="x">취소</button></div>`);
  const n = $('#n'), bump = d => { n.value = Math.max(0, (parseInt(n.value, 10) || 0) + d); };
  $('#minus').onclick = () => bump(-1); $('#plus').onclick = () => bump(1);
  n.onfocus = () => n.select();
  if ($('#pk')) $('#pk').onchange = e => { $('#pq').hidden = !e.target.checked; if (e.target.checked) $('#pq').focus(); };
  $('#sheet').querySelectorAll('[data-m]').forEach(b => b.onclick = () => { mode = b.dataset.m; $('#sheet').querySelectorAll('[data-m]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  $('#x').onclick = closeSheet;
  if ($('#same')) $('#same').onclick = () => { push({ action: 'same', id: newId(), code: p.code, barcode: bc }); closeSheet(); toast('확인할 것으로 남겨 뒀어요'); };
  $('#ok').onclick = () => {
    const v = Number(n.value), pk = $('#pk') && $('#pk').checked, q = pk ? Number($('#pq').value) : isPack ? p.packQty : 1;
    const bad = m => { $('#sheet .err').textContent = m; };
    if (n.value === '' || !Number.isInteger(v) || v < 0 || v * q > 9999) return bad('수량을 확인해 주세요.');
    if (pk && (!Number.isInteger(q) || q < 2)) return bad('상자에 몇 개 들었는지 넣어 주세요.');
    if (pk && p.pack) return bad(MSG.HAS_PACK);
    const job = { action: 'save', id: newId(), code: p.code, barcode: bc, count: v * q, mode, packQty: pk ? q : 0 };
    push(job); closeSheet(); drawChips();
    toast(`${full(p)} ${v * q}개 저장했어요`, () => {
      Object.assign(p, job.prev, { units: [...job.prev.units] });
      push({ action: 'undo', id: job.id }); drawChips();
    });
  };
}
function showProduct(p) {
  if (!isDone(p) && !p.pack) return want(p) ? askAbsent([p]) : toast('박스 바코드를 찍으면 연결돼요');
  openSheet(`<h2>${esc(lineKey(p))} ${esc(full(p))}</h2><p class="sub">${p.count ?? 0}개 셌어요<br><span class="code">${p.units.map(esc).join('<br>')}${p.pack ? `<br>${esc(p.pack)} (${p.packQty}개 상자)` : ''}</span></p>
    <div class="stack"><button class="big" id="x">닫기</button><button class="big warn" id="un">잘못 연결했어요. 비우고 다시 찍기</button></div>`);
  $('#x').onclick = closeSheet;
  $('#un').onclick = () => { push({ action: 'unlink', id: newId(), code: p.code }); closeSheet(); drawChips(); toast(`${full(p)} 등록을 비웠어요`); };
}
function askAbsent(list) {
  const one = list.length === 1;
  openSheet(`<h2>${one ? `${esc(full(list[0]))}, 수납장에 없어요?` : `남은 ${list.length}개가 수납장에 없어요?`}</h2>
    <p class="sub">${one ? '있으면 박스 바코드를 찍어 주세요.' : esc(list.map(full).join(', '))}<br>없는 걸로 해 두면 할 일에서 빠지고, 나중에 들어오면 그때 찍으면 돼요.</p>
    <div class="stack"><button class="big" id="ok">없는 걸로 할게요</button><button class="big soft" id="x">닫기</button></div>`);
  $('#x').onclick = closeSheet;
  $('#ok').onclick = () => {
    const codes = list.map(p => p.code);
    push({ action: 'absent', id: newId(), codes, on: true }); closeSheet(); drawChips();
    toast(one ? `${full(list[0])} 뺐어요` : `${list.length}개 뺐어요`, () => { push({ action: 'absent', id: newId(), codes, on: false }); drawChips(); });
  };
}
function askNumber() {
  openSheet(`<h2>바코드 숫자를 넣어 주세요</h2><p class="sub">막대 아래에 적힌 숫자예요.</p><form><label class="f"><input id="bc" inputmode="numeric" autocomplete="off" maxlength="48" aria-label="바코드 숫자"></label><p class="err" role="alert"></p><button class="big">확인</button></form>`);
  $('#bc').focus();
  $('#sheet form').onsubmit = e => {
    e.preventDefault();
    const v = norm($('#bc').value.replace(/\s/g, ''));
    if (!/^[0-9A-Za-z][0-9A-Za-z.\-/]{3,47}$/.test(v)) { $('#sheet .err').textContent = '숫자를 다시 확인해 주세요.'; return; }
    if (/^\d{13}$/.test(v) && [...v].reduce((s, d, i) => s + d * (i % 2 ? 3 : 1), 0) % 10) { $('#sheet .err').textContent = '숫자 하나가 틀린 것 같아요. 다시 확인해 주세요.'; return; }
    onCode(v);
  };
}
function askNew(bc) {
  const l = inLine(), f = l.items[0];
  openSheet(`<h2>새 제품 추가</h2><p class="sub">${esc(l.name)}에 넣을게요. 가격은 나중에 시트에서 채워요.</p><form><label class="f">제품명이나 호수<input id="nm" maxlength="40" autocomplete="off"></label><p class="err" role="alert"></p><button class="big">추가하기</button></form>`);
  $('#nm').focus();
  $('#sheet form').onsubmit = e => {
    e.preventDefault();
    const name = $('#nm').value.replace(/\s+/g, ' ').replace(/^[\s=+@\-']+/, '').trim();
    if (!name) { $('#sheet .err').textContent = '이름을 넣어 주세요.'; return; }
    const brand = f.kind === '염모제' ? f.brand : '', ln = ['염모제', '판매품'].includes(f.kind) ? f.line : f.kind;
    const code = [brand, ln, name].map(x => x.replace(/\s+/g, '')).filter(Boolean).join('-');
    if (l.items.some(p => p.code === code || p.name.replace(/\s/g, '') === name.replace(/\s/g, ''))) { $('#sheet .err').textContent = '이미 목록에 있는 제품이에요.'; return; }
    push({ action: 'add', id: newId(), code, kind: f.kind, brand, line: ln, name });
    drawChips();
    const p = products.find(x => x.code === code);
    if (bc) askCount(p, bc); else { closeSheet(); toast(`${name} 추가했어요. 이제 찍어 주세요`); }
  };
}
let toastT;
function toast(msg, undo) {
  const t = $('#toast'); clearTimeout(toastT);
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>되돌리기</button>' : ''}`;
  if (undo) $('button', t).onclick = () => { t.classList.remove('on'); undo(); };
  t.classList.add('on');
  toastT = setTimeout(() => t.classList.remove('on'), undo ? 6000 : 3000);
}

/* ---------- 카메라 ---------- */
let stream = null, camRun = 0, last = '', hits = 0, audio = null, wake = null;
const canvas = document.createElement('canvas');
ZXingWASM.prepareZXingModule({ overrides: { locateFile: f => f.endsWith('.wasm') ? 'zxing_reader.wasm' : f } });
const READ = { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code128', 'Code39', 'ITF'], tryHarder: true, tryInvert: false, maxNumberOfSymbols: 1 };
document.addEventListener('pointerdown', () => { try { audio ??= new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch { /* 소리 없이 */ } });
function beep() {
  if (navigator.vibrate) navigator.vibrate(40);
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain();
  o.frequency.value = 1320; g.gain.setValueAtTime(.15, audio.currentTime); g.gain.exponentialRampToValueAtTime(.001, audio.currentTime + .12);
  o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + .12);
}
function camMsg(t) {
  const c = $('.cam'); if (!c) return;
  c.insertAdjacentHTML('beforeend', `<p class="msg">${esc(t)}<button>다시 켜기</button></p>`);
  $('.msg button', c).onclick = () => { $('.msg', c).remove(); startCam(); };
}
async function startCam() {
  stopCam();
  const run = ++camRun;
  if (!navigator.mediaDevices?.getUserMedia) return camMsg('이 창에서는 카메라를 쓸 수 없어요. 크롬이나 사파리에서 열어 주세요.');
  let s;
  try { s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } }); }
  catch (e) { return run === camRun && camMsg(e.name === 'NotAllowedError' ? '카메라가 막혀 있어요. 브라우저 설정에서 카메라를 허용해 주세요.' : '카메라를 켜지 못했어요. 다른 앱이 쓰고 있는지 확인해 주세요.'); }
  const v = $('.cam video');
  if (run !== camRun || !v) return s.getTracks().forEach(t => t.stop());
  stream = s; v.srcObject = s;
  v.play().catch(() => {});
  const track = s.getVideoTracks()[0], cap = track.getCapabilities?.() || {};
  track.onended = () => { if (run === camRun) camMsg('카메라가 꺼졌어요.'); };
  if (cap.focusMode?.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
  if (cap.torch) {
    let on = false;
    $('.cam').insertAdjacentHTML('beforeend', '<button class="torch" aria-pressed="false">손전등</button>');
    $('.torch').onclick = () => { on = !on; $('.torch').setAttribute('aria-pressed', on); track.applyConstraints({ advanced: [{ torch: on }] }).catch(() => {}); };
  }
  try { wake = await navigator.wakeLock?.request('screen'); } catch { /* 화면 꺼짐 방지 미지원 */ }
  loop(run, v);
}
function stopCam() { camRun++; stream?.getTracks().forEach(t => t.stop()); stream = null; wake?.release?.().catch(() => {}); wake = null; }
async function loop(run, v) {
  while (run === camRun) {
    if (!paused && v.videoWidth && !document.hidden) {
      try {
        const text = await readFrame(v);
        if (run !== camRun) return;
        if (text && !paused) {
          hits = text === last ? hits + 1 : 1; last = text;
          if (hits >= 2) {   // 두 번 연속 같은 값일 때만 받아들인다
            hits = 0; beep();
            const a = $('.aim'); a.classList.add('hit'); setTimeout(() => a.classList.remove('hit'), 400);
            onCode(text);
          }
        }
      } catch (e) { console.error(e); if (run === camRun) camMsg('바코드 인식 기능을 불러오지 못했어요.'); return; }
    }
    await new Promise(f => setTimeout(f, 60));
  }
}
/** 화면에 보이는 네모 부분만 잘라서 읽는다. 옆 박스 바코드가 읽히는 것을 막는다 */
async function readFrame(v) {
  const box = v.getBoundingClientRect(), a = $('.aim').getBoundingClientRect(), k = Math.max(box.width / v.videoWidth, box.height / v.videoHeight);
  const x = (a.left - box.left + (v.videoWidth * k - box.width) / 2) / k, y = (a.top - box.top + (v.videoHeight * k - box.height) / 2) / k;
  const w = a.width / k, h = a.height / k, z = Math.min(1, 1200 / w);
  canvas.width = Math.round(w * z); canvas.height = Math.round(h * z);
  const c = canvas.getContext('2d', { willReadFrequently: true });
  c.drawImage(v, x, y, w, h, 0, 0, canvas.width, canvas.height);
  const r = await ZXingWASM.readBarcodes(c.getImageData(0, 0, canvas.width, canvas.height), READ);
  return r[0]?.isValid ? r[0].text : '';
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (screen === 'scan' && (!stream || stream.getVideoTracks()[0].readyState === 'ended')) { $('.msg')?.remove(); startCam(); }
  if (screen !== 'login') refresh();
});
setInterval(() => { if (screen !== 'login' && !document.hidden && !queue.length && $('#sheet').hidden) refresh(); }, 45000);

if (me.pin && window.API_URL) { $('#app').innerHTML = '<div class="login"><h1>불러오는 중</h1></div>'; enter(); } else render();
