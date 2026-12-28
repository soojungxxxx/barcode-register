'use strict';
/* 재고 체크 (관리자): 라인을 고르고, 박스를 찍어 바코드를 연결하고 개수를 센다 */
function drawCheck() {
  const must = products.filter(want), done = must.filter(isDone).length, all = products.filter(isDone).length;
  let html = subTop('재고 체크') + `<div class="hero"><p class="sub">지금 셀 제품</p><p class="num">${done}<small> / ${must.length}개</small></p>
    <div class="bar"><i style="width:${must.length ? done / must.length * 100 : 0}%"></i></div>
    ${all > done ? `<p class="sub" style="margin-top:10px">첫 입고 때 등록할 제품도 ${all - done}개 끝냈어요</p>` : ''}</div>`;
  let sec = '';
  lines().forEach(l => {
    if (l.sec !== sec) { html += `${sec ? '</div>' : ''}<p class="sec">${esc(l.sec)}</p><div class="list">`; sec = l.sec; }
    const m = l.items.filter(want), d = m.filter(isDone).length;
    html += `<button class="row" data-line="${esc(l.key)}"><b>${esc(l.name)}</b><span class="${m.length && d === m.length ? 'done' : ''}">${!m.length ? '첫 입고 때' : d === m.length ? '다 했어요' : `${d} / ${m.length}`}</span></button>`;
  });
  $('#app').innerHTML = html + (sec ? '</div>' : '');
  bindTop();
  $('#app').querySelectorAll('[data-line]').forEach(b => b.onclick = () => { line = b.dataset.line; go('scan'); });
}
function drawScan() {
  const l = inLine();
  $('#app').innerHTML = `<div class="top"><button class="back" aria-label="뒤로">${ICON_BACK}</button><h2 style="flex:1">${esc(l.name)}</h2><button class="sync" id="sync"></button></div>
    <div class="cam"><video playsinline muted autoplay></video><div class="aim"></div><p>박스 바코드를 네모 안에 맞춰 주세요</p></div>
    <div class="under"><span class="sub" id="left"></span><button class="link" id="type">숫자로 입력</button></div><div id="chips"></div>
    <button class="link" id="new" style="margin-top:16px">목록에 없는 제품이에요</button>`;
  $('.back').onclick = () => history.back();
  $('#sync').onclick = refresh;
  $('#type').onclick = () => askNumber(onCode);
  $('#new').onclick = () => askNew('');
  drawChips(); paintSync(); startCam(onCode);
}
function drawChips() {
  const { items } = inLine(), left = items.filter(p => want(p) && !isDone(p)), later = items.filter(p => !want(p) && !isDone(p)), done = items.filter(isDone);
  $('#left').textContent = left.length ? `${left.length}개 남았어요` : '지금 등록할 건 다 했어요';
  const g = (t, a, ok) => a.length ? (t ? `<p class="gap">${t}</p>` : '') + `<div class="chips">${a.map(p => `<button class="chip${ok ? ' ok' : ''}" data-code="${esc(p.code)}">${esc(full(p))}${ok ? `<em>${p.count ?? 0}개</em>` : ''}</button>`).join('')}</div>` : '';
  $('#chips').innerHTML = g('', left) + (left.some(p => !p.units.length) ? '<button class="link" id="rest">남은 건 수납장에 없어요</button>' : '') + g('등록한 제품', done, true) + g('수납장에 없는 제품', later);
  if ($('#rest')) $('#rest').onclick = () => askAbsent(left.filter(p => !p.units.length));
  $('#chips').querySelectorAll('[data-code]').forEach(b => b.onclick = () => showProduct(products.find(p => p.code === b.dataset.code)));
}

function onCode(bc) {
  if (sharing(bc).length) return choose(bc, p => want(p) && !isDone(p), p => askCount(p, bc, true), () => askNew(bc, true));
  const p = findBarcode(bc);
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
/** share: 다른 제품과 바코드가 같은 것을 알고 고른 경우 */
function askCount(p, bc, share) {
  const known = p.units.includes(bc) || p.pack === bc, isPack = p.pack === bc, counted = p.count !== null;
  let mode = 'add';
  openSheet(`<h2>${esc(lineKey(p))} ${esc(full(p))}</h2><p class="sub">${known ? '이미 등록한 바코드예요. ' : ''}${counted ? `지금까지 ${p.count}개 셌어요.` : '수납장에 몇 개 있어요?'}</p>
    ${counted ? '<div class="seg"><button data-m="add" aria-pressed="true">더하기</button><button data-m="set" aria-pressed="false">처음부터 다시 세기</button></div>' : ''}
    <div class="step"><button id="minus" aria-label="하나 빼기">−</button><input id="n" type="number" inputmode="numeric" min="0" max="9999" value="1" aria-label="수량"><button id="plus" aria-label="하나 더하기">+</button></div>
    ${known ? (isPack ? `<p class="sub">${p.packQty}개 든 상자예요. 상자 수를 넣어 주세요.</p>` : '') : `<label class="check"><input type="checkbox" id="pk"><span>여러 개 든 상자 바코드예요</span><input class="q" id="pq" type="number" inputmode="numeric" min="2" max="999" placeholder="몇 개" aria-label="상자에 든 개수" hidden></label>`}
    <p class="err" role="alert"></p>
    <div class="stack"><button class="big" id="ok">저장하기</button>${known && !share ? '<button class="big warn" id="same">다른 제품인데 바코드가 같아요</button>' : ''}<button class="big soft" id="x">취소</button></div>`);
  const n = $('#n'), bump = d => { n.value = Math.max(0, (parseInt(n.value, 10) || 0) + d); };
  $('#minus').onclick = () => bump(-1); $('#plus').onclick = () => bump(1);
  n.onfocus = () => n.select();
  if ($('#pk')) $('#pk').onchange = e => { $('#pq').hidden = !e.target.checked; if (e.target.checked) $('#pq').focus(); };
  $('#sheet').querySelectorAll('[data-m]').forEach(b => b.onclick = () => { mode = b.dataset.m; $('#sheet').querySelectorAll('[data-m]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  $('#x').onclick = closeSheet;
  if ($('#same')) $('#same').onclick = () => pickSame(p, bc);
  $('#ok').onclick = () => {
    const v = Number(n.value), pk = $('#pk') && $('#pk').checked, q = pk ? Number($('#pq').value) : isPack ? p.packQty : 1;
    const bad = m => { $('#sheet .err').textContent = m; };
    if (n.value === '' || !Number.isInteger(v) || v < 0 || v * q > 9999) return bad('수량을 확인해 주세요.');
    if (pk && (!Number.isInteger(q) || q < 2)) return bad('상자에 몇 개 들었는지 넣어 주세요.');
    if (pk && p.pack) return bad(MSG.HAS_PACK);
    const job = { action: 'save', id: newId(), code: p.code, barcode: bc, count: v * q, mode, packQty: pk ? q : 0, ...(share && { share }) };
    push(job); closeSheet(true); drawChips();
    toast(`${full(p)} ${v * q}개 저장했어요`, () => {
      Object.assign(p, job.prev, { units: [...job.prev.units] });
      push({ action: 'undo', id: job.id }); if (screen === 'scan') drawChips();
    });
  };
}
/** 찍힌 제품(p)과 바코드는 같지만 다른 제품일 때. 고르면 두 제품이 바코드를 같이 쓴다 */
function pickSame(p, bc) {
  openSheet(`<h2>어떤 제품이에요?</h2><p class="sub">${esc(full(p))}와 바코드를 같이 쓰게 돼요. 다음부터는 찍을 때마다 어떤 제품인지 물어봐요.</p>
    <div class="chips">${siblings(p).map(q => `<button class="chip" data-code="${esc(q.code)}">${esc(full(q))}</button>`).join('')}</div>
    <div class="stack" style="margin-top:20px"><button class="big soft" id="none">목록에 없는 제품이에요</button><button class="big soft" id="x">취소</button></div>`);
  $$('#sheet [data-code]').forEach(b => b.onclick = () => askCount(products.find(q => q.code === b.dataset.code), bc, true));
  $('#none').onclick = () => askNew(bc, true);
  $('#x').onclick = closeSheet;
}
function showProduct(p) {
  if (!p.units.length && !p.pack) return want(p) ? askAbsent([p]) : toast('박스 바코드를 찍으면 연결돼요');
  openSheet(`<h2>${esc(lineKey(p))} ${esc(full(p))}</h2><p class="sub">${p.count === null ? '바코드는 있고, 아직 세지 않았어요' : `${p.count}개 있어요`}<br><span class="code">${p.units.map(esc).join('<br>')}${p.pack ? `<br>${esc(p.pack)} (${p.packQty}개 상자)` : ''}</span></p>
    <div class="stack">${p.units.length ? '<button class="big" id="num">개수 넣기</button>' : ''}<button class="big soft" id="x">닫기</button><button class="big warn" id="un">잘못 연결했어요. 비우고 다시 찍기</button></div>`);
  $('#x').onclick = closeSheet;
  if ($('#num')) $('#num').onclick = () => askCount(p, p.units[0], sharing(p.units[0]).length > 0);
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
    toast(one ? `${full(list[0])} 뺐어요` : `${list.length}개 뺐어요`, () => { push({ action: 'absent', id: newId(), codes, on: false }); if (screen === 'scan') drawChips(); });
  };
}
function askNumber(done) {
  openSheet(`<h2>바코드 숫자를 넣어 주세요</h2><p class="sub">막대 아래에 적힌 숫자예요.</p><form><label class="f"><input id="bc" inputmode="numeric" autocomplete="off" maxlength="48" aria-label="바코드 숫자"></label><p class="err" role="alert"></p><button class="big">확인</button></form>`);
  $('#bc').focus();
  $('#sheet form').onsubmit = e => {
    e.preventDefault();
    const v = norm($('#bc').value.replace(/\s/g, ''));
    if (!/^[0-9A-Za-z][0-9A-Za-z.\-/]{3,47}$/.test(v)) { $('#sheet .err').textContent = '숫자를 다시 확인해 주세요.'; return; }
    if (/^\d{13}$/.test(v) && [...v].reduce((s, d, i) => s + d * (i % 2 ? 3 : 1), 0) % 10) { $('#sheet .err').textContent = '숫자 하나가 틀린 것 같아요. 다시 확인해 주세요.'; return; }
    done(v);
  };
}
/* 박스는 영어, 목록은 한글인 색이 있어 같은 말로 바꿔 비교한다 */
const COLORS = Object.entries({ violet: '바이올렛', orange: '오렌지', yellow: '옐로우', forest: '포레스트', purple: '퍼플', green: '그린', brown: '브라운', clear: '클리어', ultra: '울트라', blue: '블루', mint: '민트', pink: '핑크', lime: '라임', neon: '네온', red: '레드', ash: '애쉬', sky: '스카이' });
const nameKey = t => COLORS.reduce((k, [en, ko]) => k.replaceAll(en, ko), t.toLowerCase().replace(/[^0-9a-z가-힣]/g, ''));
/** 새로 넣으려는 이름과 같아 보이는 제품. 라인이 달라도 찾는다 */
function alike(name, f) {
  const a = nameKey(name);
  if (a.length < 2) return products.filter(p => p.brand === f.brand && nameKey(p.name) === a);
  const tail = (x, y) => x.length > y.length && x.endsWith(y) && y.length > 1 && !(/\d/.test(y[0]) && /\d/.test(x[x.length - y.length - 1]));   // C-8/O 와 8 O 는 같고, 17NB 와 7NB 는 다르다
  const same = p => { const b = nameKey(p.name); return a === b ? 2 : tail(a, b) || tail(b, a) ? 1 : 0; };
  return products.filter(p => (!p.brand || !f.brand || p.brand === f.brand) && same(p)).sort((p, q) => same(q) - same(p));
}
function askNew(bc, share, typed = '') {
  const l = inLine(), f = l.items[0];
  openSheet(`<h2>제품 이름을 넣어 주세요</h2><p class="sub">다른 라인에 이미 있으면 아래에 나와요. 있으면 그걸 골라 주세요.</p><form><label class="f">제품명이나 호수<input id="nm" maxlength="40" autocomplete="off" value="${esc(typed)}"></label><div id="res"></div><p class="err" role="alert"></p><button class="big soft">목록에 없어요. ${esc(l.name)}에 새로 추가</button></form>`);
  const row = p => `<button type="button" class="row" data-code="${esc(p.code)}"><b>${esc(longName(p))}</b><span style="color:var(--accent)">${isDone(p) ? `${p.count}개 있음, ` : ''}고르기</span></button>`;
  const bind = () => $$('#sheet [data-code]').forEach(b => b.onclick = () => useOld(products.find(p => p.code === b.dataset.code), bc, share));
  const show = () => {
    const q = $('#nm').value;
    $('#res').innerHTML = q.trim() ? [...new Set([...alike(q, f), ...search(q, products).sort((x, y) => (y.brand === f.brand) - (x.brand === f.brand))])].slice(0, 12).map(row).join('') : '';
    $('#sheet .err').textContent = ''; bind();
  };
  $('#nm').oninput = show; show(); $('#nm').focus();
  const add = name => {
    const brand = f.kind === '염모제' ? f.brand : '', ln = ['염모제', '판매품'].includes(f.kind) ? f.line : f.kind;
    const code = [brand, ln, name].map(x => x.replace(/\s+/g, '')).filter(Boolean).join('-');
    push({ action: 'add', id: newId(), code, kind: f.kind, brand, line: ln, name });
    drawChips();
    const p = products.find(x => x.code === code);
    if (bc) askCount(p, bc, share); else { closeSheet(); toast(`${name} 추가했어요. 이제 찍어 주세요`); }
  };
  $('#sheet form').onsubmit = e => {
    e.preventDefault();
    const name = $('#nm').value.replace(/\s+/g, ' ').replace(/^[\s=+@\-']+/, '').trim();
    if (!name) { $('#sheet .err').textContent = '이름을 넣어 주세요.'; return; }
    if (l.items.some(p => p.name.replace(/\s/g, '') === name.replace(/\s/g, ''))) { $('#sheet .err').textContent = '이미 목록에 있는 제품이에요. 위에서 골라 주세요.'; return; }
    const old = alike(name, f);
    if (!old.length) return add(name);
    openSheet(`<h2>이 제품 아니에요?</h2><p class="sub">${esc(name)}, 이미 목록에 있는 것 같아요. 새로 추가하면 가격이 비고 재고가 둘로 나뉘어요.</p>${old.slice(0, 8).map(row).join('')}
      <div class="stack" style="margin-top:20px"><button class="big soft" id="x">이름 다시 넣기</button><button class="big warn" id="add">모두 아니에요. ${esc(l.name)}에 새로 추가</button></div>`);
    bind();
    $('#x').onclick = () => askNew(bc, share, name);
    $('#add').onclick = () => add(name);
  };
}
/** 새로 추가하는 대신 이미 있는 제품을 쓴다. 다른 라인이면 그 라인으로 옮겨 간다 */
function useOld(p, bc, share) {
  const l = lines().find(x => x.items.includes(p));
  if (l && l.key !== line) { line = l.key; drawScan(); }
  if (bc) return askCount(p, bc, share);
  closeSheet(); toast(`${longName(p)}에 있어요. 이제 박스를 찍어 주세요`);
}
