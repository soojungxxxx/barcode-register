'use strict';
/* 택배 입고 (관리자): 주문한 수량과 실제로 온 수량을 바코드로 맞춘다 */
let recv = store.get('recv', null);   // 확인하던 택배. 앱을 닫아도 이어서 할 수 있게 폰에 남긴다
const saveRecv = () => recv ? store.set('recv', recv) : store.del('recv');
const ordersNow = () => data.orders || [];
const leftOf = o => o.state === '대기' ? Math.max(0, o.n - o.got) : 0;
const waiting = () => ordersNow().filter(o => leftOf(o));
const shortLines = () => waiting().filter(o => o.seen);   // 택배를 받아 확인했는데도 덜 온 것
const SRC = { W: '약제 주문표', B: '기준재고표', P: '점판 주문표', H: '직접 넣은 주문' };
const srcName = src => SRC[src[0]] || '주문';
const orderName = o => o.code ? nameOf(o.code) : o.raw;
const total = (l, f) => l.reduce((s, x) => s + f(x), 0);
/** 주문 하나를 브랜드별로 나눈 묶음. 브랜드마다 택배가 따로 오기 때문이다 */
function bundles(list) {
  const m = new Map();
  list.forEach(o => { const k = o.src + '|' + o.group; if (!m.has(k)) m.set(k, { key: k, src: o.src, day: o.day, group: o.group, lines: [] }); m.get(k).lines.push(o); });
  return [...m.values()].sort((a, b) => a.day === b.day ? a.src < b.src ? 1 : a.src > b.src ? -1 : a.group.localeCompare(b.group, 'ko') : a.day < b.day ? 1 : -1);
}
const bySrc = list => { const m = new Map(); list.forEach(b => { if (!m.has(b.src)) m.set(b.src, []); m.get(b.src).push(b); }); return [...m.values()]; };
const receipts = () => { const m = new Map(); (data.recvs || []).forEach(v => { if (!m.has(v.id)) m.set(v.id, []); m.get(v.id).push(v); }); return [...m.values()].reverse(); };
const missing = l => total(l, v => Math.max(0, v.want - v.n));

/* ---------- 주문 목록 ---------- */
function drawInbound() {
  const all = bundles(waiting()), short = shortLines(), done = receipts();
  $('#app').innerHTML = subTop('택배 입고') +
    (recv ? `<div class="card"><b>확인하던 택배가 있어요</b><p class="sub">지금까지 ${total(Object.values(recv.got), n => n) + total(Object.values(recv.hand), n => n)}개 확인했어요.</p>
      <div class="two"><button class="big soft" id="drop">지우기</button><button class="big" id="go">이어서 하기</button></div></div>`
      : `<div class="hero"><p class="sub">아직 안 온 제품</p><p class="num">${total(waiting(), leftOf)}<small>개</small></p>${all.length ? '<button class="big" id="start">택배 받기</button>' : '<p class="sub">주문을 먼저 가져오면 온 수량과 맞춰 볼 수 있어요.</p>'}</div>`) +
    `<button class="big ${all.length || recv ? 'soft' : ''}" id="add">주문 가져오기</button>` +
    (short.length ? `<p class="sec">덜 온 제품</p><div class="card"><b>${short.length}종 ${total(short, leftOf)}개가 덜 왔어요</b><p class="sub">${esc(short.slice(0, 4).map(o => `${orderName(o)} ${leftOf(o)}개`).join(', '))}${short.length > 4 ? ` 외 ${short.length - 4}종` : ''}</p><button class="big tint" id="short">확인하고 거래처에 알리기</button></div>` : '') +
    bySrc(all).map(l => `<p class="sec">${md(l[0].day)} ${srcName(l[0].src)}</p><div class="list">` + l.map(b => {
      const n = total(b.lines, leftOf);
      return `<button class="row" data-b="${esc(b.key)}"><span class="l"><b>${esc(b.group)}</b><em>${b.lines.length}종${b.lines.some(o => o.seen) ? ' · 일부 왔어요' : ''}</em></span><strong>${n}개</strong></button>`;
    }).join('') + '</div>').join('') +
    (done.length ? `<p class="sec">확인한 택배</p><div class="list">${done.slice(0, 20).map(l => { const m = missing(l); return `<button class="row" data-v="${esc(l[0].id)}"><span class="l"><b>${md(l[0].day)} ${esc(l[0].at)}</b><em>${esc(l[0].who)} · ${total(l, v => v.n)}개 받음</em></span><strong class="${m ? 'red' : ''}">${m ? `${m}개 부족` : '딱 맞아요'}</strong></button>`; }).join('')}</div>` : '');
  bindTop();
  if ($('#start')) $('#start').onclick = askArrived;
  if ($('#go')) $('#go').onclick = () => go('recv');
  if ($('#drop')) $('#drop').onclick = e => sure(e.target, '정말 지울까요?', () => { recv = null; saveRecv(); render(); });
  if ($('#short')) $('#short').onclick = showShort;
  $('#add').onclick = askSource;
  $$('[data-b]').forEach(x => x.onclick = () => showBundle(x.dataset.b));
  $$('[data-v]').forEach(x => x.onclick = () => showReceipt(x.dataset.v));
}
function showBundle(key) {
  const b = bundles(waiting()).find(x => x.key === key); if (!b) return closeSheet();
  openSheet(`<h2>${md(b.day)} ${esc(b.group)}</h2><p class="sub">${srcName(b.src)} · ${b.lines.length}종 ${total(b.lines, leftOf)}개를 기다려요</p>
    ${b.lines.map(o => `<div class="row"><span class="l"><b>${esc(orderName(o))}</b><em>${o.who ? esc(o.who) : ''}${o.code ? '' : `${o.who ? ' · ' : ''}제품을 아직 안 골랐어요`}</em></span><strong>${o.got ? `${o.got} / ${o.n}` : o.n}개</strong></div>`).join('')}
    <div class="stack" style="margin-top:16px"><button class="big soft" id="x">닫기</button><button class="big warn" id="del">이 주문은 이미 받았어요. 목록에서 빼기</button></div>`);
  $('#x').onclick = closeSheet;
  $('#del').onclick = e => sure(e.target, '정말 뺄까요?', () => closeLines(b.lines, '취소', e.target, '목록에서 뺐어요'));
}
async function closeLines(list, state, btn, msg) {
  const r = await act({ action: 'orderClose', lines: list.map(o => o.id), state }, btn);
  if (r.ok) { closeSheet(); render(); toast(msg); }
}
/** 거래처가 볼 이름에는 '밀본 3%' 대신 '밀본 산화제 3%'처럼 종류를 붙인다 */
const fullName = o => { const p = products.find(x => x.code === o.code), n = orderName(o); return p?.kind === '산화제' && !n.includes('산화제') ? n.replace(p.brand, p.brand + ' 산화제') : n; };
const supplierText = list => `안녕하세요, 해피니언 플래그십입니다.\n주문한 제품 중 덜 온 것이 있어 확인 부탁드립니다.\n\n${list.map(o => `- ${fullName(o)}: ${md(o.day)} 주문 ${o.n}개, 도착 ${o.got}개 (${leftOf(o)}개 부족)`).join('\n')}\n\n누락인지 품절인지 알려주시면 감사하겠습니다.`;
/** 거래처마다 따로 알릴 수 있게 브랜드별로 복사한다 */
function showShort() {
  const m = new Map(); shortLines().forEach(o => { if (!m.has(o.group)) m.set(o.group, []); m.get(o.group).push(o); });
  if (!m.size) return closeSheet();
  openSheet(`<h2>덜 온 제품</h2><p class="sub">거래처에 보낼 문구를 브랜드별로 복사할 수 있어요. 다음 택배로 오면 그때 찍으면 돼요.</p>
    ${[...m].map(([g, l]) => `<p class="gap">${esc(g)}</p>${l.map(o => `<div class="row"><span class="l"><b>${esc(orderName(o))}</b><em>${md(o.day)} 주문 ${o.n}개 중 ${o.got}개 옴${o.who ? ` · ${esc(o.who)}` : ''}</em></span><button class="link" data-end="${esc(o.id)}">안 와요</button></div>`).join('')}<button class="big tint" data-copy="${esc(g)}">${esc(g)} 문구 복사</button>`).join('')}
    <div class="stack" style="margin-top:16px"><button class="big soft" id="x">닫기</button></div>`);
  $('#x').onclick = closeSheet;
  $$('[data-copy]').forEach(b => b.onclick = async () => {
    try { await navigator.clipboard.writeText(supplierText(m.get(b.dataset.copy))); toast('복사했어요. 거래처에 붙여 넣어 주세요'); }
    catch { toast('복사하지 못했어요'); }
  });
  $$('[data-end]').forEach(b => b.onclick = () => sure(b, '품절로 끝내기', async () => {
    const r = await act({ action: 'orderClose', lines: [b.dataset.end], state: '마감' }, b);
    if (r.ok) { render(); showShort(); toast('더 기다리지 않을게요'); }
  }));
}
function showReceipt(id) {
  const l = (data.recvs || []).filter(v => v.id === id); if (!l.length) return closeSheet();
  const uncounted = l.some(v => v.code && v.n && products.some(p => p.code === v.code && p.count === null));
  openSheet(`<h2>${md(l[0].day)} ${esc(l[0].at)}</h2><p class="sub">${esc(l[0].who)}님이 확인 · ${total(l, v => v.n)}개 받음${missing(l) ? ` · ${missing(l)}개 부족` : ''}${uncounted ? '<br>아직 안 센 제품은 재고 체크 때 이번에 온 박스까지 같이 세어 주세요.' : ''}</p>
    ${l.map(v => `<div class="row"><span class="l"><b>${esc(orderName(v))}</b><em>${v.kind === '주문' ? `기다리던 수량 ${v.want}개` : esc(v.kind)}</em></span><strong class="${v.kind !== '주문' || v.n > v.want ? 'amber' : v.n < v.want ? 'red' : ''}">${v.n}개</strong></div>`).join('')}
    <div class="stack" style="margin-top:16px"><button class="big soft" id="x">닫기</button><button class="big warn" id="un">잘못 확인했어요. 되돌리기</button></div>`);
  $('#x').onclick = closeSheet;
  $('#un').onclick = e => sure(e.target, '정말 되돌릴까요? 더한 재고도 빠져요', async () => {
    const r = await act({ action: 'unreceive', target: id }, e.target);
    if (r.ok) { closeSheet(); render(); toast('되돌렸어요. 다시 찍어 주세요'); }
  });
}

/* ---------- 주문 가져오기 ---------- */
async function askSource() {
  openSheet(`<h2>주문 가져오기</h2><p class="sub">주문표를 읽는 중이에요. 몇 초 걸려요.</p><div class="stack"><button class="big soft" id="hand">직접 넣기</button><button class="big soft" id="x">닫기</button></div>`);
  const title = $('#sheet h2'), alive = () => title.isConnected && !$('#sheet').hidden;
  $('#x').onclick = closeSheet; $('#hand').onclick = askHand;
  let r; try { r = await call({ action: 'orderSheet' }); } catch { r = { ok: false }; }
  if (!alive()) return;
  if (!r.ok) { $('#sheet .sub').textContent = MSG[r.error] || '주문표를 읽지 못했어요. 잠시 후 다시 해 주세요.'; return; }
  const had = o => ordersNow().some(x => x.src === o.src);
  $('#sheet .sub').textContent = r.list.length ? '맞춰 볼 주문을 골라 주세요. 최근 4주 주문이에요.' : '최근 4주 안에 주문표에 적힌 주문이 없어요.';
  $('#sheet .stack').insertAdjacentHTML('beforebegin', r.list.map((o, i) => `<button class="row" data-i="${i}"><span class="l"><b>${o.src[0] === 'B' ? '지금 주문수량' : md(o.day)} · ${srcName(o.src)}</b><em>${esc([...new Set(o.lines.map(x => x.group))].slice(0, 5).join(', '))}${had(o) ? '<br>이미 가져왔어요. 누르면 바뀐 수량만 고쳐요' : ''}</em></span><strong>${total(o.lines, x => x.n)}개</strong></button>`).join(''));
  $$('#sheet [data-i]').forEach(b => b.onclick = () => askGroups(r.list[+b.dataset.i]));
}
function askGroups(o) {
  const m = new Map(); o.lines.forEach(x => m.set(x.group, (m.get(x.group) || 0) + x.n));
  const on = new Set(m.keys()), none = o.lines.filter(x => !x.code);
  openSheet(`<h2>${md(o.day)} ${srcName(o.src)}</h2><p class="sub">이미 받은 브랜드는 눌러서 빼 주세요.</p>
    <div class="chips">${[...m].map(([g, n]) => `<button class="chip" data-g="${esc(g)}" aria-pressed="true">${esc(g)}<em>${n}개</em></button>`).join('')}</div>
    ${none.length ? `<p class="sub" style="margin-top:14px">제품을 못 찾은 것: ${esc(none.map(x => `${x.raw} ${x.n}개`).join(', '))}. 택배를 확인할 때 고르면 돼요.</p>` : ''}
    <div class="stack" style="margin-top:20px"><button class="big" id="ok"></button><button class="big soft" id="x">취소</button></div>`);
  const pick = () => o.lines.filter(x => on.has(x.group)), paint = () => { $('#ok').disabled = !on.size; $('#ok').textContent = `${total(pick(), x => x.n)}개 가져오기`; };
  $$('#sheet [data-g]').forEach(b => b.onclick = () => { const g = b.dataset.g; on.has(g) ? on.delete(g) : on.add(g); b.setAttribute('aria-pressed', on.has(g)); paint(); });
  $('#x').onclick = closeSheet; paint();
  $('#ok').onclick = async e => {
    const r = await act({ action: 'orderAdd', src: o.src, day: o.day, lines: pick() }, e.target);
    if (r.ok) { closeSheet(); render(); toast('가져왔어요. 택배가 오면 택배 받기를 눌러 주세요'); }
  };
}
/** 주문표에 없는 주문을 손으로 넣는다 */
let handList = [];
function askHand() {
  openSheet(`<h2>주문 직접 넣기</h2><p class="sub">제품을 찾아 주문한 수량을 넣어 주세요.</p><label class="f"><input id="q" autocomplete="off" placeholder="예: 밀본 7nb" aria-label="제품 이름이나 호수"></label>
    <div id="res"></div><div id="hl"></div><div class="stack" style="margin-top:16px"><button class="big" id="ok"></button><button class="big soft" id="x">닫기</button></div>`);
  const paint = () => {
    $('#hl').innerHTML = handList.map(x => `<div class="row"><span class="l"><b>${esc(nameOf(x.code))}</b></span>${stepper(x.code, x.n)}</div>`).join('');
    $('#ok').disabled = !handList.length; $('#ok').textContent = handList.length ? `${total(handList, x => x.n)}개 주문 넣기` : '주문 넣기';
    bindStepper('#hl', (code, n) => { if (n < 1) handList = handList.filter(x => x.code !== code); else handList.find(x => x.code === code).n = n; paint(); });
  };
  bindSearch(p => { const x = handList.find(y => y.code === p.code); if (x) x.n++; else handList.unshift({ code: p.code, n: 1 }); $('#q').value = ''; $('#res').innerHTML = ''; paint(); });
  $('#x').onclick = closeSheet; paint();
  $('#ok').onclick = async e => {
    const lines = handList.map(x => { const p = products.find(y => y.code === x.code); return { raw: longName(p), code: p.code, group: p.brand || p.kind, n: x.n, who: '' }; });
    const r = await act({ action: 'orderAdd', src: 'H' + newId(), day: data.today, lines }, e.target);
    if (r.ok) { handList = []; closeSheet(); render(); toast('주문을 넣었어요'); }
  };
}
const stepper = (key, n) => `<span class="mini"><button data-d="-1" data-c="${esc(key)}" aria-label="하나 빼기">−</button><input data-n="${esc(key)}" type="number" inputmode="numeric" min="0" max="9999" value="${n}" aria-label="수량"><button data-d="1" data-c="${esc(key)}" aria-label="하나 더하기">+</button></span>`;
function bindStepper(root, set) {
  $$(`${root} [data-d]`).forEach(b => b.onclick = () => set(b.dataset.c, Math.max(0, Number($$(`${root} [data-n]`).find(i => i.dataset.n === b.dataset.c).value || 0) + Number(b.dataset.d))));
  $$(`${root} [data-n]`).forEach(i => { i.onfocus = () => i.select(); i.onchange = () => set(i.dataset.n, Math.min(9999, Math.max(0, Math.floor(Number(i.value)) || 0))); });
}
/** #q 에 치면 #res 에 제품을 보여 준다 */
function bindSearch(fn) {
  $('#q').oninput = () => {
    const q = $('#q').value, r = q.trim() ? search(q, products) : [];
    $('#res').innerHTML = r.slice(0, 20).map(p => `<button class="row" data-code="${esc(p.code)}"><b>${esc(longName(p))}</b><span>${esc(p.vol)}</span></button>`).join('') || (q.trim() ? '<p class="sub">찾는 제품이 없어요.</p>' : '');
    $$('#res [data-code]').forEach(b => b.onclick = () => fn(products.find(p => p.code === b.dataset.code)));
  };
}

/* ---------- 택배 확인 ---------- */
function askArrived() {
  const all = bundles(waiting()), on = new Set();
  openSheet(`<h2>어떤 주문이 왔어요?</h2><p class="sub">택배 송장이나 박스를 보고 골라 주세요. 여러 개 골라도 돼요.</p>
    ${bySrc(all).map(l => `<p class="gap">${md(l[0].day)} ${srcName(l[0].src)}</p><div class="chips">${l.map(b => `<button class="chip" data-g="${esc(b.key)}" aria-pressed="false">${esc(b.group)}<em>${total(b.lines, leftOf)}개</em></button>`).join('')}</div>`).join('')}
    <div class="stack" style="margin-top:20px"><button class="big" id="ok" disabled>바코드 찍기</button><button class="big soft" id="x">취소</button></div>`);
  $$('#sheet [data-g]').forEach(b => b.onclick = () => { const g = b.dataset.g; on.has(g) ? on.delete(g) : on.add(g); b.setAttribute('aria-pressed', on.has(g)); $('#ok').disabled = !on.size; });
  $('#x').onclick = closeSheet;
  $('#ok').onclick = () => { recv = { keys: [...on], got: {}, hand: {}, links: [] }; saveRecv(); go('recv'); };
}
const recvLines = () => waiting().filter(o => recv.keys.includes(o.src + '|' + o.group));
/** 같은 제품이 여러 주문에 있으면 한 줄로 합쳐 보여 준다 */
function recvRows() {
  const m = new Map();
  recvLines().forEach(o => {
    const k = o.code || '#' + o.id, x = m.get(k) || { key: k, code: o.code, id: o.id, name: orderName(o), want: 0, who: [] };
    x.want += leftOf(o); if (o.who) x.who.push(o.who); m.set(k, x);
  });
  Object.keys(recv.got).forEach(c => { if (!m.has(c)) m.set(c, { key: c, code: c, name: nameOf(c), want: 0, who: [], extra: true }); });
  m.forEach(x => { x.n = x.code ? recv.got[x.code] || 0 : recv.hand[x.id] || 0; });
  return [...m.values()];
}
const rowState = x => x.extra ? 'amber' : x.n === x.want ? 'ok' : x.n > x.want ? 'amber' : '';
function drawRecv() {
  if (!recv) { screen = 'inbound'; return render(); }
  $('#app').innerHTML = subTop('택배 확인') + `<div class="cam"><video playsinline muted autoplay></video><div class="aim"></div><p>온 박스를 하나씩 비춰 주세요</p></div>
    <div class="under"><span class="sub" id="cnt"></span><button class="link" id="type">숫자로 입력</button></div><div class="bar" id="prog"><i></i></div><div id="rows" class="list"></div><div class="dock"><button class="big" id="fin">다 확인했어요</button></div>`;
  bindTop();
  $('#type').onclick = () => askNumber(onRecv);
  $('#fin').onclick = askFinish;
  drawRows(); startCam(onRecv);
}
function onRecv(bc) {
  if (sharing(bc).length) {
    const wait = recvRows().filter(x => !x.extra && x.n < x.want).map(x => x.code);
    return choose(bc, p => wait.includes(p.code), p => { closeSheet(true); addRecv(p.code, p.pack === bc ? p.packQty || 1 : 1); });
  }
  const mine = recv.links.find(l => l.bc === bc), p = mine ? products.find(x => x.code === mine.code) : findBarcode(bc);
  if (!$('#sheet').hidden) closeSheet(true);
  if (!p) return pickRecv(bc);
  addRecv(p.code, mine ? mine.packQty || 1 : p.pack === bc ? p.packQty || 1 : 1);
}
function addRecv(code, n) {
  recv.got[code] = Math.min(9999, (recv.got[code] || 0) + n); recv.last = code; saveRecv();
  drawRows(code);
  const x = recvRows().find(r => r.code === code);
  if (x.extra) toast(`${x.name}: 고른 주문에 없는 제품이에요`);
  else if (x.n > x.want) toast(`${x.name}: 주문 ${x.want}개보다 많아요`);
}
function drawRows(flash) {
  if (!recv || !$('#rows')) return;
  if (document.activeElement?.dataset?.n && !flash) return;   // 수량을 치는 중이면 그대로 둔다
  const all = recvRows(), rank = x => x.key === recv.last ? 0 : x.extra ? 1 : x.n === x.want ? 3 : 2;
  all.sort((a, b) => rank(a) - rank(b));
  const main = all.filter(x => !x.extra), done = main.filter(x => x.n === x.want).length;
  $('#cnt').innerHTML = `<b>${total(main, x => Math.min(x.n, x.want))}</b> / ${total(main, x => x.want)}개 · ${done} / ${main.length}종 맞음`;
  $('#prog i').style.width = `${total(main, x => Math.min(x.n, x.want)) / (total(main, x => x.want) || 1) * 100}%`;
  $('#rows').innerHTML = all.map(x => `<div class="row item ${rowState(x)} ${flash && flash === x.code ? 'flash' : ''}"><span class="l"><b>${esc(x.name)}</b><em class="${rowState(x)}">${x.extra ? '고른 주문에 없어요' : x.n === x.want ? `주문 ${x.want}개 · 맞아요` : x.n > x.want ? `주문 ${x.want}개 · ${x.n - x.want}개 많아요` : `주문 ${x.want}개`}${x.who.length ? `<br><span class="who">${esc(x.who.join(', '))}</span>` : ''}</em>
      ${x.code ? '' : `<button class="link" data-pick="${esc(x.id)}">제품 고르기</button>`}</span>${stepper(x.key, x.n)}</div>`).join('');
  bindStepper('#rows', (key, n) => {
    if (key[0] === '#') { if (n) recv.hand[key.slice(1)] = n; else delete recv.hand[key.slice(1)]; }
    else { if (n) recv.got[key] = n; else delete recv.got[key]; }
    saveRecv(); if (document.activeElement?.dataset?.n) document.activeElement.blur(); drawRows();
  });
  $$('[data-pick]').forEach(b => b.onclick = () => pickLine(b.dataset.pick));
}
/** 처음 보는 바코드: 이번 주문에서 아직 덜 온 제품을 먼저 보여 준다 */
function pickRecv(bc) {
  const near = recvRows().filter(x => x.code && !x.extra && x.n < x.want).map(x => products.find(p => p.code === x.code)).filter(Boolean).sort((a, b) => a.units.length - b.units.length);
  openSheet(`<h2>처음 보는 바코드예요</h2><p class="sub">박스에 적힌 이름을 보고 골라 주세요. 다음부터는 찍기만 하면 돼요.<br><span class="code">${esc(bc)}</span></p>
    ${near.length ? `<p class="gap">이번 주문에서 고르기</p><div class="chips">${near.map(p => `<button class="chip" data-near="${esc(p.code)}">${esc(longName(p))}</button>`).join('')}</div>` : ''}
    <label class="f" style="margin-top:18px">다른 제품 찾기<input id="q" autocomplete="off" placeholder="예: 밀본 7nb"></label><div id="res"></div><button class="big soft" id="x">취소</button>`);
  $('#x').onclick = closeSheet;
  $$('[data-near]').forEach(b => b.onclick = () => sureRecv(products.find(p => p.code === b.dataset.near), bc));
  bindSearch(p => sureRecv(p, bc));
}
function sureRecv(p, bc) {
  openSheet(`<h2>${esc(longName(p))}, 맞아요?</h2><p class="sub">${p.vol ? esc(p.vol) + '<br>' : ''}박스에 적힌 브랜드와 호수가 같은지 봐 주세요.${p.units.length ? '<br><b>이 제품에는 다른 바코드가 이미 있어요.</b>' : ''}</p>
    ${p.pack ? '' : '<label class="check"><input type="checkbox" id="pk"><span>여러 개 든 상자 바코드예요</span><input class="q" id="pq" type="number" inputmode="numeric" min="2" max="999" placeholder="몇 개" aria-label="상자에 든 개수" hidden></label>'}
    <p class="err" role="alert"></p><div class="stack"><button class="big" id="ok">맞아요</button><button class="big soft" id="x">다시 고르기</button></div>`);
  if ($('#pk')) $('#pk').onchange = e => { $('#pq').hidden = !e.target.checked; if (e.target.checked) $('#pq').focus(); };
  $('#x').onclick = () => pickRecv(bc);
  $('#ok').onclick = () => {
    const pack = $('#pk')?.checked ? Number($('#pq').value) : 0;
    if ($('#pk')?.checked && (!Number.isInteger(pack) || pack < 2 || pack > 999)) { $('#sheet .err').textContent = '상자에 몇 개 들었는지 넣어 주세요.'; return; }
    recv.links.push({ code: p.code, bc, packQty: pack }); closeSheet(true); addRecv(p.code, pack || 1);
  };
}
/** 주문표 이름만 있는 줄에 제품을 정한다 */
function pickLine(id) {
  const o = ordersNow().find(x => x.id === id); if (!o) return;
  openSheet(`<h2>${esc(o.raw)}</h2><p class="sub">어떤 제품인지 찾아 주세요.</p><label class="f"><input id="q" autocomplete="off" placeholder="제품 이름이나 호수" aria-label="제품 이름이나 호수"></label><div id="res"></div><button class="big soft" id="x">닫기</button>`);
  $('#x').onclick = closeSheet; $('#q').focus();
  bindSearch(async p => {
    $$('#res button').forEach(b => { b.disabled = true; });
    const r = await act({ action: 'orderPick', line: id, code: p.code }); if (!r.ok) return closeSheet();
    if (recv && recv.hand[id]) { recv.got[p.code] = (recv.got[p.code] || 0) + recv.hand[id]; delete recv.hand[id]; saveRecv(); }
    closeSheet(); drawRows();
  });
}
function askFinish() {
  document.activeElement?.blur?.();
  const all = recvRows(), short = all.filter(x => x.n < x.want), over = all.filter(x => !x.extra && x.n > x.want), extra = all.filter(x => x.extra), n = total(all, x => x.n);
  const part = (t, l, f, c) => l.length ? `<p class="gap">${t}</p>${l.map(x => `<div class="row"><span class="l"><b>${esc(x.name)}</b><em>${x.extra ? '주문에 없음' : `주문 ${x.want}개, 온 것 ${x.n}개`}</em></span><strong class="${c}">${f(x)}</strong></div>`).join('')}` : '';
  openSheet(`<h2>${!short.length && !over.length && !extra.length ? '주문과 딱 맞아요' : '주문과 다른 것이 있어요'}</h2><p class="sub">모두 ${n}개 확인했어요.${short.length ? ' 덜 온 제품은 계속 기다리는 것으로 남아요.' : ''}</p>
    ${part('덜 왔어요', short, x => `${x.want - x.n}개 부족`, 'red')}${part('더 왔어요', over, x => `${x.n - x.want}개 많음`, 'amber')}${part('주문에 없어요', extra, x => `${x.n}개`, 'amber')}
    <div class="stack" style="margin-top:16px"><button class="big" id="ok">이대로 저장하기</button><button class="big soft" id="x">더 찍기</button></div>`);
  $('#x').onclick = closeSheet;
  $('#ok').onclick = () => {
    const lines = recvLines(), job = { action: 'receive', id: newId(), lines: lines.map(o => o.id), items: Object.entries(recv.got).map(([code, k]) => ({ code, n: k })), links: recv.links,
      hand: Object.entries(recv.hand).filter(([l]) => lines.some(o => o.id === l && !o.code)).map(([l, k]) => ({ line: l, n: k })) };
    recv = null; saveRecv(); push(job); closeSheet(); history.back();
    toast(short.length ? `저장했어요. ${total(short, x => x.want - x.n)}개가 덜 왔어요` : '저장했어요. 모두 왔어요');
  };
}
/** 서버가 하는 것과 같은 순서로 화면에 먼저 반영한다 */
function applyReceive(j) {
  const left = {}; j.items.forEach(x => { left[x.code] = (left[x.code] || 0) + x.n; });
  const add = v => data.recvs.push({ at: '방금', day: data.today, id: j.id, line: '', code: '', raw: '', want: 0, who: me().name, ...v });
  data.orders ??= []; data.recvs ??= [];
  j.items.forEach(x => { const p = products.find(y => y.code === x.code); if (p && p.count !== null) p.count += x.n; });
  j.links.forEach(l => { const p = products.find(y => y.code === l.code); if (!p || findBarcode(l.bc)) return; if (l.packQty) { p.pack = l.bc; p.packQty = l.packQty; } else p.units.push(l.bc); });
  data.orders.filter(o => j.lines.includes(o.id)).sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : 0).forEach(o => {
    const want = Math.max(0, o.n - o.got), n = o.code ? Math.min(want, left[o.code] || 0) : j.hand.find(h => h.line === o.id)?.n || 0;
    if (o.code) left[o.code] = (left[o.code] || 0) - n;
    o.got += n; o.seen = true; add({ line: o.id, code: o.code, raw: o.raw, want, n, kind: '주문' });
  });
  Object.entries(left).forEach(([code, n]) => { if (n > 0) add({ code, n, kind: '주문에 없음' }); });
}
