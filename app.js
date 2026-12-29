import { parseTimeline, segments, merge, repair, buildTrips, nameAt, adminOf } from './core.js';
import { readShot, homes, photoTimeline, readList, readBatch, mergeShots, dateChunks } from './photo.js?v=7';
import { findBeat, findChorus } from './beat.js';
import { unzip } from './zip.js';
import { Recap, loadAssets, vehicleSvg, sources, COLORS, MONTHS } from './render.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const phone = matchMedia('(pointer: coarse)').matches;
const RATIO = { '9:16': [1080, 1920], '4:5': [1080, 1350], '1:1': [1080, 1080], '16:9': [1920, 1080] };
const VEH = { hsr: '高鐵', train: '火車', car: '汽車', taxi: '計程車', bus: '公車', moto: '機車', bike: '單車', walk: '步行', plane: '飛機', boat: '船', cruise: '郵輪', camper: '露營車', truck: '貨車' };
// 分段選項：[值, 文字, 圖示]
const ratio = (r, h) => `<i style="--r:${r};--h:${h}"></i>`, thumb = l => `<img src="data/${l}.jpg" alt="">`;
const SEG = {
  ratio: [['9:16', '9:16', ratio('9/16', 1)], ['4:5', '4:5', ratio('4/5', .9)], ['1:1', '1:1', ratio('1', .8)], ['16:9', '16:9', ratio('16/9', .6)]],
  sync: [['count', '固定拍數'], ['snap', '微調時間'], ['off', '不卡點']], beats: [['1', '1 拍'], ['2', '2 拍'], ['3', '3 拍'], ['4', '4 拍']],
  pics: [['none', '不放'], ['best', '精選'], ['all', '每一站']],
  pr: [['0.6666667', '720p'], ['1', '1080p'], ['2', '4K']], fps: [['30', '30'], ['60', '60']],
  style: [['satellite', '衛星空照', thumb('s2cloudless-2024')], ['night', '夜間燈光', thumb('blackmarble')]],
  route: [['arc', '弧線'], ['track', '實際軌跡']], paint: [['multi', '彩色'], ['one', '單色']], icon: [['auto', '依實際情況'], ['plane', '一律飛機']],
};
for (const f of $$('[data-seg]')) {
  const k = f.dataset.seg, box = document.createElement('div');
  box.className = 'seg' + (k === 'style' ? ' thumbs' : '');
  box.innerHTML = SEG[k].map(([v, text, pic = '']) => `<label><input type="radio" name="${k}" value="${v}" data-opt="${k}">${pic}${text}</label>`).join('');
  f.append(box);
}
const FMT = { awayKm: v => v + ' 公里', minStay: v => v < 60 ? v + ' 分鐘' : (v / 60).toFixed(1).replace('.0', '') + ' 小時', legSec: v => (+v).toFixed(2) + ' 秒', line: v => Math.round(v * 100) + '%', vol: v => v + '%', fadeIn: v => +v ? v + ' 秒' : '關', fadeOut: v => +v ? v + ' 秒' : '關' };
const opt = { title: '', home: 'Home', style: 'satellite', route: 'arc', icon: 'auto', legSec: .8, intro: true, stats: true, ratio: '9:16', pr: '1', fps: '30', awayKm: 40, minStay: 60, repair: true, mergeKm: 45, from: '', to: '', only: '', line: 1, vol: 100, fadeIn: 0, fadeOut: 2.5, pics: 'all', sync: 'count', beats: '2', onChorus: true, paint: 'multi', color: '#ff8a3d' };
// 手動修改的內容：地點名稱、隱藏、交通工具、略過的移動
let mine = { names: {}, hide: {}, vehicle: {}, off: {} };
try { const s = JSON.parse(localStorage.recap ?? '{}'); Object.assign(opt, s.opt); Object.assign(mine, s.mine); } catch { /* 設定損毀就用預設值 */ }
const save = () => { localStorage.recap = JSON.stringify({ opt, mine }); };

const recap = new Recap();
let drawn = true, raw, fixed, admin, trip, photos = [], music = null, t = 0, playing = false, busy = false, stop = false, node = null, audio = null;
$('#frame').append(recap.canvas);

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
let toastT;
const toast = (m, act) => { const b = $('#toast'); b.replaceChildren(m, ...(act ? [el('button', { className: 'btn', textContent: act[0], onclick: guard(() => { b.hidden = true; return act[1](); }) })] : [])); b.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => b.hidden = true, 6000); };
const guard = f => async (...a) => { try { await f(...a); } catch (e) { console.error(e); toast(e.message); } };

// ---------- 匯入 ----------
const saved = () => caches.open('timeline'); // Cache Storage 也能存一般檔案
async function open(files) {
  if (!files.length) return;
  const texts = [];
  for (const f of files) {
    if (!/\.zip$/i.test(f.name)) { texts.push({ name: f.name, text: await f.text() }); continue; }
    const got = await unzip(f, n => /(\/|^)(\d{4}_[A-Z]+|[^/]*timeline[^/]*)\.json$/i.test(n) && !/edits/i.test(n)); // 每月的「2022_APRIL.json」或新版 Timeline.json
    if (!got.length) throw new Error(`「${f.name}」裡沒有時間軸資料。請確認 Takeout 匯出時有勾選「時間軸」或「定位記錄」。`);
    texts.push(...got);
  }
  const jsons = texts.map(({ name, text }) => { try { return JSON.parse(text); } catch { throw new Error(`「${name}」不是 JSON 檔。請選擇 Google 匯出的 Timeline.json。`); } });
  if (jsons[0].photos) { photos = jsons[0].photos; home = jsons[0].home; picked = true; return fromPhotos(); } // 之前用照片排好、記在這台裝置的行程
  const segs = merge(jsons.map(segments)), parsed = parseTimeline(segs);
  await loadAdmin();
  raw = parsed; fixed = repair(raw); byPhoto = false; lastData = segs;
  await begin();
}
async function loadAdmin() {
  if (admin) return;
  const [a, c] = await Promise.all(['admin1', 'cities'].map(async n => (await fetch(`data/${n}.json`)).json()));
  admin = Object.assign(a, { cities: c });
}
async function begin() {
  const days = raw.visits.map(v => v.day), years = [...new Set(days.map(d => d.slice(0, 4)))].sort();
  if (!days.some(d => d >= opt.from && d <= opt.to)) setYear(years.at(-1));
  $('#year').replaceChildren(el('option', { value: '', textContent: '自訂', hidden: true }), ...years.map(y => el('option', { value: y, textContent: y })), ...(years.length > 1 ? [el('option', { value: `${years[0]}–${years.at(-1)}`, textContent: '全部' })] : []));
  document.body.classList.toggle('byphoto', byPhoto);
  if ($('#keep').checked) await remember();
  document.body.classList.remove('empty');
  t = opt.intro ? 3 : 0;
  await rebuild(); show();
}
let lastData, byPhoto = false, home = null, picked = false;
// ---------- 只用照片排行程：每張只讀檔頭，照片不會離開這台裝置 ----------
const android = /Android/.test(navigator.userAgent), isPic = f => /^image\//.test(f.type) || /\.(jpe?g|hei[cf]|png|webp)$/i.test(f.name);
const noPlace = () => android ? '這些照片沒有位置。Android 從相簿選會拿掉位置，請改從「檔案」或「瀏覽」裡選。' : phone ? '這些照片沒有位置。選照片時，先點下方的「選項」，打開「位置」。' : '這些照片沒有位置。請用相機拍的原始檔，通訊軟體傳過的照片會遺失位置。';
async function addPhotos(files, plan) {
  const T0 = performance.now(), list = files.filter(isPic), got = [], had = new Set(photos.map(p => p.key)); let i = 0, last = 0, noDate = 0;
  if (!list.length) throw new Error('裡面沒有照片。');
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (i < list.length) {
      const f = list[i++], key = `${f.name}|${f.size}|${f.lastModified}`;
      if (performance.now() - last > 200) { last = performance.now(); const left = Math.ceil((last - T0) / i * (list.length - i) / 1000); if (last - T0 > 400) { // 很快就讀完的不用跳視窗
          $('#wtT').textContent = '正在讀取時間和位置'; $('#bar').value = i / list.length; $('#waited').textContent = `${i} / ${list.length} 張，大約再 ${left} 秒`; waitFrom = 0;
          if (!$('#wait').open) $('#wait').showModal();
        } }
      if (had.has(key)) continue; had.add(key);
      const x = await readShot(f).catch(() => null);
      x ? got.push({ ...x, key, file: f }) : noDate++;
    }
  }));
  $('#wait').close();
  const placed = got.filter(p => p.lat != null).length, start = !raw || byPhoto || plan;
  if (start && !placed && !photos.length) throw new Error(noPlace());
  photos.push(...got);
  if (start) {
    if (!byPhoto) opt.pics = 'none'; // 預設只用位置，照片要使用者自己打開才放進影片
    askCheck();
    await fromPhotos();
  } else { $('#toast').hidden = true; await rebuild(); }
  $('#photoMsg').textContent = [`讀了 ${got.length} 張。`, noDate && `${noDate} 張沒有拍攝日期，未加入。請用原始檔，通訊軟體傳過的照片會遺失日期。`, byPhoto && placed < got.length && `${got.length - placed} 張沒有位置，排行程時沒有用到。`].filter(Boolean).join('');
}
// 排好後先請使用者檢查一次
const askCheck = () => { note = () => { $('#toast').hidden = true; $('#ckMsg').textContent = `用 ${photos.filter(p => p.lat != null && !p.day).length} 張照片的位置排好了。這些是推測的，不對的地方直接改。`; $('#ckBody').scrollTop = 0; if (!$('#check').open) $('#check').showModal(); }; };
async function fromPhotos() {
  await loadAdmin();
  const at = photos.filter(p => p.lat != null && !p.drop); if (!at.length) { photos.forEach(p => delete p.drop); throw new Error('至少要留一個地方。'); }
  const list = homes(at.filter(p => !p.day)).slice(0, 12);
  if (!picked) home = list[0];
  raw = parseTimeline(photoTimeline(at, home, admin)); fixed = { ...raw, fixes: [] }; byPhoto = true;
  lastData = { photos: at.map(({ time, iso, lat, lng, speed, day }) => ({ time, iso, lat, lng, speed, day })), home };
  if (!list.some(p => p.lat === home.lat && p.lng === home.lng)) list.unshift(home);
  $('#homeAt').replaceChildren(...list.map(p => el('option', { textContent: nameAt(p, admin), selected: p.lat === home.lat && p.lng === home.lng })));
  $('#homeAt').onchange = guard(e => { home = list[e.target.selectedIndex]; picked = true; mine.vehicle = {}; mine.off = {}; return fromPhotos(); });
  await begin();
}
const remember = async () => (await saved()).put('file', new Response(JSON.stringify(lastData)));
$('#keep').onchange = guard(async e => { e.target.checked ? await remember() : await (await saved()).delete('file'); });
function setYear(y) {
  opt.from = y.slice(0, 4) + '-01-01'; opt.to = y.slice(-4) + '-12-31'; opt.only = '';
  autoTitle('我去了哪裡');
}
// 只改自動產生的標題，自己打的保留
function autoTitle(tail) {
  if (opt.title && !/^\d{4}(–\d{4})?(我去了哪裡|.+之旅)$/.test(opt.title)) return;
  const a = opt.from.slice(0, 4), b = opt.to.slice(0, 4);
  opt.title = (a === b ? a : `${a}–${b}`) + tail;
}
$('#only').onchange = guard(e => {
  opt.only = e.target.value;
  const x = opt.only.startsWith('t:') && trip.trips.find(x => 't:' + x.s === opt.only);
  autoTitle(x ? tripName(x) + '之旅' : opt.only ? e.target.selectedOptions[0].dataset.name + '之旅' : '我去了哪裡');
  t = opt.intro ? 3 : 0; return rebuild();
});

$('#year').onchange = guard(e => { setYear(e.target.value); t = opt.intro ? 3 : 0; return rebuild(); });

// ---------- 重新計算 ----------
async function rebuild() {
  if (!raw) return;
  pause();
  trip = buildTrips(opt.repair ? fixed : raw, admin, opt);
  opt.only = trip.only;
  for (const p of trip.all) { p.label = mine.names[p.key] || (p.home ? opt.home || p.name : p.name); p.hidden = !!mine.hide[p.key]; }
  for (const l of trip.legs) { l.auto = l.vehicle; l.vehicle = mine.vehicle[l.s] ?? l.vehicle; l.off = !!mine.off[l.s]; }
  if (byPhoto) { // 交通工具是猜的，統計跟著使用者改過的走
    const by = {}; for (const l of trip.legs) by[VEH[l.vehicle]] = (by[VEH[l.vehicle]] ?? 0) + l.km;
    trip.stats.modes = Object.entries(by).sort((a, b) => b[1] - a[1]); trip.stats.km = trip.legs.reduce((a, l) => a + l.km, 0);
  }
  await placePhotos();
  syncForm(); lists();
  if (note) { note(); note = null; }
  await refresh();
}
let note = null; // 行程一排好就顯示，不等地圖下載
// 照片依拍攝時間歸到停留點；只解開真的會出現的那幾張，一整年的照片也不會塞爆記憶體
let noHeic = false;
async function placePhotos() {
  const usable = photos.filter(p => p.file && !p.skip && !p.bad), use = new Set();
  let stays = trip.legs.map(l => l.stay); stays = [...new Set(stays)];
  for (const s of trip.stays) { s.photos = []; s.pool = usable.filter(p => p.time >= s.s && p.time <= s.e); }
  stays = stays.filter(s => s.pool.length && opt.pics !== 'none');
  if (opt.pics === 'best') stays = stays.filter(s => !s.place.home).sort((a, b) => b.pool.length - a.pool.length).slice(0, 8);
  const per = stays.length > 20 ? 1 : 3;
  for (const s of stays) {
    const n = s.pool.length, k = Math.min(per, n), first = Array.from({ length: k }, (_, i) => s.pool[Math.floor((i + .5) * n / k)]); // 平均挑，不要都是同一刻拍的
    const got = [];
    for (const p of [...first, ...s.pool.filter(p => !first.includes(p)).slice(0, 5)]) if (got.length < k && await decode(p)) got.push(p);
    s.pics = got.sort((a, b) => a.time - b.time); s.photos = s.pics.map(p => p.img); got.forEach(p => use.add(p));
  }
  for (const p of photos) if (p.img && !use.has(p)) { p.img.close(); URL.revokeObjectURL(p.url); p.img = p.url = null; }
  shown = [...use];
}
async function decode(p) {
  if (p.img) return true;
  const heic = /\.hei[cf]$/i.test(p.file.name);
  if (heic && noHeic) return false;
  try {
    const b = await createImageBitmap(p.file), k = Math.min(1, 1600 / Math.max(b.width, b.height));
    p.img = await createImageBitmap(b, { resizeWidth: Math.round(b.width * k), resizeHeight: Math.round(b.height * k), resizeQuality: 'high' }); b.close();
    p.url = URL.createObjectURL(p.file); return true;
  } catch { p.bad = true; if (heic) noHeic = true; return false; }
}
let shown = [];
// 預覽只畫到螢幕實際顯示的像素數，看起來一樣清楚但省一半以上的 GPU
const previewPr = (w, h) => {
  const b = $('#frame').getBoundingClientRect(), k = Math.min(b.width / w, b.height / h) * devicePixelRatio;
  return Math.min(1, Math.max(.4, Math.ceil(k * 10) / 10));
};
async function refresh() {
  const [w, h] = RATIO[opt.ratio];
  await loadAssets(trip.places, opt.title);
  await recap.setView({ w, h, pr: previewPr(w, h), style: opt.style });
  arrange();
  if (!recap.segs.length) toast('這段期間沒有符合條件的旅行。試著把「離家多遠」調小。');
  t = Math.min(t, recap.duration);
  strip(); wave(); save(); show();
  const me = ++prepId, box = $('#prep');
  box.hidden = false; box.textContent = '正在下載地圖';
  await recap.prefetch(k => { if (me !== prepId) return false; box.textContent = `正在下載地圖 ${Math.floor(k * 100)}%，可以先編輯`; });
  if (me === prepId) { box.hidden = !sources.blurry; if (sources.blurry) box.textContent = '近景改用 NASA 備援地圖，會比較模糊'; }
}
let prepId = 0;
function arrange() {
  const set = () => recap.setTrip({ ...trip, legs: trip.legs.filter(l => !l.off) }, { ...opt, legSec: +opt.legSec, beat: beat() });
  set();
  if (music && opt.onChorus && recap.segs.length) { music.start = Math.max(0, music.chorus - recap.segs[0].t1); set(); } // 第一次抵達就是副歌進來的那一拍
}
$('#fit60').onclick = guard(async () => {
  pause();
  while (recap.duration > 60 && opt.legSec > .2) { opt.legSec = Math.round((opt.legSec - .05) * 100) / 100; arrange(); }
  syncForm(); await refresh();
  if (recap.duration > 60) toast('已經是最快的節奏，還是超過 60 秒。用「只看」選短一點的範圍，或隱藏幾段行程。');
});
$('#sample').onclick = guard(async () => { const r = await fetch('data/sample.json'); await open([new File([await r.blob()], 'sample.json')]); toast('這是虛構的範例。到「資料」可以換成你自己的時間軸。'); });

// ---------- 表單 ----------
function syncForm() {
  if (music) { // 拍數和「節奏」是同一個設定的兩種寫法
    const n = Math.max(1, Math.round(opt.legSec / music.beat.period)), bpm = Math.round(60 / music.beat.period);
    opt.beats = String(n);
    $('#bpm').textContent = { count: `這首約 ${bpm} BPM。超過 400 公里的移動會用兩倍，也就是 ${n * 2} 拍。`, snap: `這首約 ${bpm} BPM。照「節奏」設定的時間走，只把每次抵達移到最近的拍點。`, off: '照「節奏」設定的時間走，不管音樂的拍點。' }[opt.sync];
    $('#beats').hidden = opt.sync !== 'count';
  }
  for (const i of $$('[data-opt]')) i.type === 'radio' ? i.checked = i.value === opt[i.dataset.opt] : i.type === 'checkbox' ? i.checked = opt[i.dataset.opt] : i.value = opt[i.dataset.opt];
  for (const i of $$('input[type=range]')) i.style.setProperty('--p', (i.value - i.min) / (i.max - i.min) * 100 + '%');
  document.body.classList.toggle('one', opt.paint === 'one');
  $('#more summary').textContent = `畫質 ${opt.pr === '2' ? '4K' : opt.pr === '1' ? '1080p' : '720p'}，每秒 ${opt.fps} 格`;
  hints();
  $('#oneColor').hidden = opt.paint !== 'one'; document.body.style.setProperty('--one', opt.color);
  for (const o of $$('[data-out]')) o.textContent = FMT[o.dataset.out](opt[o.dataset.out]);
  const a = opt.from.slice(0, 4), b = opt.to.slice(0, 4), y = a === b ? a : `${a}–${b}`;
  $('#year').value = opt.from === a + '-01-01' && opt.to === b + '-12-31' && [...$('#year').options].some(o => o.value === y) ? y : '';
}
// 設定標題旁顯示目前的內容，不用展開就看得到
function hints() {
  const text = { pace: FMT.legSec(opt.legSec), photos: !photos.length ? '還沒加入' : byPhoto && opt.pics === 'none' ? '只用位置' : `${shown.length} 張`, music: music?.name ?? '可自動卡點', look: opt.style === 'night' ? '夜間燈光' : '衛星空照', places: trip ? `${trip.places.length} 個` : '', data: fixed?.fixes.length && opt.repair ? '已自動修正' : '' };
  for (const x of $$('[data-hint]')) x.textContent = text[x.dataset.hint];
  $('#undo').hidden = !Object.values(mine).some(o => Object.keys(o).length);
}
$('#undo').onclick = guard(() => { mine = { names: {}, hide: {}, vehicle: {}, off: {} }; return rebuild(); });
let timer;
for (const i of $$('[data-opt]')) i.addEventListener('input', () => {
  const k = i.dataset.opt, v = i.type === 'checkbox' ? i.checked : i.type === 'range' ? +i.value : i.value;
  if (i.type === 'date' && !v) return;
  opt[k] = v; if (k === 'beats') opt.legSec = v * music.beat.period;
  syncForm();
  if (['vol', 'fadeIn', 'fadeOut'].includes(k)) { save(); resound(); return; }
  clearTimeout(timer);
  timer = setTimeout(guard(['from', 'to', 'awayKm', 'minStay', 'repair', 'home', 'pics'].includes(k) ? rebuild : refresh), 250);
});
function lists() {
  const fx = fixed.fixes.filter(f => f.day >= opt.from && f.day <= opt.to);
  $('#fixes').hidden = !opt.repair || !fx.length;
  $('#fixes summary').textContent = `這段期間修正了 ${fx.length} 處`;
  $('#fixes ul').replaceChildren(...fx.map(f => el('li', {}, el('b', { textContent: +f.day.slice(5, 7) + '/' + +f.day.slice(8) }), f.text)));
  $('#places').replaceChildren(...trip.places.map(p => el('li', {},
    el('input', { type: 'checkbox', checked: !p.hidden, ariaLabel: `標出${p.label}`, onchange: guard(e => { p.hidden = !e.target.checked; p.hidden ? mine.hide[p.key] = 1 : delete mine.hide[p.key]; save(); show(); }) }),
    p.cc ? el('img', { src: `vendor/flags/${p.cc}.svg`, alt: p.cc.toUpperCase() }) : el('span'),
    el('input', { type: 'text', value: p.label, maxLength: 20, ariaLabel: `${p.name}的顯示名稱`, onchange: guard(e => { const v = e.target.value.trim(); v && v !== p.name ? mine.names[p.key] = v : delete mine.names[p.key]; return rebuild(); }) }),
    el('small', { textContent: p.home ? '住家' : p.days + ' 天' }))));
  onlyList(); if (byPhoto) stopList();
  const out = trip.legs.filter(l => !l.off && l.from.home && !l.to.home).length;
  $('#sum').textContent = `${out} 趟旅行，移動 ${Math.round(trip.stats.km).toLocaleString('en')} 公里`;
  let n = 0, month = '', ul;
  $('#legs').replaceChildren();
  for (const l of trip.legs) {
    const m = (opt.from.slice(0, 4) === opt.to.slice(0, 4) ? '' : l.day.slice(0, 4) + ' ') + MONTHS[l.day.slice(5, 7) - 1];
    if (m !== month) $('#legs').append(el('h2', { textContent: month = m }), ul = el('ul'));
    const i = l.off ? -1 : n++, name = `${l.from.label} 到 ${l.to.label}`;
    const li = el('li', { className: l.off ? 'off' : '' },
      el('button', { className: 'go', disabled: l.off, onclick: () => { pause(); t = (recap.segs[i].t0 + recap.segs[i].t1) / 2; show(); } }, name, el('small', { textContent: `${+l.day.slice(5, 7)}/${+l.day.slice(8)}，${Math.round(l.km)} 公里${byPhoto && !mine.vehicle[l.s] ? `，推測${VEH[l.vehicle]}` : ''}` })),
      el('label', { className: 'veh', title: `${VEH[l.vehicle]}，點一下可更改` }, el('img', { src: vehicleSvg(l.vehicle), alt: '' }),
        el('select', { ariaLabel: `${name}的交通工具`, onchange: guard(e => setVehicle(l, e.target.value)) },
          ...Object.entries(VEH).map(([k, v]) => el('option', { value: k, textContent: v, selected: k === l.vehicle })))),
      el('input', { type: 'checkbox', className: 'eye', checked: !l.off, title: l.off ? '放回影片' : '不放進影片', ariaLabel: `把${name}放進影片`, onchange: guard(() => { l.off ? delete mine.off[l.s] : mine.off[l.s] = 1; return rebuild(); }) }));
    li.style.setProperty('--c', i < 0 ? 'transparent' : COLORS[i % COLORS.length]);
    if (i >= 0) li.dataset.i = i;
    ul.append(li);
  }
  curI = -2;
  photoUI(); hints();
}
// ---------- 檢查行程（照片版）：一站一列，改交通工具、刪掉或補上 ----------
const md = d => `${+d.slice(5, 7)}/${+d.slice(8)}`;
function stopList() {
  const at = $$('#stops :is(select, button)').indexOf(document.activeElement), many = opt.from.slice(0, 4) !== opt.to.slice(0, 4);
  $('#stops').replaceChildren(...trip.legs.filter(l => !l.to.home).map(l => {
    const next = trip.legs[trip.legs.indexOf(l) + 1], back = next?.to.home && l.from.home ? next : null; // 單純來回的，回程一起改
    const a = (many ? l.day.slice(0, 4) + '/' : '') + md(l.day), b = md(l.stay.endDay);
    return el('li', {}, el('div', {}, el('b', { textContent: l.to.label }), el('small', { textContent: b === md(l.day) ? a : `${a} 到 ${b}` })),
      el('select', { ariaLabel: `怎麼去${l.to.label}`, onchange: guard(e => { for (const x of [l, back]) if (x) x.auto === e.target.value ? delete mine.vehicle[x.s] : mine.vehicle[x.s] = e.target.value; return rebuild(); }) }, ...Object.entries(VEH).map(([k, v]) => el('option', { value: k, textContent: v, selected: k === l.vehicle }))),
      el('button', { className: 'del', ariaLabel: `刪掉${l.to.label}`, title: '刪掉', textContent: '×', onclick: guard(() => { for (const p of photos) if (p.lat != null && p.time >= l.stay.s && p.time <= l.stay.e) p.drop = true; return fromPhotos(); }) }));
  }));
  if (!$('#stops').children.length) $('#stops').append(el('li', { className: 'hint', textContent: '沒有離家夠遠的地方。加更多照片，或在下面自己補上。' }));
  $('#undrop').hidden = !photos.some(p => p.drop);
  if (at >= 0) $$('#stops :is(select, button)')[at]?.focus();
}
$('#undrop').onclick = guard(() => { photos.forEach(p => delete p.drop); return fromPhotos(); });
for (const b of $$('.checkTrips')) b.onclick = () => $('#check').showModal();
// 台灣縣市的市區；國外用城市清單
const TW = { 台北: [25.05, 121.53], 新北: [25.012, 121.465], 基隆: [25.13, 121.74], 桃園: [24.99, 121.31], 新竹: [24.804, 120.97], 苗栗: [24.56, 120.82], 台中: [24.145, 120.675], 彰化: [24.08, 120.54], 南投: [23.91, 120.685], 雲林: [23.71, 120.54], 嘉義: [23.48, 120.45], 台南: [22.995, 120.21], 高雄: [22.63, 120.3], 屏東: [22.67, 120.49], 宜蘭: [24.755, 121.755], 花蓮: [23.975, 121.605], 台東: [22.755, 121.145], 澎湖: [23.567, 119.565], 金門: [24.435, 118.32], 馬祖: [26.16, 119.95] };
let stopAt = null;
$('#stopName').oninput = () => {
  stopAt = null; $('#stopName').setCustomValidity('');
  const q = $('#stopName').value.trim().replaceAll('臺', '台'), hit = q ? [...Object.entries(TW).map(([n, p]) => [...p, n, 1e9]), ...admin.cities].filter(c => c[2].startsWith(q) || (c[3] === 1e9 && q.startsWith(c[2]))).sort((a, b) => b[3] - a[3]).slice(0, 5) : [];
  $('#stopHits').replaceChildren(...hit.map(([lat, lng, n]) => {
    const cc = adminOf({ lat, lng }, admin)?.c, text = `${n}${cc && /^[A-Z]{2}$/.test(cc) ? `，${region.of(cc)}` : ''}`;
    return el('button', { type: 'button', textContent: text, onclick: () => { stopAt = { lat, lng }; $('#stopName').value = n; $('#stopHits').replaceChildren(); $('#stopFrom').focus(); } });
  }));
};
$('#stopFrom').onchange = () => { $('#stopTo').min = $('#stopFrom').value; if (!$('#stopTo').value || $('#stopTo').value < $('#stopFrom').value) $('#stopTo').value = $('#stopFrom').value; };
$('#addStop').onsubmit = guard(async e => {
  e.preventDefault();
  if (!stopAt) { const b = $('#stopHits button'); if (b) b.click(); else { $('#stopName').setCustomValidity('找不到這個地點，換附近的大城市試試'); $('#stopName').reportValidity(); return; } }
  const a = $('#stopFrom').value, b = $('#stopTo').value, put = (d, h) => { const t = new Date(`${d}T${h}`), z = -t.getTimezoneOffset(), iso = `${d}T${h}${z < 0 ? '-' : '+'}${String(Math.floor(Math.abs(z) / 60)).padStart(2, '0')}:${String(Math.abs(z) % 60).padStart(2, '0')}`; photos.push({ ...stopAt, iso, time: +t, day: 1 }); };
  put(a, '12:00:00'); put(b, '15:00:00');
  if (a < opt.from || b > opt.to) { opt.from = opt.from < a ? opt.from : a.slice(0, 4) + '-01-01'; opt.to = opt.to > b ? opt.to : b.slice(0, 4) + '-12-31'; }
  e.target.reset(); stopAt = null;
  await fromPhotos();
});
// 改了一段，同一條路線的其他段可以一起改
async function setVehicle(l, v) {
  const put = x => { v === x.auto ? delete mine.vehicle[x.s] : mine.vehicle[x.s] = v; }, pair = x => [x.from.key, x.to.key].sort().join('|');
  const more = trip.legs.filter(x => x !== l && x.vehicle !== v && pair(x) === pair(l));
  put(l);
  if (more.length) toast(`已改成${VEH[v]}。${l.from.label}和${l.to.label}之間還有 ${more.length} 段。`, ['一起改', () => { more.forEach(put); return rebuild(); }]);
  await rebuild();
}
// 「只看」選單：國家、地點、單趟旅行
const region = new Intl.DisplayNames('zh-Hant', { type: 'region' });
const tripName = x => x.places.slice().sort((a, b) => b.w - a.w)[0]?.label ?? '';
function onlyList() {
  const seen = trip.trips.flatMap(x => x.places), group = (label, list) => list.length ? [el('optgroup', { label }, ...list)] : [];
  const item = (value, text, name = text) => { const o = el('option', { value, textContent: text }); o.dataset.name = name; return o; };
  const cc = [...new Set(seen.map(p => p.cc))].filter(c => /^[a-z]{2}$/.test(c)), at = [...new Set(seen)].sort((a, b) => b.days - a.days);
  $('#only').replaceChildren(item('', '全部旅行'),
    ...group('國家或地區', cc.length > 1 ? cc.map(c => item('c:' + c, region.of(c.toUpperCase()))) : []),
    ...group('地點', at.map(p => item('p:' + p.name, p.label))),
    ...group('單趟旅行', trip.trips.filter(x => x.places.length).map(x => item('t:' + x.s, `${x.day.replaceAll('-', '/')} ${tripName(x)}`))));
  $('#only').value = opt.only;
}

// ---------- 照片與配樂 ----------
let waitFrom = 0;
const waited = () => { const s = Math.round((Date.now() - waitFrom) / 1000); $('#wtT').textContent = 'iPhone 正在準備照片'; $('#bar').removeAttribute('value'); $('#waited').textContent = `已經等了 ${s < 60 ? `${s} 秒` : `${Math.floor(s / 60)} 分 ${s % 60} 秒`}。等太久的話，按「重新來過」，改選 50 張以內。`; };
setInterval(() => { if (waitFrom && $('#wait').open) waited(); }, 1000);
$('#waitStop').onclick = () => location.reload(); // 網頁沒辦法叫 iPhone 停止複製，重新載入才會放掉
for (const f of $$('.pics')) {
  if (android) f.removeAttribute('accept'); // Android 的相簿選擇器會拿掉位置，不限類型才會開檔案總管
  // iPhone 把照片全部複製完才會通知網頁，這段時間至少要讓人知道在等什麼
  if (phone && !android) { f.onclick = () => { waitFrom = Date.now(); waited(); $('#wait').showModal(); }; f.oncancel = () => $('#wait').close(); }
  f.onchange = guard(async e => { const x = [...e.target.files]; e.target.value = ''; $('#wait').close(); $('#byPhoto').close(); if (x.length) await addPhotos(x, !!f.closest('dialog')); });
}
for (const b of $$('.byPhoto')) b.onclick = () => $('#byPhoto').showModal();
if (android) $('#onePics').classList.add('main');
for (const x of $$('[data-for]')) x.hidden = !x.dataset.for.split(' ').includes(android ? 'android' : phone ? 'iphone' : 'desk');
function photoUI() {
  $('#photoList').replaceChildren(...shown.map(p => el('li', {}, el('button', { title: '換掉這張', ariaLabel: '不要用這張照片', onclick: guard(() => { p.skip = true; return rebuild(); }) }, el('img', { src: p.url, alt: '' })))));
  $('#heic').hidden = !noHeic; $('#picSeg').hidden = $('#picWhy').hidden = !photos.some(p => p.file);
}
$('#music').onchange = guard(async e => {
  const f = e.target.files[0]; if (!f) return;
  audio ??= new AudioContext({ sampleRate: 48000 });
  let buf;
  try { buf = await audio.decodeAudioData(await f.arrayBuffer()); } catch { throw new Error(`無法讀取「${f.name}」。請改用 MP3、M4A 或 WAV。`); }
  e.target.value = ''; pause();
  const d = buf.getChannelData(0).slice(); // 左右聲道混在一起判斷，才不會漏掉偏一邊的樂器
  if (buf.numberOfChannels > 1) { const e = buf.getChannelData(1); for (let i = 0; i < d.length; i++) d[i] = (d[i] + e[i]) / 2; }
  const n = 240, step = Math.floor(d.length / n), peaks = Array.from({ length: n }, (_, i) => { let m = 0; for (let k = i * step; k < (i + 1) * step; k += 16) m = Math.max(m, Math.abs(d[k])); return m; }), top = Math.max(...peaks, .01);
  music = { buf, name: f.name.replace(/\.[^.]+$/, ''), start: 0, peaks: peaks.map(p => p / top), beat: findBeat(d, buf.sampleRate) };
  music.chorus = findChorus(d, buf.sampleRate, music.beat);
  $('#chorusAt').textContent = `副歌大約從 ${clock(music.chorus)} 開始。猜錯的話，直接拖動上面的區段。`;
  syncForm();
  $('#mix').hidden = false; hints(); $('#wave').scrollIntoView({ block: 'nearest' }); await refresh();
});
$('#noMusic').onclick = guard(() => { pause(); music = null; $('#mix').hidden = true; $('#musicMsg').textContent = '沒有配樂。'; hints(); return refresh(); });
// 影片時間裡的拍點：歌曲從 start 秒開始放，所以要扣掉
const beat = () => music && opt.sync !== 'off' ? { count: opt.sync === 'count', period: music.beat.period, phase: ((music.beat.phase - music.start) % music.beat.period + music.beat.period) % music.beat.period } : null;
const moved = guard(async () => { if (opt.sync !== 'off') { pause(); await refresh(); } else resound(); });

// 預覽和匯出共用：從影片第 at 秒開始播，回傳音源節點
function soundtrack(ctx, at) {
  const s = ctx.createBufferSource(), g = ctx.createGain(), D = recap.duration, v = opt.vol / 100, fi = +opt.fadeIn, fo = +opt.fadeOut, now = ctx.currentTime;
  const level = x => v * Math.min(1, fi ? x / fi : 1, fo ? Math.max(0, D - x) / fo : 1);
  s.buffer = music.buf; s.loop = true; s.connect(g).connect(ctx.destination);
  g.gain.setValueAtTime(level(at), now);
  for (const x of [fi, D - fo, D].filter(x => x > at)) g.gain.linearRampToValueAtTime(level(x), now + x - at);
  s.start(now, (music.start + at) % music.buf.duration);
  return s;
}
function wave() {
  if (!music) return;
  const c = $('#wave canvas'), w = c.width = (c.clientWidth || 288) * devicePixelRatio, h = c.height = 64 * devicePixelRatio, g = c.getContext('2d'), L = music.buf.duration, bar = w / music.peaks.length;
  const used = x => ((x * L - music.start) % L + L) % L < recap.duration; // 太短會從頭重複
  music.peaks.forEach((p, i) => { g.fillStyle = used((i + .5) / music.peaks.length) ? '#ff8a3d' : '#2a5078'; const y = Math.max(2, p * h * .92); g.fillRect(i * bar, (h - y) / 2, bar * .66, y); });
  $('#musicMsg').textContent = `${music.name}，從 ${clock(music.start)} 開始${L < recap.duration ? '，歌曲比影片短，會重複播放' : ''}`;
  Object.assign($('#wave'), { ariaValueMax: L.toFixed(0), ariaValueNow: music.start.toFixed(0), ariaValueText: clock(music.start) });
}
function cue(x) { opt.onChorus = $('[data-opt=onChorus]').checked = false; music.start = Math.min(Math.max(0, x), Math.max(0, music.buf.duration - 1)); wave(); }
{
  const b = $('#wave'); let from = null;
  b.onpointerdown = e => { b.setPointerCapture(e.pointerId); const r = b.getBoundingClientRect(), at = (e.clientX - r.left) / r.width * music.buf.duration; if (at < music.start || at > music.start + recap.duration) cue(at); from = at - music.start; };
  b.onpointermove = e => { if (!b.hasPointerCapture(e.pointerId)) return; const r = b.getBoundingClientRect(); cue((e.clientX - r.left) / r.width * music.buf.duration - from); };
  b.onpointerup = () => moved();
  b.onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); cue(music.start + d); moved(); } };
}
function resound() { if (playing && node) { node.stop(); node = soundtrack(audio, t); } }

// ---------- 播放 ----------
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function show() {
  if (busy) return;
  drawn = recap.draw(t);
  $('#time').textContent = drawn || playing ? `${clock(t)} / ${clock(recap.duration)}` : '正在載入地圖';
  head();
}
function pause() { playing = false; $('#play').classList.remove('on'); $('#play').ariaLabel = '播放'; node?.stop(); node = null; }
function play() {
  if (t >= recap.duration - .05) t = 0;
  playing = true; $('#play').classList.add('on'); $('#play').ariaLabel = '暫停';
  if (music) { audio.resume(); node = soundtrack(audio, t); }
  let last = performance.now();
  requestAnimationFrame(function tick(now) {
    if (!playing) return;
    if (drawn) t += Math.max(0, now - last) / 1000; // 圖磚沒到齊時停在原地等
    last = now;
    if (t >= recap.duration) { t = recap.duration; pause(); }
    show(); if (playing) requestAnimationFrame(tick);
  });
}
$('#play').onclick = () => playing ? pause() : play();
recap.canvas.onclick = () => { if (raw && !busy) $('#play').click(); };
// 上一段、下一段：停在行進到一半的畫面
function step(d) {
  pause();
  const mids = recap.segs.map(s => (s.t0 + s.t1) / 2), all = [0, ...mids, recap.duration];
  t = d > 0 ? all.find(x => x > t + .02) ?? recap.duration : all.findLast(x => x < t - .02) ?? 0;
  show();
}
$('#prev').onclick = () => step(-1); $('#next').onclick = () => step(1);
addEventListener('keydown', e => {
  if (!raw || busy || $('#done').open || e.target.closest('input,select,summary,textarea')) return;
  if (e.code === 'Space' && !e.target.closest('button')) { e.preventDefault(); $('#play').click(); }
  if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') { e.preventDefault(); step(e.code === 'ArrowLeft' ? -1 : 1); }
});
// 拖曳後圖磚陸續到齊時補畫
setInterval(() => { if (!drawn && !playing && !busy) show(); }, 60);

// ---------- 時間軸：每段移動一道弧，橫軸是影片時間 ----------
let W = 1, curI = -2;
function strip() {
  const box = $('#strip svg'), H = 92, base = H - 24, X = s => s / recap.duration * W;
  W = box.clientWidth || 800;
  const max = Math.max(1, ...recap.segs.map(g => g.l.km)), out = recap.segs.length ? recap.outro : 0;
  let s = `<rect width="${W}" height="${H}" fill="transparent"/>`, month = '', free = -99;
  if (opt.intro) s += `<circle cx="${X(1.5)}" cy="${base - 14}" r="11" fill="#17375a" stroke="#a8c1d9" stroke-width="2"/>`;
  recap.segs.forEach((g, i) => {
    const a = X(g.t0), b = X(g.t2), h = 14 + 46 * Math.sqrt(g.l.km / max), many = opt.from.slice(0, 4) !== opt.to.slice(0, 4), m = g.l.day.slice(0, many ? 4 : 7);
    s += `<path data-i="${i}" d="M${a + 1} ${base}C${a + (b - a) * .15} ${base - h * 1.33} ${b - (b - a) * .15} ${base - h * 1.33} ${b - 1} ${base}" fill="${g.color}" fill-opacity=".2" stroke="${g.color}" stroke-width="2.5"/>`;
    if (m !== month) {
      month = m;
      s += `<line x1="${a}" x2="${a}" y1="${base}" y2="${base + 6}" stroke="#2a5078" stroke-width="2"/>`;
      if (a > free) { const text = many ? m : +m.slice(5) + '月'; s += `<text x="${a + 1}" y="${H - 3}">${text}</text>`; free = a + 32; }
    }
  });
  if (opt.stats) for (const [i, k] of [.9, .55, .3].entries()) s += `<rect x="${X(out + 1.2)}" y="${base - 30 + i * 11}" width="${X(3) * k}" height="6" rx="3" fill="#a8c1d9"/>`;
  box.innerHTML = s + `<line x1="0" x2="${W}" y1="${base}" y2="${base}" stroke="#2a5078" stroke-width="2"/><g id="head"><line y1="0" y2="${base}" stroke="#f1f6fb" stroke-width="2"/><circle cy="${base}" r="7" fill="#ff8a3d" stroke="#f1f6fb" stroke-width="2"/></g>`;
  $('#strip').ariaValueMax = recap.duration.toFixed(1);
  $('#outInfo').textContent = `${Math.round(recap.duration)} 秒，${recap.segs.length} 段移動`;
  $('#fit60').hidden = recap.duration <= 60;
  curI = -2;
}
function head() {
  $('#head')?.setAttribute('transform', `translate(${t / recap.duration * W})`);
  const i = t < recap.introEnd ? -1 : recap.segs.findIndex(s => t < s.t2), n = i < 0 && t >= recap.introEnd ? recap.segs.length : i;
  if (n === curI) return; // 換段時才更新清單
  curI = n;
  const g = recap.segs[n];
  for (const p of $$('#strip path')) p.style.opacity = +p.dataset.i <= n ? 1 : .42;
  $('#legs [aria-current]')?.removeAttribute('aria-current');
  const li = $(`#legs li[data-i="${n}"]`);
  if (li) { li.setAttribute('aria-current', 'true'); const b = $('#trips'), y = li.offsetTop - b.offsetTop; if (y < b.scrollTop + 60 || y > b.scrollTop + b.clientHeight - 90) b.scrollTo({ top: y - b.clientHeight / 2, behavior: 'smooth' }); }
  $('#strip').ariaValueNow = t.toFixed(1); $('#strip').ariaValueText = g ? `${g.l.day}，${g.l.from.label} 到 ${g.l.to.label}` : n < 0 ? '開場' : '片尾';
}
{
  const s = $('#strip'), move = e => { const b = s.getBoundingClientRect(); t = Math.min(recap.duration, Math.max(0, (e.clientX - b.left) / b.width * recap.duration)); show(); };
  s.onpointerdown = e => { pause(); s.setPointerCapture(e.pointerId); move(e); };
  s.onpointermove = e => { if (s.hasPointerCapture(e.pointerId)) move(e); };
}
let sizeT;
addEventListener('resize', () => { clearTimeout(sizeT); if (raw && !busy) sizeT = setTimeout(guard(async () => { const [w, h] = RATIO[opt.ratio]; await recap.setView({ w, h, pr: previewPr(w, h), style: opt.style }); strip(); show(); }), 200); });

// ---------- 匯出 ----------
const size = b => b > 1e6 ? (b / 1048576).toFixed(0) + ' MB' : Math.ceil(b / 1024) + ' KB';
let last;
function finish(blob, name) {
  if (last) URL.revokeObjectURL(last);
  last = URL.createObjectURL(blob);
  const a = $('#done a'), file = new File([blob], name, { type: blob.type }), can = phone && !!navigator.canShare?.({ files: [file] });
  a.href = last; a.download = name; a.classList.toggle('main', !can);
  $('#share').hidden = !can;
  $('#share').onclick = () => navigator.share({ files: [file] }).catch(e => { if (e.name !== 'AbortError') toast('無法開啟分享，請改按「下載」。'); });
  if (!can) a.click();
  $('#result').replaceChildren(blob.type.startsWith('video') ? el('video', { src: last, controls: true, loop: true, playsInline: true }) : el('img', { src: last, alt: '統計海報' }));
  $('#done p').textContent = `${can ? '影片做好了' : '已存到「下載」'}：${name}（${size(blob.size)}）`;
  $('#done').showModal();
}
$('#back').onclick = () => $('#done').close();
$('#done').onclose = () => $('#result').replaceChildren();
const fileName = ext => `${(opt.title || '時間軸回顧').replace(/[\\/:*?"<>|]/g, '')}.${ext}`;
async function exporting(job) {
  if (!recap.segs.length) throw new Error('目前沒有任何移動可以匯出。');
  pause(); clearTimeout(timer); prepId++; $('#prep').hidden = true; busy = true; stop = false; tab('out', true); document.body.classList.add('busy'); $('#outOpts').hidden = true; $('#progress').hidden = false;
  const [w, h] = RATIO[opt.ratio], awake = await navigator.wakeLock?.request('screen').catch(() => null); // 匯出時不讓螢幕休眠
  try {
    recap.failed = 0;
    await recap.setView({ w, h, pr: +opt.pr, style: opt.style });
    await recap.prefetch(k => { status(k, `正在下載地圖 ${Math.floor(k * 100)}%`); return !stop; });
    if (stop) return;
    await job();
    if (sources.blurry) toast('近景衛星圖的來源暫時連不上，有些地方改用 NASA 的圖，近看會比較模糊。晚點重新整理網頁再匯出，就會變清楚。');
    else if (recap.failed) toast(`有 ${recap.failed} 次地圖載入失敗，部分畫面可能較模糊。網路穩定時再匯出一次。`);
  } finally {
    awake?.release();
    busy = false; document.body.classList.remove('busy'); $('#progress').hidden = true; $('#outOpts').hidden = false;
    await recap.setView({ w, h, pr: previewPr(w, h), style: opt.style }); show();
  }
}
const status = (k, m) => { $('#progress progress').value = k; $('#progress p').textContent = m; };

$('#export').onclick = guard(() => exporting(async () => {
  const M = await import('./vendor/mediabunny.min.mjs'), fps = +opt.fps, pr = +opt.pr, N = Math.ceil(recap.duration * fps);
  const { width, height } = recap.canvas, bitrate = Math.round(14e6 * (width * height / 2073600) ** .8 * (fps / 30) ** .6);
  if (!await M.canEncodeVideo('avc', { width, height, bitrate })) throw new Error(`這個瀏覽器無法編碼 ${pr > 1 ? '4K ' : ''}H.264 影片。${pr > .7 ? `請改選 ${pr > 1 ? '1080p' : '720p'}，或` : '請'}改用新版的 Chrome、Edge 或 Safari。`);
  const out = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
  const video = new M.CanvasSource(recap.canvas, { codec: 'avc', bitrate });
  out.addVideoTrack(video, { frameRate: fps });
  let sound;
  if (music) {
    if (!await M.canEncodeAudio('aac')) (await import('./vendor/aac-encoder.min.mjs')).registerAacEncoder(); // Firefox 與舊版 Safari 沒有內建 AAC
    sound = new M.AudioBufferSource({ codec: 'aac', bitrate: 192000 }); out.addAudioTrack(sound); }
  await out.start();
  if (sound) {
    const off = new OfflineAudioContext(2, Math.ceil(recap.duration * 48000), 48000);
    soundtrack(off, 0);
    await sound.add(await off.startRendering()); sound.close();
  }
  const begin = performance.now();
  for (let i = 0; i < N; i++) {
    if (stop) { await out.cancel(); return; }
    await recap.drawExact(i / fps);
    await video.add(i / fps, 1 / fps);
    if (i % 10 === 0) {
      const left = (performance.now() - begin) / (i + 1) * (N - i) / 1000;
      status(i / N, `第 ${i + 1} / ${N} 格${i > 60 ? `，大約還要 ${left > 90 ? Math.round(left / 60) + ' 分鐘' : Math.ceil(left) + ' 秒'}` : ''}。${phone ? '請保持螢幕亮著，不要切到別的 App' : '請保持這個分頁開著'}。`);
      await new Promise(r => setTimeout(r));
    }
  }
  status(1, '正在寫入檔案');
  await out.finalize();
  finish(new Blob([out.target.buffer], { type: 'video/mp4' }), fileName('mp4'));
}));
$('#poster').onclick = guard(() => exporting(async () => {
  status(.5, '正在產生海報');
  const s = recap.opt.stats;
  recap.opt.stats = true; // 海報一定要有統計，不受片尾設定影響
  try { await recap.drawExact(recap.outro + 5.2); } finally { recap.opt.stats = s; }
  finish(await new Promise(r => recap.canvas.toBlob(r, 'image/png')), fileName('png'));
}));
$('#cancel').onclick = () => { stop = true; };

// ---------- 手機分頁：再點一次收起來，看大一點的預覽 ----------
function tab(to, stay) {
  const b = document.body.dataset; b.tab = b.tab === to && !stay ? '' : to;
  for (const x of $$('#tabs button')) x.ariaPressed = x.dataset.to === b.tab;
  if (raw && !busy) { strip(); head(); wave(); }
}
for (const x of $$('#sets button')) x.onclick = () => { $('#' + x.dataset.set).open = true; for (const y of $$('#sets button')) y.ariaPressed = x === y; $('#groups').scrollTop = 0; };
for (const x of $$('#tabs button')) x.onclick = () => { if (!busy) tab(x.dataset.to); };
$('#sound').ontoggle = wave;

// ---------- iPhone 捷徑：網站選日期，捷徑讀相簿的時間和位置，回來貼上 ----------
const year = new Date().getFullYear();
$('#when').replaceChildren(...[0, 1, 2, 3].map(i => el('option', { value: year - i, textContent: `${year - i} 年` })), el('option', { value: '', textContent: '自己選日期' }));
$('#whenFrom').value = `${year}-01-01`; $('#whenTo').value = `${year}-12-31`;
$('#when').onchange = e => { const y = e.target.value; $('#whenDays').hidden = !!y; if (y) { $('#whenFrom').value = `${y}-01-01`; $('#whenTo').value = `${y}-12-31`; } };
const DETAIL_NOTE = {
  '1260': '每 10 天隨機抽樣最多 35 張（整年最多約 1,260 張），1 次跑完不用來回，也不易被單趟爆拍搶光名額。照片多時請先關閉「低耗電模式」。',
  '630': '每 10 天隨機抽樣最多 18 張（整年最多約 630 張），速度更快、舊機或低記憶體時較不易閃退。',
};
const syncDetail = () => { $('#detailNote').textContent = DETAIL_NOTE[$('#detail').value] ?? ''; };
$('#detail').onchange = syncDetail; syncDetail();
const BATCH_LIMIT = 400, PARTS = 3, DEFAULT_BUDGET = 1260;
const addDay = d => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };
const runShortcut = (a, b) => {
  const chunks = dateChunks(a, b, PARTS);
  const budget = +$('#detail').value || DEFAULT_BUDGET;
  const limit = Math.max(15, Math.min(400, Math.round(budget / chunks.length)));
  const payload = [limit, ...chunks.map(([s, e]) => `${s}|${addDay(e)}`)].join('\n');
  location.href = `shortcuts://run-shortcut?name=TravelRecap&input=text&text=${encodeURIComponent(payload)}`;
};
$('#runShort').onclick = guard(() => {
  const a = $('#whenFrom').value, b = $('#whenTo').value; $('#whenTo').setCustomValidity(!a || !b || a > b ? '結束日要在開始日之後' : ''); if (!$('#whenTo').reportValidity()) return;
  localStorage.recapRange = JSON.stringify([a, b]);
  localStorage.removeItem('recapBatch');
  runShortcut(a, b);
});
async function finishShots(got) {
  if (!got.length) throw new Error('這段時間沒有帶位置的照片。換個日期，或到「設定、隱私權、定位服務、相機」確認有開啟位置。');
  localStorage.removeItem('recapBatch');
  photos = got; opt.pics = 'none'; picked = false; mine.vehicle = {}; mine.off = {}; setYear(got[0].iso.slice(0, 4) + '–' + got.at(-1).iso.slice(0, 4));
  $('#pasteBox').close(); history.replaceState(null, '', location.pathname);
  askCheck(); await fromPhotos();
}
async function takeList(text) {
  let range = []; try { range = JSON.parse(localStorage.recapRange ?? '[]'); } catch { /* 沒記到就全部都用 */ }
  const trimmed = text.trim(), got = readList(trimmed, ...range), info = readBatch(trimmed);
  if (!got) throw new Error('剪貼簿裡不是捷徑的結果。請重新執行捷徑，再回來貼上。');
  let st = null; try { st = JSON.parse(localStorage.recapBatch ?? 'null'); } catch { st = null; }
  const all = st?.shots?.length ? mergeShots(st.shots, got) : got;
  if (info && info.count >= BATCH_LIMIT && st && st.to) {
    const nextCur = info.last && info.last > st.cur ? info.last : addDay(info.last || st.cur);
    if (nextCur <= st.to) {
      localStorage.recapBatch = JSON.stringify({ ...st, cur: nextCur, batch: st.batch + 1, shots: all });
      const days = new Set(all.map(p => p.iso.slice(0, 10))).size;
      $('#psT').textContent = `第 ${st.batch} 批讀好了（已讀到 ${info.last || st.cur}）`;
      $('#psDesc').textContent = `照片較多，每批最多 ${BATCH_LIMIT} 張才不會閃退。目前已收集 ${all.length} 筆位置（${days} 天），請按下面繼續讀下一批。`;
      $('#paste').hidden = true; $('#pasteText').hidden = true;
      $('#pasteNext').hidden = false; $('#pasteNext').textContent = `繼續讀下一批（從 ${nextCur} 起）`;
      $('#pasteFinish').hidden = !all.length;
      $('#pasteNext').onclick = guard(() => { history.replaceState(null, '', location.pathname); $('#pasteBox').close(); runShortcut(nextCur, st.to); });
      $('#pasteFinish').onclick = inBox(() => finishShots(all));
      return;
    }
  }
  await finishShots(all);
}
const inBox = f => async e => { $('#pasteMsg').textContent = ''; try { await f(e); } catch (x) { console.warn(x); if ($('#pasteBox').open) $('#pasteMsg').textContent = x.message; else toast(x.message); } }; // 視窗開著時，提示要寫在視窗裡才看得到
$('#paste').onclick = inBox(async () => {
  let text; try { text = await navigator.clipboard.readText(); } catch { $('#pasteText').hidden = false; throw new Error('讀不到剪貼簿。請長按下面的格子，自己貼上。'); }
  await takeList(text);
});
$('#pasteText').oninput = inBox(e => { const x = e.target.value; e.target.value = ''; return takeList(x); });
const pasting = () => {
  if (location.hash === '#paste' && !$('#pasteBox').open) {
    let st = null; try { st = JSON.parse(localStorage.recapBatch ?? 'null'); } catch { st = null; }
    $('#paste').hidden = false; $('#pasteNext').hidden = true; $('#pasteFinish').hidden = true; $('#pasteMsg').textContent = ''; $('#pasteText').hidden = true;
    if (st && st.batch > 1) {
      $('#psT').textContent = `第 ${st.batch} 批照片讀好了`;
      $('#psDesc').textContent = `按「貼上」，再點浮出來的「貼上」合併這批資料（目前已收集 ${st.shots?.length ?? 0} 筆位置）。`;
    } else {
      $('#psT').textContent = '照片的時間和位置讀好了';
      $('#psDesc').textContent = '按「貼上」，再點浮出來的「貼上」，就會排出行程。只有時間和位置，沒有照片。';
    }
    $('#byPhoto').close(); $('#pasteBox').showModal();
  }
};
addEventListener('hashchange', pasting);

// ---------- 開場 ----------
for (const f of $$('.file')) f.onchange = guard(async e => { const x = [...e.target.files]; e.target.value = ''; await open(x); });
let over = 0;
addEventListener('dragenter', e => { if (!busy && e.dataTransfer.types.includes('Files')) { over++; $('#drop').hidden = false; } });
addEventListener('dragleave', () => { over = Math.max(0, over - 1); if (!over) $('#drop').hidden = true; });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', guard(async e => { e.preventDefault(); over = 0; $('#drop').hidden = true; const x = [...e.dataTransfer.files]; if (!busy) await (x.some(isPic) ? addPhotos(x) : open(x)); }));
let globeId = 0;
async function startGlobe() {
  const me = ++globeId;
  await recap.setView({ w: 1920, h: 1080, pr: 1, style: 'satellite' });
  if (raw || me !== globeId) return;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let sec = 0, prev = 0;
  requestAnimationFrame(function spin(now) {
    if (raw || me !== globeId) return;
    if (recap.globe(sec) && !still) sec += Math.min(.05, (now - prev) / 1000);
    prev = now;
    requestAnimationFrame(spin);
  });
}
async function goHome() {
  if (busy) return;
  pause(); clearTimeout(timer); prepId++; $('#prep').hidden = true; $('#toast').hidden = true;
  for (const p of photos) if (p.img) { p.img.close(); URL.revokeObjectURL(p.url); p.img = p.url = null; }
  raw = fixed = trip = lastData = home = null; photos = []; shown = []; byPhoto = false; picked = false;
  $('#keep').checked = false;
  await globalThis.caches?.open('timeline').then(c => c.delete('file')).catch(() => {});
  document.body.classList.remove('byphoto');
  document.body.classList.add('empty');
  history.replaceState(null, '', location.pathname);
  await startGlobe();
}
for (const b of $$('.goHome')) b.onclick = guard(goHome);

guard(async () => {
  tab('trips', true); pasting();
  const old = await globalThis.caches?.open('timeline').then(c => c.match('file')).catch(() => null);
  if (old) { $('#keep').checked = true; return open([new File([await old.blob()], 'Timeline.json')]); }
  await startGlobe();
})();
