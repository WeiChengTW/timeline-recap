// 只用照片的時間和 GPS 排出行程（純函式）：讀檔頭、猜住家、猜交通工具，產生和 Timeline.json 一樣的格式
import { km, onLand } from './core.js';

// 照片的時間和位置寫在檔頭（EXIF），不用讀整張；HEIC 偶爾放在後面，找不到才讀全部
export async function readShot(file) {
  const get = async end => exif(new Uint8Array(await file.slice(0, end).arrayBuffer()));
  return await get(131072) ?? (/\.hei[cf]$/i.test(file.name) ? await get(file.size) : null);
}
const zoneOf = m => (m < 0 ? '-' : '+') + [Math.abs(m) / 60, Math.abs(m) % 60].map(x => String(Math.floor(x)).padStart(2, '0')).join(':');
// iPhone 捷徑的結果：第一行 timeline-recap，之後每行可為 Metadata Dictionary JSON 或舊格式「時間 緯度 經度」
export function readList(text, from = '', to = '9') {
  if (!text.startsWith('timeline-recap')) return null;
  const out = [];
  for (const l of text.split('\n').slice(1)) {
    const s = l.trim(); if (!s) continue;
    if (s[0] === '{') {
      let d;
      try { d = JSON.parse(s); } catch {
        d = {};
        for (const k of ['{GPS}', '{Exif}', '{TIFF}', '{IPTC}']) {
          const m = s.match(new RegExp(`"${k.replace(/[{}]/g, '\\$&')}":(\\{[^{}]*\\})`));
          if (m) try { d[k] = JSON.parse(m[1]); } catch {}
        }
        if (!d['{GPS}']) continue;
      }
      const g = d['{GPS}']; if (!g) continue;
      const rawLat = +g.Latitude, rawLng = +g.Longitude;
      const lat = String(g.LatitudeRef ?? '').toUpperCase() === 'S' ? -Math.abs(rawLat) : rawLat;
      const lng = String(g.LongitudeRef ?? '').toUpperCase() === 'W' ? -Math.abs(rawLng) : rawLng;
      if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat || lng) && !(g.HPositioningError > 5000))) continue;
      const ex = d['{Exif}'] ?? {}, tf = d['{TIFF}'] ?? {}, ip = d['{IPTC}'] ?? {};
      const m = String(ex.DateTimeOriginal ?? ex.DateTimeDigitized ?? tf.DateTime ?? '').match(/^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)/);
      let local = m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}` : '';
      if (!local && /^\d{8}$/.test(ip.DateCreated) && /^\d{6}/.test(ip.TimeCreated)) {
        const dc = ip.DateCreated, tc = ip.TimeCreated;
        local = `${dc.slice(0, 4)}-${dc.slice(4, 6)}-${dc.slice(6, 8)}T${tc.slice(0, 2)}:${tc.slice(2, 4)}:${tc.slice(4, 6)}`;
      }
      const gpsDay = g.DateStamp ? String(g.DateStamp).replaceAll(':', '-') : '';
      const gpsTime = g.TimeStamp ? String(g.TimeStamp).slice(0, 8) : '';
      const gpsUtc = /^\d{4}-\d\d-\d\d$/.test(gpsDay) && /^\d\d:\d\d:\d\d$/.test(gpsTime) ? Date.parse(`${gpsDay}T${gpsTime}Z`) : NaN;
      let zone = String(ex.OffsetTimeOriginal ?? ex.OffsetTimeDigitized ?? ex.OffsetTime ?? '').match(/^[+-]\d\d:\d\d$/)?.[0];
      let time;
      if (local) {
        const localUtc = Date.parse(local + 'Z'); if (!localUtc) continue;
        if (!zone) {
          let z = Math.round((localUtc - gpsUtc) / 9e5) * 15;
          if (!(Math.abs(z) <= 840)) {
            z = -new Date(local).getTimezoneOffset();
            const near = Math.round(lng / 15) * 60;
            if (Math.abs(near - z) > 150) z = near;
          }
          zone = zoneOf(z);
        }
        time = Date.parse(local + zone);
      } else if (gpsUtc) {
        const z = Math.round(lng / 15) * 60;
        zone = zoneOf(z);
        time = gpsUtc;
        local = new Date(time + z * 6e4).toISOString().slice(0, 19);
      } else continue;
      if (!time) continue;
      const iso = local + zone;
      const speed = +g.Speed * ({ M: 1.609, N: 1.852 }[String(g.SpeedRef ?? '').toUpperCase()] ?? 1);
      if (iso.slice(0, 10) >= from && iso.slice(0, 10) <= to) out.push({ iso, time, lat, lng, ...(speed > 0 ? { speed } : {}) });
      continue;
    }
    const m = s.match(/^(\d{3,4})(-\S+) (-?[\d.,]+) (-?[\d.,]+)$/); if (!m) continue;
    const time = Date.parse((+m[1] < 1000 ? +m[1] + 1911 : m[1]) + m[2].replace(/([+-]\d\d)(\d\d)$/, '$1:$2')), [lat, lng] = [m[3], m[4]].map(x => +x.replace(',', '.')); // 有些地區的小數點是逗號；民國年加回來
    if (!time || !(Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat || lng))) continue;
    // 捷徑只給得出手機現在的時區；離得遠的地方用經度推，日期才不會差一天
    let z = -new Date(time).getTimezoneOffset(); const near = Math.round(lng / 15) * 60; if (Math.abs(near - z) > 150) z = near;
    const iso = new Date(time + z * 6e4).toISOString().slice(0, 19) + zoneOf(z);
    if (iso.slice(0, 10) >= from && iso.slice(0, 10) <= to) out.push({ iso, time, lat, lng });
  }
  return out.sort((a, b) => a.time - b.time);
}
// 捷徑分批模式第 2 行標頭：#batch <本批照片數> [YYYY-MM-DD]
export function readBatch(text) {
  const m = text.match(/^timeline-recap[^\n]*\n#batch (\d+)(?: (\d{3,4})-(\d\d)-(\d\d))?/);
  if (!m) return null;
  const last = m[2] ? `${+m[2] < 1000 ? +m[2] + 1911 : m[2]}-${m[3]}-${m[4]}` : '';
  return { count: +m[1], last };
}
export function mergeShots(a, b) {
  const seen = new Map();
  for (const p of [...a, ...b]) seen.set(`${p.time}|${p.lat.toFixed(5)}|${p.lng.toFixed(5)}`, p);
  return [...seen.values()].sort((x, y) => x.time - y.time);
}
// 把含頭含尾的日期區間 [from, to] 切成按月、半月或旬（每 10 天）的區段
export function dateChunks(from, to, partsPerMonth = 1) {
  const [fy, fm] = from.split('-').map(Number), [ty, tm] = to.split('-').map(Number);
  const pad = n => String(n).padStart(2, '0');
  const out = [];
  for (let y = fy, m = fm; y < ty || (y === ty && m <= tm);) {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const spans = partsPerMonth === 3 ? [[1, 10], [11, 20], [21, last]]
      : partsPerMonth === 2 ? [[1, 15], [16, last]]
      : [[1, last]];
    for (const [d1, d2] of spans) {
      const a = `${y}-${pad(m)}-${pad(d1)}`, b = `${y}-${pad(m)}-${pad(d2)}`;
      if (b < from || a > to) continue;
      out.push([a < from ? from : a, b > to ? to : b]);
    }
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}
export function exif(b) {
  let o = -1;
  for (let i = 0; i < b.length - 14; i++) if (b[i] === 69 && b[i + 1] === 120 && b[i + 2] === 105 && b[i + 3] === 102 && !b[i + 4] && !b[i + 5] && (b[i + 6] === 73 || b[i + 6] === 77) && b[i + 7] === b[i + 6]) { o = i + 6; break; } // 「Exif」後面接 II 或 MM
  if (o < 0) return null;
  const v = new DataView(b.buffer, b.byteOffset + o), le = b[o] === 73;
  const u16 = p => v.getUint16(p, le), u32 = p => v.getUint32(p, le);
  const dir = p => {
    const out = {};
    for (let i = 0, n = u16(p); i < n; i++) {
      const e = p + 2 + i * 12, type = u16(e + 2), c = u32(e + 4), size = c * ({ 2: 1, 3: 2, 4: 4, 5: 8 }[type] ?? 1), at = size > 4 ? u32(e + 8) : e + 8;
      out[u16(e)] = type === 2 ? () => { let s = ''; for (let k = 0; k < c; k++) { const ch = v.getUint8(at + k); if (!ch) break; s += String.fromCharCode(ch); } return s; }
        : type === 5 ? () => Array.from({ length: c }, (_, k) => u32(at + k * 8) / (u32(at + k * 8 + 4) || 1)) : () => type === 3 ? u16(at) : u32(at);
    }
    return out;
  };
  try {
    const main = dir(u32(4)), ex = main[0x8769] ? dir(main[0x8769]()) : {}, g = main[0x8825] ? dir(main[0x8825]()) : {};
    const d = (ex[0x9003] ?? ex[0x9004] ?? main[0x132])?.().match(/^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)/);
    if (!d) return null;
    const local = `${d[1]}-${d[2]}-${d[3]}T${d[4]}`, utc = Date.parse(local + 'Z');
    if (!utc) return null;
    // 時區：相機有寫就用，否則用 GPS 的世界時間推，再不行用這台裝置的
    let zone = ex[0x9011]?.().match(/^[+-]\d\d:\d\d$/)?.[0];
    if (!zone) {
      const day = g[29]?.().replaceAll(':', '-'), h = g[7]?.(), at = day && h ? Date.parse(day + 'T00:00:00Z') + (h[0] * 3600 + h[1] * 60 + h[2]) * 1000 : NaN;
      let m = Math.round((utc - at) / 9e5) * 15;
      if (!(Math.abs(m) <= 840)) m = -new Date(local).getTimezoneOffset();
      zone = zoneOf(m);
    }
    const deg = (k, ref, neg) => { const x = g[k]?.(); return x?.length === 3 ? (x[0] + x[1] / 60 + x[2] / 3600) * (g[ref]?.().toUpperCase() === neg ? -1 : 1) : NaN; };
    const lat = deg(2, 1, 'S'), lng = deg(4, 3, 'W'), ok = Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat || lng) && !(g[31]?.()[0] > 5000); // 誤差超過 5 公里的位置不能用
    const speed = g[13]?.()[0] * ({ M: 1.609, N: 1.852 }[g[12]?.().toUpperCase()] ?? 1);
    return { iso: local + zone, time: Date.parse(local + zone), ...(ok ? { lat, lng, ...(speed > 0 ? { speed } : {}) } : {}) };
  } catch { return null; } // 檔頭被截斷或損壞
}

// 可能的住家：1 公里內算同一處，出現在越多個不同星期的越像，晚上到清晨拍的加重（白天可能是公司或學校）
export function homes(shots) {
  const at = [];
  for (const p of shots) {
    let c = at.find(c => km(c, p) < 1);
    if (!c) at.push(c = { lat: p.lat, lng: p.lng, weeks: new Set(), nights: new Set() });
    const w = Math.floor(p.time / 6048e5), h = +p.iso.slice(11, 13);
    c.weeks.add(w); if (h >= 21 || h < 8) c.nights.add(w);
  }
  const score = c => c.weeks.size + 2 * c.nights.size + (Math.max(...c.weeks) - Math.min(...c.weeks)) / 2, out = []; // 整年都有出現的加分，久住國外一兩個月才不會被當成家
  for (const c of at.sort((a, b) => score(b) - score(a))) if (!out.some(o => km(o, c) < 10)) out.push({ lat: c.lat, lng: c.lng });
  return out;
}

const TWHSR = [[25.05, 121.52], [25.013, 121.215], [24.808, 121.04], [24.606, 120.825], [24.112, 120.616], [23.874, 120.575], [23.736, 120.417], [23.46, 120.323], [22.925, 120.286], [22.687, 120.308]].map(([lat, lng]) => ({ lat, lng }));
const SPEED = { flying: 500, 'high speed rail': 150, 'in train': 80, 'in passenger vehicle': 60, 'in ferry': 35 };
// 依距離、路上是不是海、最多花多久來猜；hours 是兩地照片的間隔，真正的車程只會更短
// top 是路上照片記到的最高時速（iPhone 會寫，很多手機沒有）
export function guess(a, b, hours, admin, top = 0) {
  const d = km(a, b), v = d / Math.max(hours, .1), n = Math.min(200, Math.ceil(d / 5));
  let sea = 0, run = 0;
  if (d > 40) for (let i = 1; i < n; i++) { run = onLand({ lat: a.lat + (b.lat - a.lat) * i / n, lng: a.lng + (b.lng - a.lng) * i / n }, admin) ? 0 : run + d / n; sea = Math.max(sea, run); }
  if (top > 180 && top < 380 && d < 600 && sea < 40) return 'high speed rail';
  if (top > 380 || d > 600 || v > 250 || (sea > 40 && d > 200)) return 'flying';
  if (sea > 40) return 'in ferry';
  const tw = p => TWHSR.some(q => km(p, q) < 25), jp = p => p.lat > 31 && p.lat < 41.5 && p.lng > 129.5 && p.lng < 142;
  if (tw(a) && tw(b) && (d > 150 || (d > 40 && v > 90))) return 'high speed rail';
  if (jp(a) && jp(b) && d > 150) return 'high speed rail';
  return d > 250 ? 'in train' : 'in passenger vehicle';
}

const BACK = 2, DAY = 864e5, AWAY = 4 * DAY;
// 剛下飛機或高鐵時，手機常把上一個地方的位置寫進照片：兩張之間快得不可能，前一張就不可信
const clean = l => l.filter((p, i) => { const q = l[i + 1], d = q ? km(p, q) : 0; return !(d > 30 && d / ((q.time - p.time) / 36e5 + .01) > 1000 && l.slice(i + 2, i + 4).every(x => km(q, x) < d / 2)); });
// 路過：只停一下、又剛好在前後兩地的路上，是車上拍的，不算去過
const passing = (a, x, b) => km(a, x) + km(x, b) < km(a, b) * 1.12 && km(a, x) > 5 && km(x, b) > 5 && b.first - a.last < DAY / 2;
// 照片排成停留與移動。隔太久沒有照片、前後又都不在家，就當作中間回過家
export function photoTimeline(shots, home, admin) {
  const stops = [], sorted = [...shots].sort((a, b) => a.time - b.time), moving = sorted.filter(p => p.speed > 30), still = sorted.filter(p => !(p.speed > 30));
  for (const p of clean(still.length ? still : sorted)) {
    const c = stops.at(-1);
    if (c && km(c, p) < 3) { c.last = p.time; c.zoneB = p.iso.slice(19); } else stops.push({ lat: p.lat, lng: p.lng, first: p.time, last: p.time, zone: p.iso.slice(19), zoneB: p.iso.slice(19) });
  }
  const short = x => x.last - x.first < 20 * 6e4;
  for (let i = 1; i < stops.length - 1;) { // 路上可能連拍好幾處，找最遠的下一站，中間全在路上就一起拿掉
    let j = i; while (j < stops.length - 1 && short(stops[j]) && j - i < 30) j++;
    while (j > i && !stops.slice(i, j).every(x => passing(stops[i - 1], x, stops[j]))) j--;
    if (j > i) stops.splice(i, j - i); else i++;
  }
  const atHome = p => km(p, home) < 10, zone = (stops.find(atHome) ?? stops[0]).zone, back = t => ({ ...home, first: t, last: t, zone, zoneB: zone, home: true });
  const all = [];
  for (const c of stops) {
    const p = all.at(-1);
    if (!p) { if (!atHome(c)) all.push(back(c.first - DAY / 2)); } else if (!atHome(p) && !atHome(c) && c.first - p.last > AWAY) all.push(back(p.last + DAY), back(c.first - DAY / 2));
    all.push(c);
  }
  const z = all.at(-1);
  if (!atHome(z) && Date.now() - z.last > DAY) all.push(back(z.last + DAY / 2));
  const iso = (t, zone) => { const m = (zone[0] === '-' ? -1 : 1) * (+zone.slice(1, 3) * 60 + +zone.slice(4, 6)); return new Date(t + m * 6e4).toISOString().slice(0, 19) + zone; };
  const out = [], pt = p => `geo:${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
  let from = all[0].first;
  all.forEach((c, i) => {
    const n = all[i + 1]; let leave = Math.max(c.last, from + (n ? 6e4 : DAY / 4)), arrive, type;
    if (n) { // 待到不得不出發為止：下一站第一張照片的時間，減掉車程
      const gap = Math.max(0, n.first - c.last), d = km(c, n);
      type = guess(c, n, gap / 36e5, admin, Math.max(0, ...moving.filter(p => p.time > c.last && p.time < n.first).map(p => p.speed))); arrive = Math.max(leave, n.first - Math.min(6e5, gap / 10));
      if (atHome(n)) arrive = Math.min(arrive, Math.max(leave, c.last + BACK * 36e5 + d / SPEED[type] * 36e5)); // 在家很少拍照，不要等到下一張才算回家
      leave = Math.max(leave, arrive - d / SPEED[type] * 36e5);
    }
    out.push({ startTime: iso(from, c.zone), endTime: iso(leave, c.zoneB), visit: { hierarchyLevel: 0, topCandidate: { semanticType: atHome(c) ? 'Home' : '', placeLocation: pt(atHome(c) ? home : c) } } });
    if (n) { out.push({ startTime: iso(leave, c.zoneB), endTime: iso(arrive, n.zone), activity: { start: pt(c), end: pt(n), distanceMeters: km(c, n) * 1000, topCandidate: { type } } }); from = arrive; }
  });
  return out;
}
