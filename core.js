// 時間軸解析與行程整理（純函式，不碰 DOM）
export const km = (a, b) => {
  const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
};

const geo = v => {
  const m = String(v?.latLng ?? v ?? '').match(/(-?\d+\.?\d*)°?\s*,\s*(-?\d+\.?\d*)/);
  return m && { lat: +m[1], lng: +m[2] };
};
// 帶時區的字串直接取當地日期；結尾是 Z 的就用這台電腦的時區換算
const localDate = s => {
  if (!s.endsWith('Z')) return s.slice(0, 10);
  const d = new Date(s);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// iPhone 匯出的是陣列，Android 是 { semanticSegments }，舊版 Takeout 每月一檔 { timelineObjects }
export function segments(json) {
  const segs = Array.isArray(json) ? json : json?.semanticSegments ?? json?.timelineObjects?.flatMap(takeout);
  if (Array.isArray(segs)) return segs;
  throw new Error(json?.locations ? 'Records.json 只有原始定位點。請改選同一包裡「Semantic Location History」資料夾的檔案，或直接選整個 zip。' : '這不是 Google 地圖匯出的時間軸檔案。請選擇 Timeline.json。');
}
const e7 = p => { const a = p?.latitudeE7 ?? p?.latE7, b = p?.longitudeE7 ?? p?.lngE7; return a != null && b != null ? `${(a / 1e7).toFixed(7)},${(b / 1e7).toFixed(7)}` : undefined; };
function takeout({ placeVisit: v, activitySegment: a }) {
  const d = (v ?? a)?.duration; if (!d) return [];
  const at = k => d[k] ?? new Date(+d[k + 'Ms'] || 0).toISOString(), time = { startTime: at('startTimestamp'), endTime: at('endTimestamp') };
  if (v) return [{ ...time, old: 1, visit: { hierarchyLevel: 0, topCandidate: { semanticType: v.location?.semanticType, placeID: v.location?.placeId, placeLocation: e7(v.location) } } }];
  const pts = (a.simplifiedRawPath?.points ?? []).map(p => ({ point: e7(p), time: p.timestamp ?? new Date(+p.timestampMs || 0).toISOString() }));
  return [{ ...time, old: 1, activity: { start: e7(a.startLocation), end: e7(a.endLocation), distanceMeters: a.distance, topCandidate: { type: a.activityType } } }, ...(pts.length ? [{ ...time, old: 1, timelinePath: pts }] : [])];
}
// 合併多個檔案：重複的只留一份；新舊格式重疊的期間以新格式為準
export function merge(lists) {
  const all = lists.flat(), first = all.reduce((m, x) => x.old ? m : Math.min(m, Date.parse(x.startTime) || Infinity), Infinity), seen = new Set();
  return all.filter(x => {
    const k = `${x.startTime}|${x.endTime}|${x.visit ? 'v' + x.visit.hierarchyLevel : x.activity ? 'a' : 'p'}`;
    return !(x.old && Date.parse(x.endTime) > first) && !seen.has(k) && seen.add(k);
  });
}
export function parseTimeline(json) {
  const segs = segments(json);
  const visits = [], acts = [], path = [];
  for (const x of segs) {
    const s = Date.parse(x.startTime), e = Date.parse(x.endTime);
    if (!(e >= s)) continue;
    const base = { s, e, day: localDate(x.startTime), endDay: localDate(x.endTime) };
    if (x.visit) {
      const c = x.visit.topCandidate ?? {}, p = geo(c.placeLocation);
      if (p && !+x.visit.hierarchyLevel) visits.push({ ...base, ...p, sem: String(c.semanticType ?? '').toLowerCase(), id: c.placeID ?? c.placeId });
    } else if (x.activity) {
      const a = x.activity, dist = +a.distanceMeters / 1000;
      acts.push({ ...base, mode: String(a.topCandidate?.type ?? '').toLowerCase().replaceAll('_', ' '), km: dist > 0 ? dist : 0, a: geo(a.start), b: geo(a.end) });
    } else for (const p of x.timelinePath ?? []) {
      const g = geo(p.point);
      if (g) path.push({ ...g, t: p.time ? Date.parse(p.time) : s + p.durationMinutesOffsetFromStartTime * 6e4 });
    }
  }
  if (!visits.length) throw new Error('檔案裡沒有任何停留紀錄，無法製作影片。');
  for (const l of [visits, acts]) l.sort((a, b) => a.s - b.s);
  path.sort((a, b) => a.t - b.t);
  return { visits, acts, path };
}

// 台灣高鐵車站：高鐵上常斷訊，Google 會標成開車或整段空白
const HSR = [[25.0522, 121.6063], [25.0478, 121.517], [25.0139, 121.4637], [25.013, 121.2149], [24.8084, 121.0404], [24.6055, 120.8253],
  [24.112, 120.6157], [23.8744, 120.5746], [23.7364, 120.4165], [23.4595, 120.3233], [22.925, 120.2857], [22.6873, 120.3075]].map(([lat, lng]) => ({ lat, lng }));
// 這些車站之間即使斷訊、均速偏低（含候車），也能確定是搭火車：台北、花蓮、台東、昆明、大理、麗江
const RAIL = [[25.0478, 121.517], [23.993, 121.601], [22.793, 121.123], [25.017, 102.721], [25.591, 100.25], [26.81, 100.25]].map(([lat, lng]) => ({ lat, lng }));
const rail = p => RAIL.findIndex(q => km(p, q) < 1.2);
const station = p => HSR.findIndex(q => km(p, q) < 2.5);
const MODE = { 'in passenger vehicle': '開車', 'in bus': '公車', 'in train': '火車', 'in subway': '捷運', 'high speed rail': '高鐵', flying: '飛機', walking: '步行', cycling: '單車', motorcycling: '機車', gap: '沒有紀錄' };
const JUMP = 3, SOON = 5 * 6e4; // 公里、毫秒

// 修正 Google 的定位跳動、漏記里程與誤判的交通工具；回傳新資料與修正清單
export function repair(data) {
  const fixes = [], note = (x, text) => fixes.push({ day: x.day, s: x.s, text });
  // 一來一回的瞬移：前後兩點很近，只有中間這點飛走
  const spikes = (l, far, max, tIn, tOut) => l.filter((b, i) => {
    const a = l[i - 1], c = l[i + 1];
    if (!a || !c) return true;
    const ab = km(a, b), bc = km(b, c);
    const bad = ab > far && bc > far && km(a, c) < Math.min(ab, bc) * .3 && ab / (tIn(a, b) / 36e5 + .001) > max && bc / (tOut(b, c) / 36e5 + .001) > max;
    if (bad) note({ day: b.day ?? localDate(new Date(b.t).toISOString()), s: b.s ?? b.t }, `刪除瞬移 ${Math.round(ab).toLocaleString('en')} 公里的定位點`);
    return !bad;
  });
  // 停留點放寬到比客機還快才算瞬移，免得刪掉當天來回的飛行
  const visits = spikes(data.visits, 15, 1000, (a, b) => b.s - a.e, (b, c) => c.s - b.e);
  const path = spikes(data.path, 5, 400, (a, b) => b.t - a.t, (b, c) => c.t - b.t);

  const acts = [];
  let r = null; // 上一筆紀錄 { pos, e, act }
  for (const o of [...visits.map(v => ({ v })), ...data.acts.map(a => ({ x: { ...a } }))].sort((p, q) => (p.v ?? p.x).s - (q.v ?? q.x).s)) {
    const rec = o.v ?? o.x, x = o.x, start = o.v ?? x.a;
    if (x && x.a && x.b) {
      const line = km(x.a, x.b);
      if (x.km < line * .95 && line > 2) { if (line - x.km > JUMP) note(x, `${MODE[x.mode] ?? x.mode}里程 ${Math.round(x.km)} 改為 ${Math.round(line)} 公里（原本比直線距離還短）`); x.km = line; }
    }
    if (r && start) {
      const jump = km(r.pos, start), wait = rec.s - r.e;
      if (jump > JUMP) {
        if (x && wait <= SOON && !/flying|walking|running|cycling$/.test(x.mode)) {
          x.a = r.pos; x.km += jump;
          if (jump > 10) note(x, `斷訊跳動：${MODE[x.mode] ?? x.mode}補回 ${Math.round(jump)} 公里`);
        } else {
          acts.push({ s: r.e, e: Math.max(rec.s, r.e), day: r.day, endDay: rec.day, mode: 'gap', km: jump, a: r.pos, b: { lat: start.lat, lng: start.lng } });
        }
      }
    }
    if (x) acts.push(x);
    const pos = o.v ?? x.b;
    if (pos && (!r || rec.e >= r.e)) r = { pos: { lat: pos.lat, lng: pos.lng }, e: rec.e, day: rec.endDay };
  }
  const near = (x, t, test) => acts.some(y => y !== x && test(y) && y.s < x.e + t && y.e > x.s - t);
  for (const x of acts) {
    const h = (x.e - x.s) / 36e5, gap = x.mode === 'gap', line = x.a && x.b ? km(x.a, x.b) : 0;
    if (x.mode === 'flying' || !line) continue;
    const i = station(x.a), j = station(x.b);
    if (line > 25 && i >= 0 && j >= 0 && i !== j && h > 0 && line / h >= 90) {
      note(x, gap ? `空白的 ${Math.round(line)} 公里判定為高鐵（均速 ${Math.round(line / h)} km/h）` : `${MODE[x.mode] ?? x.mode}改判為高鐵（${Math.round(line)} 公里，均速 ${Math.round(line / h)} km/h）`);
      x.mode = 'high speed rail';
    } else if (line > 300 && h > 0 && line / h > 330) {
      note(x, `${MODE[x.mode] ?? x.mode}改判為飛機（${Math.round(line)} 公里，均速 ${Math.round(line / h)} km/h）`);
      x.mode = 'flying';
    } else if (x.mode !== 'in train' && line > 50 && rail(x.a) >= 0 && rail(x.b) >= 0 && rail(x.a) !== rail(x.b) && h > 0 && line / h >= 40) {
      note(x, `${MODE[x.mode] ?? x.mode}改判為火車（${Math.round(line)} 公里，起訖都是火車站）`);
      x.mode = 'in train';
    } else if (/vehicle|bus/.test(x.mode) && line > 20 && near(x, 2 * 6e4, y => y.mode === 'in train' && y.km > 20)) {
      note(x, `${MODE[x.mode]}改判為火車（${Math.round(x.km)} 公里，中途沒有停留就接上火車）`); // 例：台鐵前半段被標成開車
      x.mode = 'in train';
    }
  }
  for (const x of acts) if (x.mode === 'gap') {
    const line = x.km, h = (x.e - x.s) / 36e5;
    if (line > 25 && station(x.a) >= 0 && station(x.b) >= 0 && near(x, 36e5, y => y.mode === 'high speed rail')) {
      x.mode = 'high speed rail'; note(x, `空白的 ${Math.round(line)} 公里補為高鐵（前後都在搭高鐵）`);
    } else if (line > 10) {
      x.mode = line > 400 && line / Math.max(h, .1) > 250 ? 'flying' : 'in passenger vehicle';
      note(x, `空白的 ${Math.round(line)} 公里補為${MODE[x.mode]}（推定）`);
    }
  }
  fixes.sort((a, b) => a.s - b.s);
  return { visits, acts: acts.sort((a, b) => a.s - b.s), path, fixes };
}

const inRing = (p, ring) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > p.lat) !== (yj > p.lat) && p.lng < (xj - xi) * (p.lat - yi) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
const shape = f => { // 多邊形與外框，外框只算一次
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  if (!f.box) { const pts = polys.flatMap(q => q[0]); f.box = [0, 1].flatMap(k => [pts.reduce((m, q) => Math.min(m, q[k]), 999), pts.reduce((m, q) => Math.max(m, q[k]), -999)]); }
  return polys;
};
export const onLand = (p, admin) => admin.features.some(f => {
  if (!f.geometry) return false;
  const polys = shape(f), [x0, x1, y0, y1] = f.box;
  return p.lng >= x0 && p.lng <= x1 && p.lat >= y0 && p.lat <= y1 && polys.some(q => inRing(p, q[0]));
});
// 離線反查縣市；落在海上或邊界簡化誤差時，取最近的邊界點
export function adminOf(p, admin) {
  let best = null, bd = 0.5;
  for (const f of admin.features) {
    if (!f.geometry) continue;
    const polys = shape(f), [x0, x1, y0, y1] = f.box;
    if (p.lng < x0 - .5 || p.lng > x1 + .5 || p.lat < y0 - .5 || p.lat > y1 + .5) continue;
    for (const q of polys) {
      if (inRing(p, q[0]) && !q.slice(1).some(h => inRing(p, h))) return f.properties;
      for (const [x, y] of q[0]) { const d = Math.hypot(x - p.lng, y - p.lat); if (d < bd) { bd = d; best = f.properties; } }
    }
  }
  return best;
}

const short = a => {
  if (!a) return '未知地點';
  const n = a.n.replaceAll('臺', '台');
  return /^(TW|JP)$/.test(a.c) && n.length > 2 && n !== '北海道' ? n.replace(/[市縣府都]$/, '') : n;
};

// 國外用附近的主要城市當地名（人口越多、距離越近越優先），台灣與沖繩維持縣市名
function placeName(p, a, cities) {
  if (!a || a.c === 'TW' || a.n === '沖繩縣') return short(a);
  let best = null, top = 0;
  for (const [lat, lng, n, pop] of cities ?? []) {
    if (Math.abs(lat - p.lat) > .5 || Math.abs(lng - p.lng) > 1) continue;
    const d = km(p, { lat, lng }), s = pop / (d + 5) ** 2;
    if (d < 50 && s > top) { top = s; best = n; }
  }
  return best ? (best.length > 2 ? best.replace(/市$/, '') : best) : short(a).replace(/(?<=..)[省府]$/, '');
}

export const nameAt = (p, admin) => placeName(p, adminOf(p, admin), admin.cities);

const VEHICLE = { flying: 'plane', 'high speed rail': 'hsr', 'in train': 'train', 'in subway': 'train', 'in tram': 'train', 'in bus': 'bus', 'in ferry': 'boat', boating: 'boat', motorcycling: 'moto', cycling: 'bike', 'in taxi': 'taxi' };
const sum = l => l.reduce((a, b) => a + b, 0);

export function buildTrips(data, admin, { from, to, awayKm, mergeKm, minStay, only }) {
  const inR = x => x.day >= from && x.day <= to;
  const visits = data.visits.filter(inR), acts = data.acts.filter(inR);
  if (!visits.length) throw new Error('這段日期沒有停留紀錄，請換一個範圍。');

  // 住家：Google 標記的 Home 優先，否則取停留最久的地點
  const tally = new Map(), marked = visits.some(v => /home/.test(v.sem));
  for (const v of visits) if (!marked || /home/.test(v.sem)) {
    const k = `${v.lat.toFixed(3)},${v.lng.toFixed(3)}`, o = tally.get(k) ?? { v, d: 0 };
    o.d += v.e - v.s; tally.set(k, o);
  }
  const h = [...tally.values()].sort((a, b) => b.d - a.d)[0].v;
  const home = { lat: h.lat, lng: h.lng, w: 0, home: true };

  const cache = new Map(), area = v => {
    const k = `${v.lat.toFixed(3)},${v.lng.toFixed(3)}`;
    if (!cache.has(k)) cache.set(k, adminOf(v, admin));
    return cache.get(k);
  };
  const names = new Map(), nameOf = v => {
    const k = `${v.lat.toFixed(3)},${v.lng.toFixed(3)}`;
    if (!names.has(k)) names.set(k, placeName(v, area(v), admin.cities));
    return names.get(k);
  };
  home.area = area(h); home.name = nameOf(h);
  const places = [home]; // 同地名且相距 mergeKm 以內算同一個地點
  let stays = [];
  const push = (list, st) => {
    const l = list.at(-1);
    if (l?.place === st.place) { l.e = st.e; l.endDay = st.endDay; } else list.push({ ...st });
  };
  for (const v of visits) {
    let p = home;
    const far = km(home, v), prev = stays.at(-1)?.place;
    if (far > awayKm / 2 && prev && !prev.home && km(prev, v) <= mergeKm) p = prev; // 旅途中稍微靠近家，不算回家
    else if (far > awayKm) {
      p = places.slice(1).filter(q => q.name === nameOf(v)).map(q => [km(q, v), q]).filter(q => q[0] <= mergeKm).sort((a, b) => a[0] - b[0])[0]?.[1];
      if (!p) places.push(p = { lat: v.lat, lng: v.lng, w: 0, area: area(v), name: nameOf(v) });
    }
    if (!p.home) {
      const w = Math.max(1, v.e - v.s);
      p.w += w; p.lat += (v.lat - p.lat) * w / p.w; p.lng += (v.lng - p.lng) * w / p.w;
    }
    push(stays, { place: p, s: v.s, e: v.e, day: v.day, endDay: v.endDay });
  }
  const kept = [];
  stays.filter((x, i) => i === 0 || x.e - x.s >= minStay * 6e4).forEach(x => push(kept, x));
  stays = kept;

  const legs = stays.slice(1).map((b, i) => {
    const a = stays[i], part = acts.filter(x => x.s >= a.e - 6e4 && x.e <= b.s + 6e4);
    const line = km(a.place, b.place), moved = sum(part.map(x => x.km)), by = {};
    for (const x of part) by[x.mode] = (by[x.mode] ?? 0) + x.km;
    let vehicle = VEHICLE[Object.entries(by).sort((x, y) => y[1] - x[1])[0]?.[0]] ?? 'car';
    if (by.flying > 200 || (!moved && line > 500)) vehicle = 'plane'; // 跨海的那一段決定圖示
    else if (by['in ferry'] > 30) vehicle = 'boat';
    const track = data.path.filter(p => p.t >= a.e && p.t <= b.s).map(({ lat, lng }) => ({ lat, lng }));
    return { from: a.place, to: b.place, dep: a.endDay, day: part.at(-1)?.endDay ?? b.day, // 抵達後若隔很久才有停留紀錄，以最後一次移動的日期為準
      s: a.e, e: b.s, stay: b, km: Math.max(line, moved), vehicle, track };
  });

  const used = places.filter(p => stays.some(s => s.place === p));
  for (const p of used) {
    p.key = p.home ? 'home' : `${p.lat.toFixed(1)},${p.lng.toFixed(1)}`;
    const a = p.area;
    p.cc = a?.c?.toLowerCase();
    p.days = new Set(stays.filter(s => s.place === p).flatMap(s => [s.day, s.endDay])).size;
  }
  // 同名地點（例如沖繩的兩個據點）用方位區分
  for (const p of used) {
    const main = used.filter(q => !q.home && q.name === p.name).sort((a, b) => b.w - a.w)[0];
    if (p.home || !main || main === p || p.dup) continue;
    const dy = p.lat - main.lat, dx = p.lng - main.lng;
    p.dup = Math.abs(dy) > Math.abs(dx) ? (dy > 0 ? '北部' : '南部') : (dx > 0 ? '東部' : '西部');
  }
  for (const p of used) if (p.dup) p.name += p.dup;

  // 從離家到回家算一趟；only 只留下符合的那幾趟（t:開始時間、c:國家、p:地名）
  const trips = [];
  for (const l of legs) { if (l.from.home || !trips.length) trips.push({ s: l.s, day: l.dep, legs: [] }); trips.at(-1).legs.push(l); }
  for (const x of trips) { x.e = x.legs.at(-1).e; x.places = [...new Set(x.legs.map(l => l.to).filter(p => !p.home))]; }
  const [kind, ...v] = (only ?? '').split(':'), want = v.join(':');
  const pick = trips.filter(x => kind === 't' ? x.s === +want : kind === 'c' ? x.places.some(p => p.cc === want) : x.places.some(p => p.name === want)), sel = kind && pick.length;
  const has = x => !sel || pick.some(t => x.s >= t.s - 6e4 && x.e <= t.e + 6e4);

  const areas = new Set(), countries = new Set();
  for (const a of visits.filter(has).map(area)) if (a) { areas.add(a.c + a.n); countries.add(a.c); }
  const group = m => m === 'flying' ? '飛機' : m === 'high speed rail' ? '高鐵' : /subway|tram/.test(m) ? '捷運' : m === 'in train' ? '火車' : m === 'in bus' ? '公車'
    : m === 'walking' || m === 'running' ? '步行' : m === 'cycling' ? '單車' : m === 'motorcycling' ? '機車' : /ferry|boat/.test(m) ? '船' : /vehicle|taxi/.test(m) ? '汽車' : '其他';
  const modes = {};
  const moves = acts.filter(has);
  for (const a of moves) { const g = group(a.mode); modes[g] = (modes[g] ?? 0) + a.km; }
  return {
    home, trips, only: sel ? only : '', stays: stays.filter(has), all: used,
    places: sel ? used.filter(p => pick.some(t => t.legs.some(l => l.from === p || l.to === p))) : used, legs: sel ? pick.flatMap(t => t.legs) : legs,
    stats: { km: sum(moves.map(a => a.km)), modes: Object.entries(modes).sort((a, b) => b[1] - a[1]), areas: areas.size, countries: countries.size },
  };
}
