'use strict';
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
let camCode = () => {};   // 바코드를 읽었을 때 부를 함수
let held = '', miss = 0;  // 방금 받은 박스가 화면에 남아 있는 동안은 다시 받지 않는다
async function startCam(fn) {
  if (fn) camCode = fn;
  stopCam(); held = '';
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
        if (!text) { if (++miss > 6) held = ''; } else miss = 0;
        if (text && text !== held && !paused) {
          hits = text === last ? hits + 1 : 1; last = text;
          if (hits >= 2) {   // 두 번 연속 같은 값일 때만 받아들인다
            hits = 0; held = text; beep();
            const a = $('.aim'); a.classList.add('hit'); setTimeout(() => a.classList.remove('hit'), 400);
            camCode(norm(text));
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
  const d = c.getImageData(0, 0, canvas.width, canvas.height);
  return await readPixels(d) || await readPixels(invert(d));
}
async function readPixels(d) {
  const r = await ZXingWASM.readBarcodes(d, READ);
  return r[0]?.isValid ? r[0].text : '';
}
/** 어두운 바탕에 흰 막대로 인쇄된 바코드(밀본 올디브 보떼 등)는 색을 뒤집어야 읽힌다. tryInvert 옵션으로는 읽히지 않는다 */
function invert(d) {
  const x = d.data;
  for (let i = 0; i < x.length; i += 4) { x[i] = 255 - x[i]; x[i + 1] = 255 - x[i + 1]; x[i + 2] = 255 - x[i + 2]; }
  return d;
}
