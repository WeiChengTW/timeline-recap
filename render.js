// 影片引擎：frame(t) 只由時間決定畫面，預覽與匯出共用同一套
import * as maplibregl from './vendor/maplibre-gl.mjs';
import { km } from './core.js';

export const COLORS = ['#ff8a3d', '#2fd67b', '#a977ff', '#ff6b7d', '#38c6f4', '#c8ee4f', '#ffc933', '#6f8dff', '#ff7fd1', '#35dcc0'];
const SERIF = '"Noto Serif TC"', SANS = '"Chiron GoRound TC Variable","Microsoft JhengHei UI","PingFang TC",sans-serif';
export const MONTHS = '一二三四五六七八九十'.split('').concat('十一', '十二').map(m => m + '月');
// 地圖圖磚一律 1024px，依序找：網站內建 → 瀏覽器快取 → 網路。
// 遠景（bluemarble）與夜景用 NASA，失敗改 EOX；近景（s2cloudless）用 EOX，失敗改把 NASA 的圖放大
const store = globalThis.caches?.open('tiles2').catch(() => null);
globalThis.caches?.delete('tiles'); // 舊版快取
const TAIWAN = [[3, 2, 4, 6, 7], [4, 5, 8, 12, 14], [5, 11, 15, 25, 28], [6, 25, 29, 51, 55], [7, 53, 57, 104, 108], [8, 108, 113, 211, 216], [9, 217, 224, 424, 430]]; // 內建的台灣與周邊近景：[層級, y 起, y 迄, x 起, x 迄]
export const sources = { blurry: 0 }; // 有幾張近景用了模糊的備援圖，給介面顯示提示
const misses = {}; // 同一來源連續失敗 8 次就不再等它，直到重新整理
async function get(from, url) {
  for (let i = 0; ; i++) {
    if (misses[from] >= 8) throw new Error(`${from} 暫時連不上`);
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!r.ok || !r.headers.get('content-type')?.startsWith('image/')) throw new Error(`地圖載入失敗（${r.status}）`);
      const b = await r.blob(); misses[from] = 0; return b;
    } catch (e) { misses[from] = (misses[from] ?? 0) + 1; if (i >= 2) throw e; }
    await new Promise(r => setTimeout(r, 600 * 2 ** i));
  }
}
function eox(l, z, y, x) {
  const R = 20037508.342789244, s = 2 * R / 2 ** z, w = x * s - R, n = R - y * s;
  return get('EOX', `https://tiles.maps.eox.at/wms?service=WMS&version=1.1.1&request=GetMap&srs=EPSG:3857&format=image/jpeg&styles=&width=1024&height=1024&layers=${l}_3857&bbox=${w},${n - s},${w + s},${n}`);
}
// NASA 是 256px 小圖磚，最多到第 8 層；拼 4×4 張剛好等於一張 1024px
const GIBS = { bluemarble: 'BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{t}.jpg', blackmarble: 'VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{t}.png' };
async function nasa(l, z, y, x, near) {
  const Z = Math.min(z + 2, 8), n = 2 ** (Z - z), size = 1024 / Math.max(n, 1); // n < 1 時整張都落在同一塊小圖磚裡
  const c = Object.assign(document.createElement('canvas'), { width: 1024, height: 1024 }), g = c.getContext('2d');
  const one = async (ty, tx, dx, dy, crop) => {
    const b = await createImageBitmap(await get('NASA', `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${GIBS[l].replace('{t}', `${Z}/${ty}/${tx}`)}`));
    crop ? g.drawImage(b, crop[0], crop[1], crop[2], crop[2], 0, 0, 1024, 1024) : g.drawImage(b, dx, dy, size, size);
  };
  if (n >= 1) await Promise.all(Array.from({ length: n * n }, (_, i) => { const a = i % n, d = Math.floor(i / n); return one(y * n + d, x * n + a, a * size, d * size); }));
  else await one(Math.floor(y * n), Math.floor(x * n), 0, 0, [(x * n % 1) * 256, (y * n % 1) * 256, 256 * n]);
  if (near) { // 調成 Sentinel-2 的色調，和內建的台灣圖接在一起才不會有明顯接縫；數字由重疊的圖磚量出來
    const im = g.getImageData(0, 0, 1024, 1024), d = im.data, sea = [16.5, 27, 44.7], land = [0, 6, 9], gain = [1, 1, 1.3];
    for (let i = 0; i < d.length; i += 4) {
      const k = Math.min(1, Math.max(0, (d[i + 2] - Math.max(d[i], d[i + 1]) + 2) / 10)); // 1 是海，0 是陸地
      for (let j = 0; j < 3; j++) d[i + j] = k * (sea[j] + .15 * d[i + j]) + (1 - k) * (land[j] + gain[j] * d[i + j]);
    }
    g.putImageData(im, 0, 0);
  }
  return new Promise(r => c.toBlob(r, 'image/jpeg', .92));
}
const local = new Set(TAIWAN.flatMap(([z, y0, y1, x0, x1]) => { const o = []; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) o.push(`${z}-${y}-${x}`); return o; }));
const flying = new Map(); // 地圖和預先下載常同時要同一張，只抓一次
function tile(l, z, y, x) {
  const k = `${l}/${z}/${y}/${x}`;
  if (!flying.has(k)) flying.set(k, load(k, l, z, y, x).finally(() => flying.delete(k)));
  return flying.get(k).then(b => b.arrayBuffer());
}
async function load(k, l, z, y, x) {
  const t = `${z}-${y}-${x}`, own = l === 'bluemarble' && z < 3 ? 'globe' : l === 's2cloudless-2024' && local.has(t) ? 'taiwan' : null;
  if (own) return get('site', `data/${own}/${t}.jpg`);
  const c = await store, key = `https://tiles.invalid/${k}`, hit = await c?.match(key).catch(() => null);
  if (hit) return hit.blob();
  const near = l === 's2cloudless-2024', first = near ? eox : nasa;
  let b, spare = false;
  try { b = await first(l, z, y, x); } catch { spare = true; if (near) sources.blurry++; b = near ? await nasa('bluemarble', z, y, x, true) : await eox(l, z, y, x); }
  if (!(near && spare)) c?.put(key, new Response(b, { headers: { 'content-type': 'image/jpeg' } })).catch(() => {}); // 備援的模糊近景不存，下次再試清楚的
  return b;
}
maplibregl.addProtocol('eox', async ({ url }) => { const [l, z, y, x] = url.slice(6).split('/'); return { data: await tile(l, +z, +y, +x) }; });
export const STYLES = {
  satellite: { layer: 's2cloudless-2024', max: 12, credit: 'Sentinel-2 cloudless 2024 by EOX (s2maps.eu), contains modified Copernicus Sentinel data. Blue Marble: NASA' },
  night: { layer: 'blackmarble', max: 6, credit: 'Black Marble: NASA' },
};

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, k) => a + (b - a) * k;
const inOut = k => k < .5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2;
const out = k => 1 - (1 - k) ** 3;
const mx = lng => (lng + 180) / 360;
const my = lat => .5 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / (2 * Math.PI);
const unproj = (x, y) => [x * 360 - 180, Math.atan(Math.exp((.5 - y) * 2 * Math.PI)) * 360 / Math.PI - 90];

// 俯視的交通工具，車頭朝上
const body = {
  plane: `<path d="M50 4c5 0 7 9 7 17v17l37 25v8L57 60v20l12 9v6l-19-5-19 5v-6l12-9V60L6 71v-8l37-25V21c0-8 2-17 7-17z" fill="url(#g)"/><path d="M50 78l3 16h-6z M43 84l-12 7v4l13-4z M57 84l12 7v4l-13-4z" fill="#3d74d6"/><path d="M45 15q5-5 10 0l-1 4q-4-2-8 0z" fill="#26384f"/><rect x="24" y="47" width="6" height="12" rx="3" fill="#8f9db0"/><rect x="70" y="47" width="6" height="12" rx="3" fill="#8f9db0"/>`,
  hsr: `<path d="M38 22Q40 3 50 3t12 19v70q0 5-5 5H43q-5 0-5-5z" fill="url(#g)"/><path d="M43 20q7-6 14 0l-1 7q-6-3-12 0z" fill="#26384f"/><path d="M38 34h4v60h-2q-2-1-2-4z M62 34h-4v60h2q2-1 2-4z" fill="#f0782c"/><path d="M45 40h10v10H45z M45 57h10v10H45z M45 74h10v10H45z" fill="#c2ccd8"/>`,
  train: `<path d="M38 22Q40 3 50 3t12 19v70q0 5-5 5H43q-5 0-5-5z" fill="url(#b)"/><path d="M43 20q7-6 14 0l-1 7q-6-3-12 0z" fill="#f2b632"/><path d="M38 34h4v60h-2q-2-1-2-4z M62 34h-4v60h2q2-1 2-4z" fill="#2f6fd0"/><path d="M45 40h10v10H45z M45 57h10v10H45z M45 74h10v10H45z" fill="#c2ccd8"/>`,
  car: `<rect x="31" y="12" width="38" height="76" rx="14" fill="url(#r)"/><path d="M36 34q14-9 28 0l-3 11H39z M39 70h22l3 8q-14 6-28 0z" fill="#26384f"/><rect x="39" y="46" width="22" height="23" rx="4" fill="#ff8d80"/><path d="M34 15l8-2-6 8z M66 15l-8-2 6 8z" fill="#fff6cf"/>`,
  bus: `<rect x="33" y="6" width="34" height="88" rx="8" fill="url(#y)"/><path d="M37 11h26v9H37z" fill="#26384f"/><rect x="40" y="29" width="20" height="14" rx="3" fill="#fff" opacity=".65"/><rect x="40" y="54" width="20" height="28" rx="3" fill="#fff" opacity=".35"/>`,
  moto: `<g transform="translate(50 50) scale(1.4 1.06) translate(-50 -50)"><rect x="46" y="8" width="8" height="24" rx="4" fill="#26384f"/><rect x="45" y="70" width="10" height="24" rx="5" fill="#26384f"/><path d="M42 24q8-9 16 0l4 26-3 32H41l-3-32z" fill="url(#t)"/><path d="M26 31q24-9 48 0" fill="none" stroke="#26384f" stroke-width="5" stroke-linecap="round"/><rect x="41" y="50" width="18" height="30" rx="8" fill="#26384f"/><circle cx="50" cy="47" r="12" fill="url(#g)"/><path d="M41 43q9-9 18 0l-2 4q-7-4-14 0z" fill="#26384f"/></g>`,
  bike: `<g transform="translate(50 50) scale(1.3 1.02) translate(-50 -50)"><rect x="47" y="5" width="6" height="30" rx="3" fill="#26384f"/><rect x="47" y="65" width="6" height="30" rx="3" fill="#26384f"/><path d="M50 28v48" stroke="#ff8a3d" stroke-width="6"/><path d="M29 33q21-10 42 0" fill="none" stroke="#c3cedb" stroke-width="5" stroke-linecap="round"/><path d="M36 50q14-13 28 0l-4 21H40z" fill="#3d9be0"/><path d="M38 51l-7-16M62 51l7-16" stroke="#f0c49b" stroke-width="6" stroke-linecap="round"/><circle cx="50" cy="48" r="11" fill="#ffd24a"/><path d="M45 39v18M50 37v22M55 39v18" stroke="#c98a12" stroke-width="2"/></g>`,
  walk: `<rect x="35" y="22" width="12" height="25" rx="6" fill="#26384f"/><rect x="54" y="54" width="12" height="25" rx="6" fill="#26384f"/><path d="M25 50q25-19 50 0l-4 11q-21-8-42 0z" fill="#2fbd74"/><rect x="36" y="53" width="28" height="24" rx="8" fill="#ff8a3d"/><rect x="42" y="61" width="16" height="10" rx="3" fill="#c9601c"/><circle cx="50" cy="47" r="13" fill="#5b3a24"/>`,
  taxi: `<rect x="31" y="12" width="38" height="76" rx="14" fill="url(#y)"/><path d="M36 34q14-9 28 0l-3 11H39z M39 70h22l3 8q-14 6-28 0z" fill="#26384f"/><rect x="39" y="46" width="22" height="23" rx="4" fill="#ffe08a"/><rect x="40" y="53" width="20" height="8" rx="2" fill="#fff" stroke="#26384f" stroke-width="2"/><path d="M34 15l8-2-6 8z M66 15l-8-2 6 8z" fill="#fff6cf"/>`,
  camper: `<rect x="31" y="5" width="38" height="90" rx="8" fill="url(#g)"/><path d="M35 11q15-6 30 0v12H35z" fill="#26384f"/><path d="M31 30h5v60h-5z M69 30h-5v60h5z" fill="#35b8a4"/><rect x="41" y="33" width="18" height="14" rx="3" fill="#8fc4e8"/><rect x="40" y="54" width="20" height="26" rx="2" fill="#2c4668"/><path d="M50 54v26M40 63h20M40 72h20" stroke="#7fa3c9" stroke-width="1.5"/>`,
  truck: `<rect x="34" y="5" width="32" height="24" rx="6" fill="url(#r)"/><path d="M38 10h24v8H38z" fill="#26384f"/><rect x="45" y="28" width="10" height="6" fill="#26384f"/><rect x="30" y="33" width="40" height="62" rx="3" fill="url(#b)"/><path d="M36 38v52M43 38v52M50 38v52M57 38v52M64 38v52" stroke="#8ea1b5" stroke-width="1.5"/>`,
  cruise: `<path d="M50 2q17 17 17 42v44q0 8-7 8H40q-7 0-7-8V44Q33 19 50 2z" fill="url(#g)"/><path d="M50 12q10 12 10 32v44H40V44q0-20 10-32z" fill="#c99a68"/><rect x="42" y="30" width="16" height="50" rx="4" fill="#fff"/><rect x="45" y="36" width="10" height="13" rx="3" fill="#45b8e8"/><circle cx="50" cy="59" r="5" fill="#e2483d"/><circle cx="50" cy="71" r="5" fill="#e2483d"/><path d="M36 46v34M64 46v34" stroke="#ff8a3d" stroke-width="3" stroke-dasharray="5 3"/>`,
  boat: `<path d="M50 4q20 24 18 60l-4 30H36l-4-30Q30 28 50 4z" fill="url(#g)"/><path d="M50 18q11 16 10 42l-3 24H43l-3-24q-1-26 10-42z" fill="#b98352"/><rect x="42" y="46" width="16" height="24" rx="4" fill="#fff"/>`,
};
const grad = (id, a, b) => `<linearGradient id="${id}"><stop offset="0" stop-color="${b}"/><stop offset=".5" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
const loadImg = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
export const vehicleSvg = k => 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 100 100"><defs>${grad('g', '#fff', '#c3cedb')}${grad('b', '#eef3f8', '#9fb2c6')}${grad('r', '#ff6a5a', '#d63a30')}${grad('y', '#ffd24a', '#e39d17')}${grad('t', '#3fd0c0', '#1b8f86')}</defs>${body[k]}</svg>`);
const vehicles = {};
const flags = {};
export async function loadAssets(places, text) {
  for (const k in body) vehicles[k] ??= await loadImg(vehicleSvg(k));
  for (const { cc } of places) if (/^[a-z]{2}$/.test(cc ?? '')) flags[cc] ??= await loadImg(`vendor/flags/${cc}.svg`).catch(() => null);
  await document.fonts.load(`900 80px ${SERIF}`, text + MONTHS.join('') + '0123456789,.+公里繞地球圈個縣市國家趟旅行全年回顧');
  const small = places.map(p => p.label).join('') + '0123456789,.+km繞了地球圈趟旅行個縣市國家飛機高鐵捷運火車公車步行單車機車船汽車計程郵輪露營貨其他Sentinel';
  await Promise.all([400, 500, 600, 700].map(w => document.fonts.load(`${w} 40px ${SANS}`, small)));
}

export class Recap {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.box = Object.assign(document.createElement('div'), { ariaHidden: 'true' });
    this.box.style.cssText = 'position:fixed;left:-20000px;top:0';
    document.body.append(this.box);
    this.failed = 0;
  }

  // 只有尺寸、像素比或圖層改變時才重建地圖
  async setView({ w, h, pr = 1, style }) {
    const key = [w, h, pr, style].join();
    if (key === this.viewKey) return;
    this.viewKey = key; this.w = w; this.h = h; this.pr = pr; this.style = style;
    this.canvas.width = w * pr; this.canvas.height = h * pr;
    this.box.style.width = w + 'px'; this.box.style.height = h + 'px';
    this.map?.remove();
    const st = STYLES[style], src = (l, max) => ({ type: 'raster', tiles: [`eox://${l}/{z}/{y}/{x}`], tileSize: 1024 / Math.max(1, pr), maxzoom: max });
    const layers = [{ id: 'bg', type: 'background', paint: { 'background-color': style === 'night' ? '#02031a' : '#0b1b30' } }, { id: 'main', type: 'raster', source: 'main', paint: { 'raster-fade-duration': 0, 'raster-saturation': style === 'night' ? 0 : .12, 'raster-contrast': .08, 'raster-brightness-min': style === 'night' ? 0 : .045 } }];
    const sources = { main: src(st.layer, st.max) };
    if (style === 'satellite') { // 遠景用色彩較亮的 Blue Marble，靠近時轉成 Sentinel-2
      sources.far = src('bluemarble', 6);
      layers[1].minzoom = 4.6;
      layers.push({ id: 'far', type: 'raster', source: 'far', maxzoom: 7, paint: { 'raster-fade-duration': 0, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 4.6, 1, 6.6, 0] } });
    }
    this.map = new maplibregl.Map({
      container: this.box, interactive: false, attributionControl: false, pixelRatio: pr, fadeDuration: 0, maxTileCacheSize: matchMedia('(pointer: coarse)').matches ? 12 : 60, maxCanvasSize: [8192, 8192],
      canvasContextAttributes: { preserveDrawingBuffer: true },
      center: [121, 24], zoom: 2, maxPitch: 60,
      style: { version: 8, projection: { type: 'globe' }, sources, layers, sky: { 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, .9, 4, .7, 6.5, 0] } },
    });
    this.map.on('error', e => { this.failed++; console.warn(e.error?.message); });
    // 來源的中繼資料到齊前 areTilesLoaded() 會誤報 true，畫出黑色的地球
    const wait = new Set(Object.keys(sources));
    await new Promise(r => this.map.on('sourcedata', e => { if (e.sourceDataType === 'metadata' && wait.delete(e.sourceId) && !wait.size) r(); }));
  }

  setTrip(trip, opt) {
    Object.assign(this, { trip, opt });
    const { legs } = trip, seen = {}, shown = new Set();
    let t = opt.intro ? 3 : .3;
    this.introEnd = t;
    const snap = (x, min) => { const b = opt.beat; if (!b) return x; const n = Math.round((x - b.phase) / b.period); return b.phase + (n + (b.phase + n * b.period < min ? 1 : 0)) * b.period; }; // 對到最近的拍點
    let lastX = mx(trip.home.lng); // 跨國際換日線時讓 x 連續，不會繞地球一圈
    this.segs = [];
    for (const [i, l] of legs.entries()) {
      // 同一對地點的弧線依序向兩側展開
      const pair = [l.from.key, l.to.key].sort().join('|'), fan = seen[pair] = (seen[pair] ?? -1) + 1;
      const flip = l.from.key < l.to.key ? 1 : -1, bend = flip * (.13 + (fan % 2 ? -1 : 1) * Math.ceil(fan / 2) * .055);
      const photos = shown.has(l.stay) ? [] : (l.stay.photos ?? []).slice(0, 3);
      shown.add(l.stay);
      const far = km(l.from, l.to) > 400 ? 2 : 1, B = opt.beat, n = B?.count ? Math.max(1, Math.round(opt.legSec / B.period)) * far : 0; // 長途給鏡頭多一倍時間
      const sec = n ? n * B.period : opt.legSec * far, last = this.segs.at(-1);
      const seg = { l, color: this.tint(i), pts: this.path(l, bend, lastX), t0: t, t1: n && last ? last.t1 + (n + (last.photos.length ? Math.ceil(1.9 / B.period) : 0)) * B.period : snap(t + sec * .74, t + .15), photos }; // 抵達的瞬間踩在拍點上
      seg.t2 = seg.t1 + sec * .26 + (photos.length ? 1.9 : 0);
      t = seg.t2; lastX = seg.pts.at(-1).x;
      this.segs.push(seg);
    }
    this.outro = t;
    this.duration = t + (opt.stats ? 5.2 : 2.4);
    this.buildCamera();
  }

  tint(i) { return this.opt.paint === 'one' ? this.opt.color : COLORS[i % COLORS.length]; }

  path(l, bend, lastX) {
    const near = (lng, x) => mx(lng) + Math.round(x - mx(lng)), a = { x: near(l.from.lng, lastX), y: my(l.from.lat) }, b = { x: near(l.to.lng, a.x), y: my(l.to.lat) };
    const line = km(l.from, l.to);
    if (this.opt.route === 'track' && l.vehicle !== 'plane') {
      // 去掉離譜的定位點：繞路超過直線距離 1.8 倍就不採用
      const tr = l.track.filter(p => km(p, l.from) + km(p, l.to) < Math.max(line * 1.8, line + 40));
      if (tr.length > 4) return dense([a, ...tr.map(p => ({ x: near(p.lng, a.x), y: my(p.lat) })), b]);
    }
    const dx = b.x - a.x, dy = b.y - a.y, c = { x: (a.x + b.x) / 2 + dy * bend * 2, y: (a.y + b.y) / 2 - dx * bend * 2 };
    return Array.from({ length: 65 }, (_, i) => { const k = i / 64, u = 1 - k; return { x: u * u * a.x + 2 * u * k * c.x + k * k * b.x, y: u * u * a.y + 2 * u * k * c.y + k * k * b.y }; });
  }

  fit(pts) {
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const z = Math.max(Math.min(Math.log2(this.w * .6 / (512 * Math.max(x1 - x0, 1e-6))), Math.log2(this.h * .36 / (512 * Math.max(y1 - y0, 1e-6))), 9.3), Math.log2(this.w * .9 * Math.PI / 512)); // 最遠就是整顆地球剛好放滿
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 - .03 * this.h / (512 * 2 ** z), z }; // 往下移一點，避開標題
  }

  // 每段行程一個目標鏡位，再用高斯平滑成連續運鏡
  buildCamera() {
    const F = 30, n = Math.ceil((this.duration - this.introEnd) * F) + 1, h = this.trip.home;
    const goals = this.segs.map(s => this.fit(s.pts));
    this.overview = this.fit(this.segs.length ? this.segs.flatMap(s => s.pts) : [{ x: mx(h.lng), y: my(h.lat) }]);
    let j = 0;
    const raw = Array.from({ length: n }, (_, i) => {
      const t = this.introEnd + i / F;
      while (j < this.segs.length && t >= this.segs[j].t2) j++;
      return goals[j] ?? this.overview;
    });
    const sig = clamp(this.opt.legSec * .55, .3, .9) * F, R = Math.ceil(sig * 2.6), ker = Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp(-(((i - R) / sig) ** 2) / 2));
    const S = ker.reduce((a, b) => a + b);
    this.cams = raw.map((_, i) => {
      const o = { x: 0, y: 0, z: 0 };
      for (let k = -R; k <= R; k++) { const g = raw[clamp(i + k, 0, n - 1)], w = ker[k + R] / S; o.x += g.x * w; o.y += g.y * w; o.z += 2 ** -g.z * w; }
      o.z = -Math.log2(o.z); // 平均的是視野寬度而不是縮放級數：先拉遠再平移，主角不會跑出畫面
      return o;
    });
  }

  camera(t) {
    if (t < this.introEnd && this.opt.intro) {
      const k = inOut(clamp((t - .35) / (this.introEnd - .35))), h = this.trip.home, c = this.cams[0];
      const globe = Math.log2(Math.min(this.w, this.h) * .94 * Math.PI / 512);
      const m = clamp(k * 1.6 - .6);
      return { x: lerp(mx(h.lng), c.x, m) - .11 * (1 - out(clamp(t / this.introEnd * 1.4))), y: lerp(my(h.lat), c.y, m), z: lerp(globe, c.z, k), pitch: 34 * inOut(clamp(k * 2 - 1)) };
    }
    const f = clamp((t - this.introEnd) * 30, 0, this.cams.length - 1), i = Math.floor(f), a = this.cams[i], b = this.cams[Math.min(i + 1, this.cams.length - 1)], k = f - i;
    return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), z: lerp(a.z, b.z, k), pitch: 34 * (1 - inOut(clamp((t - this.outro) / 1.6))) };
  }

  aim(t) {
    const c = this.camera(t);
    this.map.jumpTo({ center: unproj(c.x, c.y), zoom: c.z, pitch: c.pitch });
    this.map.redraw();
  }
  // 圖磚沒到齊就不畫，畫面保持上一格，避免出現缺塊
  draw(t) {
    this.aim(t);
    const ok = this.map.areTilesLoaded();
    if (ok) this.compose(t);
    return ok;
  }

  // 先把整段運鏡會用到的圖磚抓進本機快取；progress 回傳 false 代表中止
  async prefetch(progress) {
    const urls = new Set(), { w, h, pr, style } = this, layers = [[STYLES[style].layer, STYLES[style].max, style === 'satellite' ? 4.6 : 0, 99]];
    if (style === 'satellite') layers.push(['bluemarble', 6, 0, 7]);
    for (let t = 0; t < this.duration; t += .12) {
      const c = this.camera(t), s = 512 * 2 ** c.z, X = w / s * .62, Y = h / s;
      for (const [l, max, from, below] of layers) {
        if (c.z < from || c.z >= below) continue;
        const f = c.z - 1 + Math.log2(Math.max(1, pr));
        for (const v of [Math.floor(f), Math.ceil(f)]) { // MapLibre 會依俯角混用上下兩個層級
          const z = clamp(v, 0, max), n = 2 ** z, all = z < 3 ? 9 : z < 4 ? 1.6 : 1;
          for (let y = Math.max(0, Math.floor((c.y - Y * .7 * all) * n)); y <= Math.min(n - 1, Math.floor((c.y + Y * .52 * all) * n)); y++)
            for (let x = Math.floor((c.x - X * all) * n), i = 0; x <= Math.floor((c.x + X * all) * n) && i < n; x++, i++) urls.add([l, z, y, (x % n + n) % n].join());
        }
      }
    }
    const list = [...urls]; let done = 0, i = 0, go = true;
    await Promise.all(Array.from({ length: 6 }, async () => { // EOX 會擋掉瞬間大量的請求
      while (go && i < list.length) {
        const [l, z, y, x] = list[i++].split(',');
        await tile(l, +z, +y, +x).catch(() => null);
        if (progress(++done / list.length) === false) go = false;
      }
    }));
  }

  // 匯出用：等這一格需要的圖磚都到齊才合成
  async drawExact(t) {
    this.aim(t);
    const limit = performance.now() + 60000;
    while (!this.map.areTilesLoaded() && performance.now() < limit) { await new Promise(r => setTimeout(r, 8)); this.map.redraw(); }
    if (!this.map.areTilesLoaded()) this.failed++;
    this.compose(t);
  }

  // 開場畫面緩慢自轉的地球，偏右擺放以留出文字空間
  globe(sec) {
    const { ctx: g, w, h } = this;
    this.u = 1; this.introEnd = 99;
    this.map.jumpTo({ center: [121 + sec * 1.6, 20], zoom: 3, pitch: 0 }); this.map.redraw();
    if (!this.map.areTilesLoaded()) return false;
    g.fillStyle = '#04101a'; g.fillRect(0, 0, w, h); this.stars(0);
    g.drawImage(this.map.getCanvas(), w * .2, 0);
    return true;
  }

  // 點是否在地球看得見的那一面
  front(p) {
    const c = this.map.getCenter(), z = this.map.getZoom(), rad = Math.PI / 180;
    if (z > 5.5) return true;
    const [lng, lat] = unproj(p.x, p.y), a = lat * rad, b = c.lat * rad, d = (lng - c.lng) * rad, tilt = this.map.getPitch() * rad;
    const R = 512 * 2 ** z / (2 * Math.PI * Math.cos(b)), D = 1.5 * this.h; // D：MapLibre 預設視角下相機到中心的距離
    const up = Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos(d), north = Math.sin(a) * Math.cos(b) - Math.cos(a) * Math.sin(b) * Math.cos(d);
    return up * (R + D * Math.cos(tilt)) - north * D * Math.sin(tilt) > R;
  }
  px(p) { const q = this.map.project(unproj(p.x, p.y)); return [q.x, q.y]; }

  compose(t) {
    const { ctx: g, w, h, pr, opt } = this, u = Math.min(w, h) / 1080; // u：以 1080 為基準的縮放
    this.u = u;
    g.setTransform(pr, 0, 0, pr, 0, 0);
    g.globalAlpha = 1;
    g.fillStyle = '#070d18'; g.fillRect(0, 0, w, h);
    if (t < this.introEnd) this.stars(t);
    g.drawImage(this.map.getCanvas(), 0, 0, w, h);
    const v = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * .45, w / 2, h / 2, Math.hypot(w, h) * .56);
    v.addColorStop(0, 'rgba(3,10,20,0)'); v.addColorStop(1, 'rgba(3,10,20,.62)');
    g.fillStyle = v; g.fillRect(0, 0, w, h);

    const cur = this.segs.findIndex(s => t < s.t2), i = cur < 0 ? this.segs.length : cur, now = t >= this.introEnd ? this.segs[i] : null;
    const p = now ? inOut(clamp((t - now.t0) / (now.t1 - now.t0))) : 0;
    const statK = opt.stats ? inOut(clamp((t - this.outro - 1.5) / .7)) : 0;
    for (let k = 0; k < i; k++) this.arc(this.segs[k], 1, cur < 0 ? .95 : .72);
    if (now) this.arc(now, p, 1);

    if (cur < 0) this.allLabels(1 - statK);
    else {
      const a = now?.l.from ?? this.trip.home;
      const introA = clamp((t - this.introEnd + 1.4) / .4);
      if (t < this.introEnd) this.label(a, this.tint(4), introA, 0);
      else {
        const prev = this.segs[i - 1];
        this.label(a, prev?.color ?? this.tint(4), 1, prev ? t - prev.t1 : 9);
        if (p > .55) this.label(now.l.to, now.color, clamp((p - .55) / .2), t - now.t1);
        this.vehicle(now, p);
      }
      if (now) for (const [n, img] of now.photos.entries()) this.photo(img, n, now.photos.length, t - now.t1, now.t2 - t);
    }
    if (now) this.caption(now, i, t, p);
    if (statK) this.statsCard(statK, t - this.outro - 1.5);
    this.title(t);
    g.globalAlpha = .6; g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.font = `400 ${15 * u}px ${SANS}`; g.fillText(STYLES[this.style].credit, w / 2, h - 22 * u);
    g.globalAlpha = 1;
  }

  stars(t) {
    const { ctx: g, w, h, u } = this;
    let s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
    g.fillStyle = '#dfe9ff';
    for (let i = 0; i < 170; i++) { const x = rnd() * w, y = rnd() * h, r = rnd(); g.globalAlpha = (.15 + r * .6) * clamp((this.introEnd - t) / 1.2); g.beginPath(); g.arc(x, y, (.5 + r * 1.3) * u, 0, 7); g.fill(); }
    g.globalAlpha = 1;
  }

  arc(s, p, alpha) {
    const { ctx: g, u, opt } = this, n = (s.pts.length - 1) * p, m = Math.floor(n);
    if (n <= 0) return;
    const pts = s.pts.slice(0, m + 1), line = 6.5 * u * (opt.line ?? 1);
    if (n > m) { const a = s.pts[m], b = s.pts[m + 1]; pts.push({ x: lerp(a.x, b.x, n - m), y: lerp(a.y, b.y, n - m) }); }
    g.lineJoin = g.lineCap = 'round';
    g.beginPath();
    let pen = false; for (const q of pts) { const on = this.front(q); if (on) g[pen ? 'lineTo' : 'moveTo'](...this.px(q)); pen = on; }
    g.globalAlpha = alpha * .38; g.strokeStyle = '#02101c'; g.lineWidth = line + 5.5 * u; g.stroke();
    g.globalAlpha = alpha; g.strokeStyle = s.color; g.lineWidth = line; g.stroke();
  }

  vehicle(s, p) {
    if (p >= 1) return;
    const { ctx: g, u } = this, at = k => { const n = clamp(k) * (s.pts.length - 1), m = Math.min(Math.floor(n), s.pts.length - 2), a = s.pts[m], b = s.pts[m + 1]; return this.px({ x: lerp(a.x, b.x, n - m), y: lerp(a.y, b.y, n - m) }); };
    const [x, y] = at(p), a = at(p - .03), b = at(p + .03), rot = Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2;
    const kind = this.opt.icon === 'plane' ? 'plane' : s.l.vehicle, lift = Math.sin(Math.PI * p) ** .5;
    const size = (kind === 'plane' ? 168 : 134) * u * (.3 + .7 * lift), sh = (kind === 'plane' ? 20 : 7) * u * lift;
    g.save(); g.translate(x, y); g.globalAlpha = clamp(lift * 2);
    g.shadowColor = 'rgba(0,8,18,.6)'; g.shadowBlur = 14 * u * this.pr; g.shadowOffsetX = sh * this.pr; g.shadowOffsetY = sh * this.pr;
    g.rotate(rot); g.drawImage(vehicles[kind], -size / 2, -size / 2, size, size); g.restore();
  }

  // since：抵達後經過的秒數，決定標記的漣漪
  label(pl, color, alpha, since) {
    if (pl.hidden || alpha <= 0 || !this.front({ x: mx(pl.lng), y: my(pl.lat) })) return;
    const { ctx: g, u } = this, [x, y] = this.px({ x: mx(pl.lng), y: my(pl.lat) }), pop = .85 + .15 * out(alpha);
    g.save(); g.globalAlpha = alpha;
    if (since >= 0 && since < .7) { const k = since / .7; g.globalAlpha = alpha * (1 - k); g.strokeStyle = '#fff'; g.lineWidth = 7 * u * (1 - k * .5); g.beginPath(); g.ellipse(x, y, (14 + 62 * out(k)) * u, (11 + 48 * out(k)) * u, 0, 0, 7); g.stroke(); g.globalAlpha = alpha; }
    g.fillStyle = '#fff'; g.shadowColor = color; g.shadowBlur = 18 * u * this.pr; g.beginPath(); g.arc(x, y, 8 * u, 0, 7); g.fill(); g.shadowBlur = 0;
    const b = this.pill(pl, x, y); g.translate(b.cx, b.cy); g.scale(pop, pop); g.translate(-b.cx, -b.cy);
    g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 16 * u);
    g.fillStyle = 'rgba(6,20,34,.5)'; g.fill(); g.globalAlpha = alpha * .42; g.fillStyle = color; g.fill(); g.globalAlpha = alpha;
    if (b.flag) { g.save(); g.beginPath(); g.roundRect(b.x + 18 * u, b.cy - 18 * u, 48 * u, 36 * u, 5 * u); g.clip(); g.drawImage(b.flag, b.x + 18 * u, b.cy - 18 * u, 48 * u, 36 * u); g.restore(); }
    g.fillStyle = '#fff'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(pl.label, b.x + b.tx, b.cy + 2 * u);
    g.restore();
  }
  pill(pl, x, y) {
    const { ctx: g, u } = this, flag = flags[pl.cc];
    g.font = `700 ${40 * u}px ${SANS}`;
    const tx = (flag ? 80 : 24) * u, w = tx + g.measureText(pl.label).width + 24 * u, h = 72 * u;
    const bx = clamp(x - w / 2, 16 * u, this.w - w - 16 * u), by = y - h - 24 * u;
    return { x: bx, y: by, w, h, cx: bx + w / 2, cy: by + h / 2, tx, flag };
  }
  allLabels(alpha) {
    const put = [];
    for (const pl of [...this.trip.places].sort((a, b) => (b.home ? 1 : 0) - (a.home ? 1 : 0) || b.days - a.days)) {
      if (pl.hidden || !this.front({ x: mx(pl.lng), y: my(pl.lat) })) continue;
      const [x, y] = this.px({ x: mx(pl.lng), y: my(pl.lat) }), b = this.pill(pl, x, y);
      if (put.some(q => b.x < q.x + q.w && q.x < b.x + b.w && b.y < q.y + q.h && q.y < b.y + b.h)) continue;
      put.push(b); this.label(pl, this.tint(put.length), alpha, -1);
    }
  }

  outlined(text, x, y, size, color = '#fff') {
    const { ctx: g } = this;
    g.font = `900 ${size}px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.strokeStyle = '#050a12'; g.lineWidth = size * .16; g.strokeText(text, x, y); g.fillStyle = color; g.fillText(text, x, y);
  }
  title(t) {
    if (!this.opt.title) return;
    const { ctx: g, w, h, u } = this;
    g.globalAlpha = clamp(t / .4 + .001);
    let size = 112 * u; g.font = `900 ${size}px ${SERIF}`;
    size *= Math.min(1, w * .84 / g.measureText(this.opt.title).width);
    this.outlined(this.opt.title, w / 2, h * (h > w * 1.5 ? .215 : .125), size); g.globalAlpha = 1;
  }
  caption(s, i, t, p) {
    const { ctx: g, w, h, u } = this, y = h * (h > w ? .795 : .9), date = s.l.day;
    const multi = this.trip.legs[0].day.slice(0, 4) !== this.trip.legs.at(-1).day.slice(0, 4);
    const kmA = clamp((p - .5) / .3);
    if (kmA) {
      const n = '+' + Math.round(s.l.km * kmA).toLocaleString('en'), yy = y - 98 * u;
      g.globalAlpha = kmA; g.textBaseline = 'alphabetic'; g.shadowColor = 'rgba(0,0,0,.7)'; g.shadowBlur = 12 * u * this.pr;
      g.font = `600 ${27 * u}px ${SANS}`; const kw = g.measureText('km').width; g.font = `700 ${56 * u}px ${SANS}`; const nw = g.measureText(n).width, x = w / 2 - (nw + kw + 8 * u) / 2;
      g.textAlign = 'left'; g.fillStyle = '#fff'; g.fillText(n, x, yy + 20 * u); g.font = `600 ${27 * u}px ${SANS}`; g.fillText('km', x + nw + 8 * u, yy + 20 * u);
      g.shadowBlur = 0; g.globalAlpha = 1;
    }
    this.outlined((multi ? date.slice(0, 4) + ' ' : '') + MONTHS[+date.slice(5, 7) - 1], w / 2, y, 104 * u);
  }

  photo(img, n, total, since, left) {
    if (since < 0) return;
    const { ctx: g, w, h, u } = this, k = out(clamp((since - n * .16) / .4)) * inOut(clamp(left / .25));
    if (k <= 0) return;
    const r = img.width / img.height, max = Math.min(620 * u, h * .4), iw = r > 1 ? max : max * r, ih = r > 1 ? max / r : max, m = 20 * u;
    g.save(); g.globalAlpha = clamp(k * 1.5);
    g.translate(w / 2 + (n - (total - 1) / 2) * 130 * u, h * .5 + (1 - k) * 160 * u); g.rotate((n - (total - 1) / 2) * .1 - (total === 1 ? .035 : 0)); g.scale(.8 + .2 * k, .8 + .2 * k);
    g.shadowColor = 'rgba(0,6,14,.6)'; g.shadowBlur = 44 * u * this.pr; g.shadowOffsetY = 16 * u * this.pr;
    g.fillStyle = '#fdfcf8'; g.fillRect(-iw / 2 - m, -ih / 2 - m, iw + 2 * m, ih + 2 * m); g.shadowColor = 'transparent';
    g.drawImage(img, -iw / 2, -ih / 2, iw, ih); g.restore();
  }

  statsCard(a, t) {
    const { ctx: g, w, h, u, trip: { stats: s, legs } } = this, tall = h > w * 1.2, k = out(clamp(t / 1.3));
    g.globalAlpha = a * .74; g.fillStyle = '#04111f'; g.fillRect(0, 0, w, h); g.globalAlpha = a;
    const L = tall ? 110 * u : w * .1, W = tall ? w - 2 * L : w * .8, col = tall ? W : W * .44, R = tall ? L : L + W - col;
    const f = tall ? 1 : Math.min(1, w / h / 1.6); // 方形畫面左欄較窄，字要縮小
    let y = tall ? h * .372 : h * .4;
    g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillStyle = '#fff';
    const num = Math.round(s.km * k).toLocaleString('en');
    g.font = `900 ${168 * u * f}px ${SERIF}`; const nw = g.measureText(num).width; g.fillText(num, L - 6 * u, y);
    g.font = `900 ${52 * u * f}px ${SERIF}`; g.fillText('公里', L + nw + 14 * u, y);
    y += 78 * u; g.font = `500 ${38 * u * f}px ${SANS}`; g.fillStyle = '#cfe0ee';
    g.fillText(`繞了地球 ${(s.km / 40075).toFixed(2)} 圈`, L, y);
    y += 58 * u; g.fillText([`${legs.filter(l => !l.to.home && l.from.home).length} 趟旅行`, `${s.areas} 個縣市`, s.countries > 1 && `${s.countries} 個國家`].filter(Boolean).join('　'), L, y);
    // 各交通方式的里程
    y = tall ? y + 120 * u : h * .33;
    const rows = s.modes.filter(m => m[1] >= 1).slice(0, 7), max = rows[0]?.[1] ?? 1, gap = Math.min((tall ? 96 : 86) * u, (h * .93 - y) / rows.length);
    rows.forEach(([name, d], i) => {
      const r = out(clamp((t - .25 - i * .09) / .8)), yy = y + i * gap;
      g.globalAlpha = a * r; g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = `600 ${36 * u}px ${SANS}`; g.fillText(name, R, yy);
      g.textAlign = 'right'; g.fillText(Math.round(d).toLocaleString('en') + ' km', R + col, yy);
      g.fillStyle = this.tint(i); g.beginPath(); g.roundRect(R, yy + 16 * u, Math.max(8 * u, col * d / max * r), 8 * u, 4 * u); g.fill();
    });
    g.globalAlpha = 1;
  }
}

// 把軌跡重新取樣成等距點，車輛才會等速前進
function dense(p, n = 160) {
  const d = [0];
  for (let i = 1; i < p.length; i++) d.push(d[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y));
  let j = 0;
  return Array.from({ length: n + 1 }, (_, i) => {
    const s = d.at(-1) * i / n;
    while (j < p.length - 2 && d[j + 1] < s) j++;
    const k = clamp((s - d[j]) / (d[j + 1] - d[j] || 1));
    return { x: lerp(p[j].x, p[j + 1].x, k), y: lerp(p[j].y, p[j + 1].y, k) };
  });
}
