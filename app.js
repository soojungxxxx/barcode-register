'use strict';
/* ---------- 화면 이동 ---------- */
const ICON_BACK = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
const icon = d => `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON_SCAN = icon('<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 9v6M12 9v6M16 9v6"/>');
const TABS = [
  ['home', '홈', icon('<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>')],
  ['stock', '재고', icon('<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>')],
  ['mine', '내 정산', icon('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>')],
  ['admin', '관리', icon('<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>')]
];
const DRAW = { home: drawHome, stock: drawStock, mine: drawMine, admin: drawAdmin, take: drawTake, check: drawCheck, scan: drawScan, bills: drawBills, todo: drawTodo, staff: drawStaff, inbound: drawInbound, recv: drawRecv };
const PARENT = { take: 'home', check: 'admin', scan: 'check', bills: 'admin', todo: 'admin', staff: 'admin', inbound: 'admin', recv: 'inbound' };
const isTab = s => !PARENT[s];
/** 이 폰에만 있는 기록이 남아 있으면 옛 화면에서 마저 끝내게 한다 */
const settled = () => !queue.length && !issues.length && !recv && !basket.length;
function drawMoved() {
  stopCam(); closeSheet(); screen = 'moved'; $('#tabs').hidden = true; $('#app').className = '';
  $('#app').innerHTML = `<div class="login"><h1>앱 주소가 바뀌었어요</h1><p class="sub">새 주소에서 쓰던 이름과 비밀번호로 로그인해 주세요. 재고와 정산 기록은 그대로 있어요.</p>
    <div class="stack"><a class="big" href="${esc(window.MOVED_TO)}" style="text-align:center;text-decoration:none">새 주소로 가기</a><button class="big soft" id="cp">주소 복사</button></div>
    <p class="fine">홈 화면에 추가해 쓰셨다면 새 주소를 사파리나 크롬에서 열고 홈 화면에 다시 추가해 주세요. 옛 아이콘은 지워도 돼요.</p></div>`;
  $('#cp').onclick = async () => { try { await navigator.clipboard.writeText(window.MOVED_TO); toast('복사했어요'); } catch { toast(window.MOVED_TO); } };
}
function render() {
  if (swapVersion()) return;
  if (settled()) return drawMoved();
  if (!data) return drawLogin();
  if (['admin', 'check', 'scan', 'bills', 'todo', 'staff', 'inbound', 'recv'].includes(screen) && !me().admin) screen = 'home';
  $('#tabs').hidden = !isTab(screen);
  $('#tabs').innerHTML = TABS.filter(t => t[0] !== 'admin' || me().admin).map(([k, n, i]) =>
    `<button data-tab="${k}" ${k === screen ? 'aria-current="page"' : ''}>${i}<span>${n}</span>${k === 'admin' && todoCount() ? '<i aria-label="확인할 것 있음"></i>' : ''}</button>`).join('');
  $$('[data-tab]').forEach(b => b.onclick = () => { screen = b.dataset.tab; render(); scrollTo(0, 0); });
  $('#app').classList.toggle('tabbed', isTab(screen));
  $('#app').classList.toggle('camera', ['take', 'scan', 'recv'].includes(screen));
  DRAW[screen](); paintSync();
}
/** 새 데이터를 받았을 때. 카메라나 입력 중인 화면은 필요한 곳만 바꾼다 */
function redraw() {
  if (!data || screen === 'moved') return;
  if (settled() && isTab(screen) && $('#sheet').hidden) return drawMoved();
  if (screen === 'scan') drawChips(); else if (screen === 'take') drawBasket(); else if (screen === 'recv') drawRows();
  else if ($('#sheet').hidden && document.activeElement?.tagName !== 'INPUT') render();
}
function go(s) { if (!isTab(s)) history.pushState({ s }, ''); screen = s; closeSheet(); render(); scrollTo(0, 0); }
addEventListener('popstate', () => { if (PARENT[screen]) { stopCam(); screen = PARENT[screen]; closeSheet(); render(); scrollTo(0, 0); } });
const top_ = t => `<div class="top"><h2>${esc(t)}</h2><button class="sync" id="sync"></button></div>`;
const subTop = t => `<div class="top"><button class="back" aria-label="뒤로">${ICON_BACK}</button><h2 style="flex:1">${esc(t)}</h2><button class="sync" id="sync"></button></div>`;
function bindTop() { if ($('.back')) $('.back').onclick = () => history.back(); if ($('#sync')) $('#sync').onclick = refresh; }
async function refresh() {
  checkVersion();
  if (queue.length) return pump();
  try { await load(); } catch { offline = true; }
  redraw(); paintSync();
}

/* ---------- 로그인 ---------- */
function signOut(msg) { stopCam(); token = ''; data = null; products = []; store.del('token'); store.del('data'); closeSheet(); $('#tabs').hidden = true; drawLogin(msg); }
const pw = (name, label, auto) => `<label class="f">${label}<input name="${name}" type="password" inputmode="numeric" maxlength="6" autocomplete="${auto}" required></label>`;
function drawLogin(err = '') {
  if (settled()) return drawMoved();
  screen = 'login';
  $('#app').className = '';
  $('#app').innerHTML = `<form class="login"><h1>플래그십 재고</h1><p class="sub">처음이면 관리자가 알려준 6자리 코드를 넣어 주세요.</p>
    <label class="f">이름<input name="who" autocomplete="username" maxlength="20" required value="${esc(store.get('name', ''))}"></label>
    ${pw('pass', '비밀번호 또는 첫 로그인 코드', 'current-password')}<p class="err" role="alert">${esc(err)}</p><button class="big">로그인</button></form>`;
  $('form').onsubmit = async e => {
    e.preventDefault();
    const name = e.target.who.value.trim(), pass = e.target.pass.value.trim(), b = $('.big');
    b.disabled = true; b.textContent = '확인하는 중';
    let r; try { r = await call({ action: 'login', name, pass }); } catch { r = { error: 'NET' }; }
    if (r.first) return drawClaim(name, pass);
    if (!r.ok) { b.disabled = false; b.textContent = '로그인'; $('.err').textContent = r.error === 'NET' ? '연결하지 못했어요. 인터넷을 확인해 주세요.' : MSG[r.error] || MSG.SERVER; return; }
    await enter(name, r.token);
  };
}
function drawClaim(name, code) {
  $('#app').innerHTML = `<form class="login"><h1>${esc(name)}님,<br>비밀번호를 정해 주세요</h1><p class="sub">숫자 6자리예요. 이 폰에서는 다시 묻지 않아요.</p>
    ${pw('a', '새 비밀번호', 'new-password')}${pw('b', '한 번 더', 'new-password')}<p class="err" role="alert"></p><button class="big">시작하기</button></form>`;
  $('form').a.focus();
  $('form').onsubmit = async e => {
    e.preventDefault();
    const a = e.target.a.value, bad = m => { $('.err').textContent = m; }, b = $('.big');
    if (!/^\d{6}$/.test(a)) return bad('숫자 6자리로 넣어 주세요.');
    if (a !== e.target.b.value) return bad('두 번호가 달라요.');
    b.disabled = true;
    let r; try { r = await call({ action: 'claim', name, pass: code, newPass: a }); } catch { r = {}; }
    if (!r.ok) { b.disabled = false; return bad(MSG[r.error] || MSG.SERVER); }
    await enter(name, r.token);
  };
}
async function enter(name, t) {
  token = t; store.set('token', t); store.set('name', name);
  const old = store.get('owner', '');
  if (old && old !== t.split('.')[0]) { queue = []; issues = []; store.set('queue', []); store.set('issues', []); }   // 다른 사람이 남긴 기록을 내 이름으로 보내지 않는다
  if (old && old !== t.split('.')[0]) { recv = null; saveRecv(); }
  store.set('owner', t.split('.')[0]);
  $('#app').innerHTML = '<div class="login"><h1>불러오는 중</h1></div>';
  let r; try { r = await load(); } catch { r = null; }
  if (!r) return drawLogin('연결하지 못했어요. 다시 해 주세요.');
  if (!r.ok) return data || drawLogin(MSG[r.error] || MSG.SERVER);
  screen = 'home'; render(); pump();
}

/* ---------- 홈 ---------- */
const groupOuts = list => { const m = new Map(); list.forEach(o => { if (!m.has(o.id)) m.set(o.id, []); m.get(o.id).push(o); }); return [...m.values()]; };
const cost = o => o.kind === '구매' ? (o.price ?? products.find(p => p.code === o.code)?.price ?? null) : 0;
const itemsText = l => l.map(o => `${nameOf(o.code)} ${o.n}개`).join(', ');
const sumText = l => l.some(o => cost(o) === null) ? '가격 확인 중' : won(l.reduce((s, o) => s + cost(o) * o.n, 0));
const myBill = w => data.bills.find(b => b.week === w && b.staff === me().id);
function drawHome() {
  const b = myBill(data.week), late = data.bills.filter(x => x.staff === me().id && x.week < data.week && x.sum - x.paid > 0);
  const ask = groupOuts(data.outs.filter(o => o.user === me().id && o.state === '확인중' && o.taker !== me().id));
  const today = groupOuts(data.outs.filter(o => o.day === data.today && o.taker === me().id && o.state !== '취소')).reverse();
  $('#app').innerHTML = `<div class="top"><span class="sub">${esc(me().name)}님</span><button class="sync" id="sync"></button></div>
    <div class="card bad"><b>앱 주소가 바뀌었어요</b><p class="sub">이 폰에 아직 끝나지 않은 기록이 있어요. ${recv ? '확인하던 택배를 저장하거나 지우면' : issues.length ? '아래 저장 안 된 기록을 확인하면' : '저장이 끝나면'} 새 주소를 알려 드릴게요.</p></div>
    <button class="take" id="take">${ICON_SCAN}<span><b>꺼내기</b><em>박스 바코드를 찍어요</em></span></button>
    ${issues.map((x, i) => `<div class="card bad"><b>저장 안 됨</b><p class="sub">${esc(issueText(x))}</p><button class="link" data-issue="${i}">확인했어요</button></div>`).join('')}
    ${late.map(x => `<button class="card row2" data-mine><span><b>${weekName(x.week)} 입금 전이에요</b><em>${weekSpan(x.week)}</em></span><strong class="red">${won(x.sum - x.paid)}</strong></button>`).join('')}
    ${ask.map(l => `<div class="card"><b>${esc(l[0].takerName)}님이 대신 꺼냈어요</b><p class="sub">${esc(itemsText(l))}<br>${l[0].kind === '구매' ? sumText(l) : '미리 주문한 제품이라 0원'}</p>
      <div class="two"><button class="big soft" data-no="${esc(l[0].id)}">아니에요</button><button class="big" data-yes="${esc(l[0].id)}">맞아요</button></div><p class="fine">답하지 않으면 오늘이 지나고 확정돼요.</p></div>`).join('')}
    <button class="card due" data-mine><span class="sub">이번 주 낼 금액</span><strong class="num">${won(b ? b.sum : 0)}</strong>
      <span class="sub">${b && b.noPrice ? `가격 확인 중인 제품 ${b.noPrice}개는 빠져 있어요. ` : ''}${md(addDays(data.week, 7))} 월요일에 입금해요</span></button>
    ${today.length ? `<p class="sec">오늘 꺼낸 것</p><div class="list">${today.map(outRow).join('')}</div>` : ''}
    <button class="link quiet" id="out">로그아웃</button>`;
  bindTop(); bindOut();
  $('#take').onclick = () => go('take');
  $('#out').onclick = () => {
    if (queue.length) return toast('아직 저장 중인 것이 있어요. 잠시 후 다시 해 주세요');
    call({ action: 'logout' }).catch(() => {}); signOut();
  };
  $$('[data-mine]').forEach(x => x.onclick = () => { screen = 'mine'; render(); scrollTo(0, 0); });
  $$('[data-issue]').forEach(x => x.onclick = () => { issues.splice(+x.dataset.issue, 1); store.set('issues', issues); render(); });
  const say = (id, yes) => { push({ action: 'answer', id: newId(), target: id, yes }); render(); toast(yes ? '확인했어요' : '관리자에게 알렸어요. 금액에서 뺐어요'); };
  $$('[data-yes]').forEach(x => x.onclick = () => say(x.dataset.yes, true));
  $$('[data-no]').forEach(x => x.onclick = () => say(x.dataset.no, false));
}
function issueText(x) {
  const o = products.find(q => q.code === x.by);
  if (x.error === 'TAKEN') return `${nameOf(x.code)}: 이 바코드는 ${o ? longName(o) : x.by}에 이미 연결돼 있어요. 박스를 다시 확인해 주세요.`;
  const what = x.action === 'take' ? '꺼내기: ' + x.items.map(i => `${nameOf(i.code)} ${i.n}개`).join(', ') + '. ' : x.action === 'receive' ? '택배 입고: ' + x.items.map(i => `${nameOf(i.code)} ${i.n}개`).join(', ') + '. ' : x.code ? nameOf(x.code) + ': ' : '';
  return what + (MSG[x.error] || '다시 해 주세요.');
}
const who = o => o.kind === '매장' ? '매장에서 사용' : o.user === o.taker ? '' : `${o.takerName}님이 ${o.userName}님 대신`;
const tag = l => ({ 확인중: '확인 기다리는 중', 아니에요: '관리자 확인 중', 취소: '취소함' }[l[0].state] || '');
function outRow(l) {
  const o = l[0], bits = [o.at, who(o), o.kind === '주문분' ? '미리 주문한 제품' : '', tag(l)].filter(Boolean).join(' · ');
  return `<button class="row out ${o.state === '취소' ? 'off' : ''}" data-out="${esc(o.id)}"><span class="l">${l.map(x => `<b>${esc(nameOf(x.code))} <i>${x.n}개</i></b>`).join('')}<em>${esc(bits)}</em></span><strong>${o.kind === '구매' ? sumText(l) : '0원'}</strong></button>`;
}
function bindOut() { $$('[data-out]').forEach(b => b.onclick = () => showOut(b.dataset.out)); }
function showOut(id) {
  const l = data.outs.filter(o => o.id === id), o = l[0];
  const paid = data.bills.some(b => b.week === o.week && b.staff === o.user && b.paid), can = o.state !== '취소' && !paid && (me().admin || (o.taker === me().id && o.day === data.today));
  openSheet(`<h2>${md(o.day)} ${esc(o.at)}</h2><p class="sub">꺼낸 사람 ${esc(o.takerName)} · 쓴 사람 ${esc(o.userName)}${tag(l) ? ' · ' + tag(l) : ''}</p>
    ${l.map(x => `<div class="row"><span class="l"><b>${esc(nameOf(x.code))}</b><em>${x.n}개</em></span><strong>${cost(x) === null ? '가격 확인 중' : won(cost(x) * x.n)}</strong></div>`).join('')}
    <div class="stack" style="margin-top:16px">${can ? '<button class="big warn" id="c">취소하고 수납장에 넣었어요</button>' : ''}<button class="big soft" id="x">닫기</button></div>`);
  $('#x').onclick = closeSheet;
  if (can) $('#c').onclick = () => { push({ action: 'cancel', id: newId(), target: id }); closeSheet(); render(); toast('취소했어요. 재고를 되돌렸어요'); };
}

/* ---------- 꺼내기 ---------- */
let basket = [];
function drawTake() {
  $('#app').innerHTML = subTop('꺼내기') + `<div class="cam"><video playsinline muted autoplay></video><div class="aim"></div><p>꺼낸 박스의 바코드를 비춰 주세요</p></div>
    <div class="under"><span class="sub" id="cnt"></span><button class="link" id="find">이름으로 찾기</button></div><div id="basket"></div><div class="dock"><button class="big" id="next"></button></div>`;
  bindTop();
  $('#find').onclick = () => findProduct('');
  $('#next').onclick = askUser;
  drawBasket();
  startCam(bc => {
    if (sharing(bc).length) return choose(bc, p => p.count > 0, p => { closeSheet(true); addBasket(p, p.pack === bc ? p.packQty : 1); }, () => findProduct(''));
    const mine = basket.find(b => b.links && b.links.includes(bc)), p = mine ? products.find(x => x.code === mine.code) : findBarcode(bc);
    if (p) return addBasket(p, p.pack === bc ? p.packQty : 1);
    findProduct(bc);
  });
}
/** bc: 이번에 처음 찍힌 바코드. 꺼내기를 마치면 이 제품과 연결된다 */
function addBasket(p, n, bc) {
  let x = basket.find(b => b.code === p.code);
  if (x) x.n = Math.min(999, x.n + n); else basket.unshift(x = { code: p.code, n, links: [] });
  if (bc) x.links.push(bc);
  drawBasket(p.code);
}
const basketSum = () => basket.reduce((s, b) => s + (products.find(p => p.code === b.code)?.price || 0) * b.n, 0);
function drawBasket(flash) {
  const n = basket.reduce((s, b) => s + b.n, 0);
  $('#cnt').textContent = n ? `${n}개 담았어요` : '아직 담은 게 없어요';
  $('#basket').className = n ? 'list' : '';
  $('#basket').innerHTML = !n ? '<p class="sub empty">박스를 찍으면 여기에 담겨요.</p>' : basket.map(b => {
    const p = products.find(x => x.code === b.code); if (!p) return '';
    return `<div class="row item ${flash === b.code ? 'flash' : ''}"><span class="l"><b>${esc(longName(p))}</b><em>${p.price === null ? '가격 확인 중' : won(p.price)}${p.count !== null && b.n > p.count ? ` · <u>장부에는 ${Math.max(0, p.count)}개</u>` : ''}${b.links.length ? '<br>바코드도 같이 등록해요' : ''}</em></span>
      <span class="mini"><button data-d="-1" data-c="${esc(b.code)}" aria-label="${esc(longName(p))} 하나 빼기">−</button><b>${b.n}</b><button data-d="1" data-c="${esc(b.code)}" aria-label="${esc(longName(p))} 하나 더하기">+</button></span></div>`;
  }).join('');
  $('#next').disabled = !n; $('#next').textContent = n ? `다음 · ${n}개 ${won(basketSum())}` : '다음';
  $$('#basket [data-d]').forEach(b => b.onclick = () => {
    const x = basket.find(y => y.code === b.dataset.c); x.n = Math.min(999, x.n + Number(b.dataset.d));
    if (x.n < 1) basket = basket.filter(y => y !== x);
    drawBasket();
  });
}
const flat = s => s.toLowerCase().replace(/[\s·\-/().]/g, '');
const search = (q, list) => { const w = q.trim().split(/\s+/).map(flat).filter(Boolean); return list.filter(p => { const t = flat(`${p.brand}${p.line}${p.name}${p.vol}${p.kind}`); return w.every(x => t.includes(x)); }); };
function findProduct(bc) {
  openSheet(`<h2>${bc ? '처음 보는 바코드예요' : '이름으로 찾기'}</h2><p class="sub">${bc ? '박스에 적힌 브랜드와 호수로 찾아 주세요. 한 번만 하면 다음부터는 찍기만 하면 돼요.' : '브랜드와 호수를 같이 넣으면 빨라요. 예: 밀본 7nb'}</p>
    <label class="f"><input id="q" autocomplete="off" placeholder="제품 이름이나 호수" aria-label="제품 이름이나 호수"></label><div id="res"></div><button class="big soft" id="x">닫기</button>`);
  $('#x').onclick = closeSheet;
  const show = () => {
    const q = $('#q').value, r = q.trim() ? search(q, products) : [];
    r.sort((a, b) => (bc ? (a.units.length > 0) - (b.units.length > 0) : 0) || (b.count || 0) - (a.count || 0));
    $('#res').innerHTML = r.slice(0, 30).map(p => `<button class="row" data-code="${esc(p.code)}"><b>${esc(longName(p))}</b><span>${p.count === null ? '' : `${Math.max(0, p.count)}개 있음`}</span></button>`).join('') || (q.trim() ? '<p class="sub" style="margin-bottom:16px">찾는 제품이 없어요. 관리자에게 알려 주세요.</p>' : '');
    $$('#res [data-code]').forEach(b => b.onclick = () => {
      const p = products.find(x => x.code === b.dataset.code);
      if (bc) sureProduct(p, bc); else { closeSheet(true); addBasket(p, 1); }
    });
  };
  $('#q').oninput = show; $('#q').focus();
}
/** 잘못 연결하면 다음 사람부터 틀리게 찍히므로 한 번 더 묻는다 */
function sureProduct(p, bc) {
  openSheet(`<h2>${esc(longName(p))}, 맞아요?</h2><p class="sub">${p.vol ? esc(p.vol) + '<br>' : ''}박스에 적힌 브랜드와 호수가 같은지 봐 주세요.${p.units.length ? '<br><b>이 제품에는 다른 바코드가 이미 있어요.</b>' : ''}</p>
    <div class="stack"><button class="big" id="ok">맞아요, 담기</button><button class="big soft" id="x">다시 고르기</button></div>`);
  $('#ok').onclick = () => { closeSheet(true); addBasket(p, 1, bc); };
  $('#x').onclick = () => findProduct(bc);
}
function askUser() {
  let user = me().id;
  const others = data.staff.filter(s => s.id !== me().id).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  openSheet(`<h2>누가 쓰나요?</h2><div class="pickuser" role="radiogroup" aria-label="쓰는 사람">
      <button role="radio" data-u="me">나 (${esc(me().name)})</button><button role="radio" data-u="other">다른 분 대신</button><button role="radio" data-u="STORE">매장에서 써요</button></div>
    <div class="chips" id="others" hidden>${others.map(s => `<button class="chip" data-s="${s.id}">${esc(s.name)}</button>`).join('')}</div>
    <label class="check" id="ordw"><input type="checkbox" id="ord"><span>미리 주문해 둔 제품이에요 (0원)</span></label>
    <p class="total"><span>낼 금액</span><strong id="tot"></strong></p><p class="sub" id="hint"></p><p class="err" role="alert"></p>
    <div class="stack"><button class="big" id="ok">꺼내기</button><button class="big soft" id="x">취소</button></div>`);
  let mode = 'me';
  const paint = () => {
    $$('[data-u]').forEach(b => b.setAttribute('aria-checked', b.dataset.u === mode));
    $('#others').hidden = mode !== 'other'; $('#ordw').hidden = mode === 'STORE';
    $$('[data-s]').forEach(b => b.setAttribute('aria-pressed', b.dataset.s === user));
    $('#tot').textContent = won(mode === 'STORE' || $('#ord').checked ? 0 : basketSum());
    const s = others.find(x => x.id === user);
    $('#hint').textContent = mode === 'STORE' ? '교육이나 매장 시술용이에요. 매장 비용으로 남아요.' : mode === 'other' ? (s ? `${s.name}님에게 확인 요청이 가요.` : '쓰는 분을 골라 주세요.') : '';
    $('#sheet .err').textContent = '';
  };
  $$('[data-u]').forEach(b => b.onclick = () => { mode = b.dataset.u; user = mode === 'me' ? me().id : mode === 'STORE' ? 'STORE' : ''; paint(); });
  $$('[data-s]').forEach(b => b.onclick = () => { user = b.dataset.s; paint(); });
  $('#ord').onchange = paint; $('#x').onclick = closeSheet; paint();
  $('#ok').onclick = () => {
    if (!user) { $('#sheet .err').textContent = '쓰는 분을 골라 주세요.'; return; }
    const job = { action: 'take', id: newId(), items: basket.map(b => ({ code: b.code, n: b.n })), user, order: mode !== 'STORE' && $('#ord').checked }, n = basket.reduce((s, b) => s + b.n, 0);
    const links = basket.flatMap(b => b.links.map(bc => ({ code: b.code, bc })));
    push(job);
    links.forEach((l, i) => push({ action: 'link', id: `${job.id}l${i}`, code: l.code, barcode: l.bc }));
    basket = []; closeSheet(); history.back();
    toast(`${n}개 꺼냈어요`, () => { push({ action: 'cancel', id: newId(), target: job.id }); redraw(); });
  };
}

/* ---------- 재고 ---------- */
let stockQ = '', stockF = 'all';
const low = p => p.count > 0 && p.base > 0 && p.count < p.base;
function drawStock() {
  const seen = products.filter(p => p.count !== null);
  $('#app').innerHTML = top_('재고') + (seen.length ? `<div class="find"><label class="f"><input id="q" type="search" autocomplete="off" placeholder="제품 이름이나 호수" aria-label="재고 찾기" value="${esc(stockQ)}"></label>
    <div class="seg three">${[['all', '전체'], ['low', '부족'], ['out', '품절']].map(([k, t]) => `<button data-f="${k}" aria-pressed="${k === stockF}">${t}<i></i></button>`).join('')}</div></div><div id="list"></div>`
    : `<div class="empty"><h2>아직 센 재고가 없어요</h2><p class="sub">${me().admin ? '관리에서 재고 체크를 시작해 주세요.' : '관리자가 재고를 세면 여기에 보여요.'}</p></div>`);
  bindTop();
  if (!seen.length) return;
  const show = () => {
    const hit = search(stockQ, seen), is = { all: () => true, low, out: p => p.count <= 0 }, m = new Map();
    $$('[data-f]').forEach(b => { $('i', b).textContent = hit.filter(is[b.dataset.f]).length; });
    hit.filter(is[stockF]).forEach(p => { const k = lineKey(p); if (!m.has(k)) m.set(k, []); m.get(k).push(p); });
    const row = p => `<div class="row"><span class="l"><b>${esc(full(p))}</b><em>${p.price === null ? '가격 확인 중' : won(p.price)}</em></span>
      <span class="have">${p.count <= 0 ? '<i class="tag red">품절</i>' : `${low(p) ? '<i class="tag amber">부족</i>' : ''}<strong>${p.count}개</strong>`}${p.base > 0 && p.count < p.base ? `<em>기준 ${p.base}개</em>` : ''}</span></div>`;
    $('#list').innerHTML = [...m].map(([k, l]) => `<p class="sec">${esc(k)}</p><div class="list">${l.map(row).join('')}</div>`).join('') || '<p class="sub empty">해당하는 제품이 없어요.</p>';
  };
  $('#q').oninput = e => { stockQ = e.target.value; show(); };
  $$('[data-f]').forEach(b => b.onclick = () => { stockF = b.dataset.f; $$('[data-f]').forEach(x => x.setAttribute('aria-pressed', x === b)); show(); });
  show();
}

/* ---------- 내 정산 ---------- */
const weekOuts = (staff, w) => groupOuts(data.outs.filter(o => o.week === w && o.user === staff)).reverse();
const BILL_TAG = { '입금 전': ['red', '입금 전'], '입금 확인했어요': ['green', '입금 확인'] };
const billTag = b => { const [c, t] = BILL_TAG[billState(b)] || ['', '진행 중']; return `<i class="tag ${c}">${t}</i>`; };
const billState = b => b.week === data.week ? '아직 진행 중' : b.sum === b.paid && !b.noPrice ? '입금 확인했어요' : '입금 전';
function drawMine() {
  const mine = data.bills.filter(b => b.staff === me().id).map(b => b.week), weeks = [...new Set([data.week, ...mine])].sort().reverse();
  $('#app').innerHTML = top_('내 정산') + weeks.map(w => {
    const b = myBill(w) || { week: w, sum: 0, paid: 0, noPrice: 0 }, l = weekOuts(me().id, w);
    return `<section class="week"><div class="wh"><span><b>${weekName(w)}</b><em>${weekSpan(w)}</em></span><span class="r"><strong>${won(b.sum)}</strong>${billTag(b)}</span></div>
      ${l.length ? l.map(outRow).join('') : '<p class="sub">꺼낸 게 없어요.</p>'}</section>`;
  }).join('');
  bindTop(); bindOut();
}

/* ---------- 관리 ---------- */
const objections = () => groupOuts(data.outs.filter(o => o.state === '아니에요'));
const noPrices = () => [...new Set(data.outs.filter(o => billed(o) && cost(o) === null).map(o => o.code))];
const minus = () => products.filter(p => p.count !== null && p.count < 0);
const newLinks = () => data.links || [];
const todoCount = () => data ? objections().length + noPrices().length + minus().length + newLinks().length : 0;
const lateBills = () => data.bills.filter(b => b.week < data.week && b.sum !== b.paid);
const ADMIN_ICON = {
  todo: icon('<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.2l2.4 2.4 4.6-5"/>'), bills: icon('<rect x="3.5" y="6" width="17" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>'),
  inbound: icon('<path d="M3 6.5h11v10H3zM14 10h4l3 3v3.500h-7z"/><circle cx="7.500" cy="17.500" r="1.800"/><circle cx="17" cy="17.500" r="1.800"/>'), check: ICON_SCAN,
  staff: icon('<circle cx="9" cy="8.500" r="3.200"/><path d="M3 19c.6-3.300 2.900-5 6-5s5.400 1.700 6 5M15.500 5.700a3 3 0 0 1 0 5.600M17.500 14.500c1.900.7 3.100 2.200 3.500 4.500"/>')
};
function drawAdmin() {
  const must = products.filter(want), done = must.filter(isDone).length, late = lateBills(), now = data.bills.filter(b => b.week === data.week), t = todoCount(), waitN = total(waiting(), leftOf), shortN = total(shortLines(), leftOf);
  const item = (s, h, d, v, c = '') => `<button class="row" data-go="${s}">${ADMIN_ICON[s]}<span class="l"><b>${h}</b><em>${d}</em></span><strong class="${c}">${v}</strong></button>`;
  $('#app').innerHTML = top_('관리') + `<div class="hero"><p class="sub">이번 주 받을 금액</p><p class="num">${won(now.reduce((s, b) => s + b.sum, 0))}</p><p class="sub">${now.filter(b => b.sum).length}명이 꺼냈어요</p></div><p class="sec">처리할 일</p><div class="list">
    ${item('todo', '확인할 것', '새 바코드, 이의, 가격, 안 맞는 재고', t ? `${t}건` : '없음', t ? 'red' : '')}
    ${item('bills', '정산', late.length ? `지난 주 입금 전 ${late.length}건` : '입금 확인과 사람별 금액', late.length ? won(late.reduce((s, b) => s + b.sum - b.paid, 0)) : '', 'red')}
    ${data.orders ? item('inbound', '택배 입고', shortN ? `덜 온 제품 ${shortN}개` : '주문한 수량과 온 수량 맞추기', waitN ? `${waitN}개 대기` : '') : ''}</div><p class="sec">매장 관리</p><div class="list">
    ${item('check', '재고 체크', '바코드 등록과 개수 세기', `${done} / ${must.length}`)}
    ${item('staff', '직원', '계정, 권한, 첫 로그인 코드', `${data.staff.length}명`)}</div>`;
  bindTop(); $$('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
}
let billWeek = '';
function drawBills() {
  const oldest = data.bills.reduce((m, b) => b.week < m ? b.week : m, addDays(data.week, -28));
  if (!billWeek || billWeek > data.week) { const l = lateBills().map(b => b.week).sort(); billWeek = l.pop() || data.week; }
  const l = data.bills.filter(b => b.week === billWeek && (b.sum || b.paid || b.noPrice)).sort((a, b) => (b.sum - b.paid) - (a.sum - a.paid)), left = l.reduce((s, b) => s + b.sum - b.paid, 0);
  $('#app').innerHTML = subTop('정산') + `<div class="weeknav"><button id="prev" aria-label="이전 주" ${billWeek <= oldest ? 'disabled' : ''}>${ICON_BACK}</button><span><b>${weekName(billWeek)}</b><em>${weekSpan(billWeek)}</em></span><button id="nxt" class="flip" aria-label="다음 주" ${billWeek >= data.week ? 'disabled' : ''}>${ICON_BACK}</button></div>
    <div class="hero"><p class="sub">${billWeek === data.week ? '지금까지 합계' : '아직 안 들어온 금액'}</p><p class="num">${won(left)}</p></div>
    ${l.length ? `<div class="list">${l.map(b => `<button class="row" data-b="${esc(b.staff)}"><span class="l"><b>${esc(b.name)}</b>${b.noPrice ? `<em>가격 없는 제품 ${b.noPrice}개</em>` : ''}</span>${billTag(b)}<strong>${won(b.sum)}</strong></button>`).join('')}</div>` : '<p class="sub">꺼낸 사람이 없어요.</p>'}`;
  bindTop();
  $('#prev').onclick = () => { billWeek = addDays(billWeek, -7); render(); };
  $('#nxt').onclick = () => { billWeek = addDays(billWeek, 7); render(); };
  $$('[data-b]').forEach(x => x.onclick = () => showBill(l.find(b => b.staff === x.dataset.b)));
}
function showBill(b) {
  const due = b.sum - b.paid, past = b.week < data.week;
  openSheet(`<h2>${esc(b.name)}님 ${won(b.sum)}</h2><p class="sub">${weekSpan(b.week)} · ${billState(b)}${b.paid && due ? ` · 받은 금액 ${won(b.paid)}` : ''}</p>
    ${weekOuts(b.staff, b.week).map(outRow).join('')}
    <div class="stack" style="margin-top:16px">${past && due ? `<button class="big" id="pay">${won(due)} 입금 확인</button>` : ''}${b.paid ? '<button class="big warn" id="un">입금 확인 풀기</button>' : ''}<button class="big soft" id="x">닫기</button></div>`);
  $('#x').onclick = closeSheet; bindOut();
  const run = async (job, el, m) => { const r = await act({ week: b.week, staff: b.staff, ...job }, el); if (r.ok || r.error === 'CHANGED') { closeSheet(); render(); } if (r.ok) toast(m); };
  if ($('#pay')) $('#pay').onclick = e => run({ action: 'pay', sum: due }, e.target, `${b.name}님 입금을 확인했어요`);
  if ($('#un')) $('#un').onclick = e => run({ action: 'unpay' }, e.target, '입금 확인을 풀었어요');
}
function drawTodo() {
  const a = objections(), b = noPrices(), c = minus(), d = newLinks();
  $('#app').innerHTML = subTop('확인할 것') + (a.length + b.length + c.length + d.length ? '' : '<div class="empty"><h2>확인할 게 없어요</h2></div>') +
    a.map(l => `<div class="card"><b>${esc(l[0].userName)}님이 아니라고 했어요</b><p class="sub">${md(l[0].day)} ${esc(l[0].takerName)}님이 대신 꺼냄<br>${esc(itemsText(l))} · ${sumText(l)}</p><button class="big tint" data-r="${esc(l[0].id)}">누가 쓴 건지 정하기</button></div>`).join('') +
    (b.length ? `<div class="card"><b>가격이 없는 제품</b><p class="sub">${esc(b.map(nameOf).join(', '))}<br>제품마스터 시트의 가격 칸을 채우면 금액에 들어가요.</p></div>` : '') +
    (c.length ? `<div class="card"><b>장부보다 많이 꺼낸 제품</b><p class="sub">${esc(c.map(p => `${longName(p)} ${p.count}개`).join(', '))}<br>재고 체크에서 처음부터 다시 세어 주세요.</p></div>` : '');
  if (d.length) $('#app').insertAdjacentHTML('beforeend', `<div class="card"><b>꺼내면서 모인 바코드 ${d.length}개</b><p class="sub">제품과 바코드가 맞는지 확인해 주세요. 확인 전에도 찍을 수 있어요.</p>
    ${d.map(l => `<button class="row" data-l="${esc(l.id)}"><span class="l"><b>${esc(nameOf(l.code))}</b><em>${l.kind === '바코드 겹침' ? '다른 제품과 바코드가 겹쳐요 · ' : ''}${l.day ? md(l.day) + ' ' : ''}${esc(l.who)} · ${esc(l.bc)}</em></span></button>`).join('')}
    ${d.some(l => l.kind !== '바코드 겹침') ? '<button class="big tint" id="allok">모두 맞아요</button>' : ''}</div>`);
  if ($('#allok')) $('#allok').onclick = async e => { const r = await act({ action: 'linkCheck', targets: d.filter(l => l.kind !== '바코드 겹침').map(l => l.id), yes: true }, e.target); render(); if (r.ok) toast('바코드를 확인했어요'); };
  $$('[data-l]').forEach(x => x.onclick = () => showLink(d.find(l => l.id === x.dataset.l)));
  bindTop();
  $$('[data-r]').forEach(x => x.onclick = () => {
    const l = data.outs.filter(o => o.id === x.dataset.r), o = l[0];
    openSheet(`<h2>누가 쓴 거예요?</h2><p class="sub">고른 사람의 ${weekName(o.week)} 금액에 들어가요.</p><div class="chips">
      ${[{ id: 'STORE', name: '매장' }, ...data.staff].map(s => `<button class="chip" data-s="${s.id}">${esc(s.name)}${s.id === o.taker ? '<em>꺼낸 사람</em>' : ''}</button>`).join('')}</div>
      <div class="stack" style="margin-top:20px"><button class="big soft" id="x">닫기</button></div>`);
    $('#x').onclick = closeSheet;
    $$('#sheet [data-s]').forEach(s => s.onclick = async () => { $$('#sheet [data-s]').forEach(y => { y.disabled = true; }); const r = await act({ action: 'resolve', target: o.id, user: s.dataset.s }); closeSheet(); render(); if (r.ok) toast('정리했어요'); });
  });
}
function showLink(l) {
  const clash = l.kind === '바코드 겹침', o = clash && findBarcode(l.bc), take = l.id.replace(/l\d+$/, ''), has = data.outs.some(x => x.id === take && x.state !== '취소');
  openSheet(`<h2>${esc(nameOf(l.code))}</h2><p class="sub">${esc(l.who)}님이 연결함<br><span class="code">${esc(l.bc)}</span>${clash ? `<br>이 바코드는 ${esc(o ? longName(o) : '다른 제품')}에 이미 연결돼 있어요. 박스를 찾아 어느 쪽이 맞는지 봐 주세요.` : ''}</p>
    <div class="stack">${clash ? '<button class="big" id="yes">확인했어요</button>' : '<button class="big" id="yes">맞아요</button><button class="big warn" id="no">다른 제품이에요. 연결 풀기</button>'}<button class="big soft" id="x">닫기</button></div>`);
  $('#x').onclick = closeSheet;
  const run = async (yes, el) => {
    const r = await act({ action: 'linkCheck', targets: [l.id], yes }, el);
    if (!r.ok) return;
    closeSheet(); render(); toast(yes ? '확인했어요' : '연결을 풀었어요. 다음에 찍을 때 다시 골라요');
    if (!yes && has) showOut(take);   // 그때 꺼낸 기록도 틀린 제품으로 남아 있다
  };
  $('#yes').onclick = e => run(true, e.target);
  if ($('#no')) $('#no').onclick = e => run(false, e.target);
}
function drawStaff() {
  const l = [...data.staff].sort((a, b) => b.admin - a.admin || a.name.localeCompare(b.name, 'ko'));
  $('#app').innerHTML = subTop('직원') + `<p class="sub">이름을 누르면 첫 로그인 코드와 권한을 볼 수 있어요.</p>
    <div class="list" style="margin-top:14px">${l.map(s => `<button class="row" data-s="${s.id}"><b>${esc(s.name)}</b><span>${[s.admin ? '관리자' : '', s.code ? '로그인 전' : ''].filter(Boolean).join(' · ')}</span></button>`).join('')}</div>
    <button class="big soft" id="add" style="margin-top:20px">직원 추가</button>`;
  bindTop();
  $$('[data-s]').forEach(b => b.onclick = () => showStaff(b.dataset.s));
  $('#add').onclick = () => {
    openSheet(`<h2>직원 추가</h2><p class="sub">쌤과 스태프 모두 같은 계정이에요.</p><form><label class="f">이름<input id="nm" maxlength="20" autocomplete="off"></label><p class="err" role="alert"></p><button class="big">추가하기</button></form>`);
    $('#nm').focus();
    $('#sheet form').onsubmit = async e => {
      e.preventDefault(); const name = $('#nm').value.trim();
      if (!name) { $('#sheet .err').textContent = '이름을 넣어 주세요.'; return; }
      const r = await act({ action: 'staffAdd', name }, $('#sheet .big')); if (!r.ok) return;
      render(); showStaff(r.id);
    };
  };
}
function showStaff(id) {
  const s = data.staff.find(x => x.id === id); if (!s) return closeSheet();
  openSheet(`<h2>${esc(s.name)}</h2><p class="sub">${s.admin ? '관리자예요. 재고 체크, 정산, 직원 관리를 할 수 있어요.' : '꺼내기, 재고 보기, 내 정산을 쓸 수 있어요.'}</p>
    ${s.code ? `<div class="card"><p class="sub">첫 로그인 코드</p><p class="codebig">${esc(s.code)}</p><button class="link" id="cp">안내 문구 복사</button></div>` : ''}
    <div class="stack"><button class="big soft" id="role">${s.admin ? '관리자에서 빼기' : '관리자로 지정'}</button>
    ${s.code ? '' : '<button class="big soft" id="reset">비밀번호 초기화</button>'}${id === me().id ? '' : '<button class="big warn" id="off">그만둔 직원으로 바꾸기</button>'}<button class="big soft" id="x">닫기</button></div>`);
  $('#x').onclick = closeSheet;
  if ($('#cp')) $('#cp').onclick = async () => {
    try { await navigator.clipboard.writeText(`플래그십 재고 앱이에요.\n${location.origin}${location.pathname}\n이름: ${s.name}\n첫 로그인 코드: ${s.code}\n아이폰은 사파리, 안드로이드는 크롬으로 열어 주세요.`); toast('복사했어요. 본인에게만 보내 주세요'); }
    catch { toast('복사하지 못했어요. 코드를 직접 알려 주세요'); }
  };
  const again = async (job, el, m) => { const r = await act({ staff: id, ...job }, el); if (r.ok) { render(); showStaff(id); toast(m); } };
  $('#role').onclick = e => again({ action: 'staffRole', admin: !s.admin }, e.target, '권한을 바꿨어요');
  if ($('#reset')) $('#reset').onclick = e => sure(e.target, '정말 초기화할까요? 다시 로그인해야 해요', () => again({ action: 'staffReset' }, e.target, '새 코드를 알려 주세요'));
  if ($('#off')) $('#off').onclick = e => sure(e.target, '정말 바꿀까요? 로그인이 막혀요', async () => { const r = await act({ action: 'staffOff', staff: id }, e.target); if (r.ok) { closeSheet(); render(); toast(`${s.name}님 계정을 멈췄어요`); } });
}
/** 한 번 더 눌러야 실행 */
function sure(btn, text, fn) { if (btn.dataset.sure) return fn(); btn.dataset.sure = 1; btn.textContent = text; }

/* ---------- 시작 ---------- */
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !data) return;
  if (['scan', 'take', 'recv'].includes(screen) && (!stream || stream.getVideoTracks()[0].readyState === 'ended')) { $('.msg')?.remove(); startCam(); }
  refresh();
});
setInterval(() => { if (data && !document.hidden && !queue.length && $('#sheet').hidden) refresh(); }, 45000);
(function start() {
  if (!token) return drawLogin();
  const saved = store.get('data', null);
  if (!saved) return enter(store.get('name', ''), token);
  // 지난번 화면을 먼저 보여 주고 뒤에서 새로 받는다
  setData(saved); queue.forEach(applyLocal); screen = 'home'; render();
  if (queue.length) pump(); else refresh();
})();
