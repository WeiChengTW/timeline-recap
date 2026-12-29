// node test.mjs [Timeline.json]：核心邏輯自我檢查
import assert from 'node:assert';
import fs from 'node:fs';
import { km, parseTimeline, segments, merge, repair, buildTrips, adminOf } from './core.js';
import { findBeat, findChorus } from './beat.js';
import { readShot, homes, guess, photoTimeline, readList, readBatch, mergeShots, dateChunks } from './photo.js';
const admin = JSON.parse(fs.readFileSync(new URL('./data/admin1.json', import.meta.url)));
assert.equal(adminOf({ lat: 22.99, lng: 120.2 }, admin).n, '臺南市');
assert.equal(adminOf({ lat: 26.2, lng: 127.7 }, admin).c, 'JP');
admin.cities = JSON.parse(fs.readFileSync(new URL('./data/cities.json', import.meta.url)));
const visit = (d, h1, h2, lat, lng, sem = 'Unknown') => ({ startTime: `2026-${d}T${h1}:00:00.000+08:00`, endTime: `2026-${d}T${h2}:00:00.000+08:00`, visit: { hierarchyLevel: '0', topCandidate: { semanticType: sem, placeLocation: `geo:${lat},${lng}` } } });
const act = (d, h1, h2, a, b, m, type) => ({ startTime: `2026-${d}T${h1}:00.000+08:00`, endTime: `2026-${d}T${h2}:00.000+08:00`, activity: { start: `geo:${a}`, end: `geo:${b}`, distanceMeters: `${m}`, topCandidate: { type } } });
const opt = { from: '2026-01-01', to: '2026-12-31', awayKm: 40, mergeKm: 45, minStay: 60 };
const HOME = [25.04, 121.56, 'Home'], TPE = '25.0478,121.517', TNN = '22.925,120.2857';
// 去程：高鐵被標成開車且里程漏記；回程：斷訊後從桃園才開始記錄，是真的開車
const sample = [visit('01-01', '00', '07', ...HOME), act('01-01', '07:30', '09:20', TPE, TNN, 40000, 'in passenger vehicle'),
  visit('01-01', '10', '15', 23, 120.2), act('01-01', '15:00', '19:00', '25.03,121.3', '25.04,121.56', 27000, 'in passenger vehicle'), visit('01-01', '19', '23', ...HOME)];
const fixed = repair(parseTimeline(sample)), r = buildTrips(fixed, admin, opt);
assert.deepEqual(r.legs.map(l => [l.from.name, l.to.name, l.km > 250, l.vehicle]), [['台北', '台南', true, 'hsr'], ['台南', '台北', true, 'car']]);
// 440 km/h 的「火車」是飛機；國外用城市名
const trip2 = buildTrips(repair(parseTimeline([visit('01-01', '00', '07', ...HOME), act('01-01', '08:00', '14:00', '25.08,121.24', '42.79,141.68', 2711000, 'in train'), visit('01-01', '15', '23', 43.06, 141.35)])), admin, opt);
assert.deepEqual(trip2.legs.map(l => [l.to.name, l.vehicle]), [['札幌', 'plane']]);
// 只看某一趟、某個地點；里程只算那幾趟，不存在的條件要忽略
const both = repair(parseTimeline([...sample, act('01-02', '08:00', '12:00', '25.08,121.24', '42.79,141.68', 2711000, 'flying'), visit('01-02', '13', '23', 43.06, 141.35), act('01-03', '08:00', '12:00', '42.79,141.68', '25.08,121.24', 2711000, 'flying'), visit('01-03', '13', '23', ...HOME)]));
const two = buildTrips(both, admin, opt), tw = buildTrips(both, admin, { ...opt, only: 'p:台南' }), one = buildTrips(both, admin, { ...opt, only: 't:' + two.trips[1].s });
const jp = buildTrips(fixed, admin, { ...opt, only: 'c:jp' });
assert.equal(two.trips.length, 2); assert.equal(jp.only, ''); assert.equal(jp.legs.length, 2);
assert.deepEqual([tw.legs.length, tw.places.length, tw.stats.km < 1000, one.legs[0].to.name, one.stats.km > 5000], [2, 2, true, '札幌', true]);
// 瞬移點要刪掉，正常的點要留著
const pt = (min, geo) => ({ point: `geo:${geo}`, durationMinutesOffsetFromStartTime: `${min}` });
const jumpy = parseTimeline([sample[0], { startTime: '2026-01-01T00:00:00.000Z', endTime: '2026-01-01T02:00:00.000Z', timelinePath: [pt(0, '25,121.5'), pt(5, '44,130'), pt(10, '25.01,121.5'), pt(15, '25.02,121.5')] }]);
assert.equal(repair(jumpy).path.length, 3);
const android = parseTimeline({ semanticSegments: [{ startTime: '2026-01-01T00:00:00.000+08:00', endTime: '2026-01-01T01:00:00.000+08:00', visit: { hierarchyLevel: 0, topCandidate: { semanticType: 'HOME', placeLocation: { latLng: '25.0°, 121.5°' } } } }] });
assert.equal(android.visits[0].lng, 121.5);
assert.throws(() => parseTimeline({ foo: 1 }));
// 舊版 Takeout；和新格式重疊時以新格式為準
const E7 = (lat, lng) => ({ latitudeE7: Math.round(lat * 1e7), longitudeE7: Math.round(lng * 1e7) }), dur = (d, a, b) => ({ startTimestamp: `2022-05-0${d}T${a}:00:00Z`, endTimestamp: `2022-05-0${d}T${b}:00:00Z` });
const old = segments({ timelineObjects: [{ placeVisit: { location: { ...E7(25.04, 121.56), semanticType: 'TYPE_HOME' }, duration: dur(1, '00', '03') } },
  { activitySegment: { startLocation: E7(25.04, 121.56), endLocation: E7(22.99, 120.2), duration: dur(1, '03', '07'), distance: 300000, activityType: 'MOTORCYCLING' } }, { placeVisit: { location: E7(22.99, 120.2), duration: dur(1, '07', '12') } }] });
const past = buildTrips(repair(parseTimeline(merge([old, old, sample]))), admin, { ...opt, from: '2022-01-01', to: '2022-12-31' });
assert.deepEqual(past.legs.map(l => [l.to.name, l.vehicle]), [['台南', 'moto']]);
assert.equal(merge([old, [{ startTime: '2022-01-01T00:00:00Z', endTime: '2022-01-01T01:00:00Z' }]]).length, 1);
assert.throws(() => segments({ locations: [] }), /zip/);
// 節拍：帶雜音、反拍小鼓與 8 分音符 hi-hat 的合成鼓組
for (const [bpm, off] of [[97, .31], [128, .12], [150.5, .2]]) {
  const rate = 24000, x = new Float32Array(rate * 60), T = 60 / bpm; let r = 1;
  const rnd = () => (r = r * 16807 % 2147483647) / 1073741823 - 1;
  for (let i = 0; i < x.length; i++) { const s = i / rate - off, b = Math.floor(s / T), u = s - b * T, h = s - Math.floor(s / T * 2) * T / 2; x[i] = rnd() * .02 + (s < 0 ? 0 : Math.sin(330 * u) * Math.exp(-u * 18) * .8 + (b % 2 ? rnd() * Math.exp(-u * 25) * .3 : 0) + rnd() * Math.exp(-h * 90) * .1); }
  const g = findBeat(x, rate), last = off + Math.floor((60 - off) / T) * T, miss = ((last - g.phase) / g.period % 1 + 1) % 1; // 一分鐘後還踩在拍上
  assert.ok(Math.abs(60 / g.period - bpm) < .3 && Math.min(miss, 1 - miss) * g.period < .04, `${bpm} → ${60 / g.period}，誤差 ${miss}`);
}
// 副歌：主歌、副歌各出現數次，另有一段同樣大聲但只出現一次的獨奏
for (const [bpm, form] of [[120, 'ivcvcsc'], [96, 'vvcvcs'], [140, 'ivvcsvc']]) {
  const rate = 24000, T = 60 / bpm, off = .2, P = { i: [[0, 0, 0, 0], .15], v: [[0, 7, 9, 5], .35], c: [[5, 7, 4, 9], .8], s: [[2, 10, 3, 8], .8] };
  const x = new Float32Array(Math.floor(rate * (off + form.length * 32 * T))); let r = 7;
  for (let i = 0; i < x.length; i++) {
    const s = i / rate - off, b = Math.max(0, Math.floor(s / T)), u = s - b * T, [ch, g] = P[form[Math.min(form.length - 1, b >> 5)]], f = 220 * 2 ** (ch[(b >> 2) % 4] / 12); r = r * 16807 % 2147483647;
    x[i] = s < 0 ? 0 : g * (Math.sin(330 * u) * Math.exp(-u * 18) * .6 + [1, 1.26, 1.498].reduce((a, k) => a + Math.sin(2 * Math.PI * f * k * s) * .12, 0) + (r / 1073741823 - 1) * Math.exp(-(u % (T / 2)) * 60) * .15);
  }
  const want = off + form.indexOf('c') * 32 * T, got = findChorus(x, rate, findBeat(x, rate));
  assert.ok(Math.abs(got - want) < .1, `${bpm} ${form}：應為 ${want}，得到 ${got}`);
}
// 照片：自己組出 EXIF（iPhone 是 MM、有些相機是 II），HEIC 的檔頭可能放在很後面
const tiff = (le, zone, gps = true) => {
  const b = new DataView(new ArrayBuffer(400)), u2 = (p, v) => b.setUint16(p, v, le), u4 = (p, v) => b.setUint32(p, v, le), str = (p, s) => [...s].forEach((c, i) => b.setUint8(p + i, c.charCodeAt()));
  const ent = (p, tag, type, n, v) => { u2(p, tag); u2(p + 2, type); u4(p + 4, n); typeof v === 'string' ? str(p + 8, v) : u4(p + 8, v); }, dms = (p, a) => a.forEach((v, i) => { u4(p + i * 8, Math.round(v * 100)); u4(p + i * 8 + 4, 100); });
  str(0, le ? 'II' : 'MM'); u2(2, 42); u4(4, 8); u2(8, gps ? 2 : 1); ent(10, 0x8769, 4, 1, 50); if (gps) ent(22, 0x8825, 4, 1, 100);
  u2(50, zone ? 2 : 1); ent(52, 0x9003, 2, 20, 200); if (zone) ent(64, 0x9011, 2, 7, 224); str(200, '2026:03:25 09:45:20'); str(224, zone);
  u2(100, 6); ent(102, 1, 2, 2, 'S'); ent(114, 2, 5, 3, 240); ent(126, 3, 2, 2, 'E'); ent(138, 4, 5, 3, 264); ent(150, 7, 5, 3, 288); ent(162, 29, 2, 11, 312); dms(240, [34, 41, 21.6]); dms(264, [135, 30, 0]); dms(288, [0, 45, 20]); str(312, '2026:03:25');
  return new Uint8Array(b.buffer);
};
const pic = (pad, t, name) => new File([new Uint8Array(pad), 'Exif\0\0', t, new Uint8Array(5000)], name);
for (const [f, zone] of [[pic(10, tiff(true, ''), 'a.jpg'), '+09:00'], [pic(10, tiff(false, '+08:00'), 'b.jpg'), '+08:00'], [pic(900000, tiff(false, '+09:00'), 'c.HEIC'), '+09:00']]) {
  const s = await readShot(f);
  assert.ok(s.iso === '2026-03-25T09:45:20' + zone && Math.abs(s.lat + 34.6893) < 1e-3 && Math.abs(s.lng - 135.5) < 1e-6, JSON.stringify(s));
}
assert.equal((await readShot(pic(10, tiff(false, '+08:00', false), 'd.jpg'))).lat, undefined);
assert.equal(await readShot(new File(['no exif'], 'e.png')), null);
// 住台北，一月去台南、三月去大阪，中間兩個月沒照片要當作回過家
const shot = (day, h, lat, lng, zone = '+08:00') => { const iso = `2026-${day}T${String(h).padStart(2, '0')}:00:00${zone}`; return { iso, time: Date.parse(iso), lat, lng }; };
const roll = [...['01-03', '01-25', '02-14', '03-08', '04-20', '05-11'].flatMap(d => [shot(d, 22, 25.04, 121.53)]), shot('01-17', 12, 22.99, 120.2), shot('01-18', 12, 22.99, 120.2), shot('03-21', 15, 34.69, 135.5, '+09:00'), shot('03-23', 10, 34.69, 135.5, '+09:00')];
const lone = roll.filter(p => p.lat < 23 || p.lat > 30), house = homes(roll)[0];
assert.ok(km(house, { lat: 25.04, lng: 121.53 }) < 1);
for (const l of [roll, lone]) assert.deepEqual(buildTrips(parseTimeline(photoTimeline(l, house, admin)), admin, { ...opt, from: '2026-01-01', to: '2026-12-31' }).legs.map(l => [l.to.home ? 'Home' : l.to.name, l.vehicle]), [['台南', 'hsr'], ['Home', 'hsr'], ['大阪', 'plane'], ['Home', 'plane']]);
// iPhone 捷徑的結果：沒位置的略過、逗號小數、民國年、時區沒冒號、國外用經度推時區、照日期剪掉多的
assert.equal(readList('隨便貼的'), null);
assert.deepEqual(readList(['timeline-recap', '2026-03-01T10:00:00+08:00 25.04 121.53', '2026-03-02T10:00:00+08:00  ', '115-03-03T10:00:00+0800 25,04 121,53', '2026-03-05T02:00:00+08:00 40.7 -74.0', '2027-01-01T09:00:00+08:00 25 121'].join('\n'), '2026-01-01', '2026-12-31').map(p => [p.iso.slice(0, 10), p.lat]), [['2026-03-01', 25.04], ['2026-03-03', 25.04], ['2026-03-04', 40.7]]);
assert.deepEqual(readList(['timeline-recap', '2026-05-01T10:00:00+08:00 25.04 121.53', '2025-12-20T09:00:00+08:00 22.99 120.2', '2026-02-01T10:00:00+08:00 24.15 120.67'].join('\n')).map(p => p.iso.slice(0, 10)), ['2025-12-20', '2026-02-01', '2026-05-01']);
// 新版零迴圈 Metadata Dictionary JSON 格式：含 N/S E/W、原始時區、任意鍵順序、重複 "_" 鍵、車速、無 GPS 與誤差過大略過
{
  const metaLines = [
    'timeline-recap',
    JSON.stringify({ '{Exif}': { DateTimeOriginal: '2026:10:18 17:00:52', OffsetTimeOriginal: '+09:00' }, '{GPS}': { Latitude: 34.7073, Longitude: 135.4991, LatitudeRef: 'N', LongitudeRef: 'E' } }),
    JSON.stringify({ '{Exif}': { DateTimeOriginal: '2026:09:05 14:23:22', OffsetTimeOriginal: '+08:00' } }),
    '{"_":0,"_":0,"{GPS}":{"Latitude":33.8688,"LatitudeRef":"S","Longitude":70.6693,"LongitudeRef":"W","Speed":120,"SpeedRef":"K"},"{Exif}":{"DateTimeOriginal":"2026:09:10 09:30:00","OffsetTimeOriginal":"-03:00"}}',
    JSON.stringify({ '{Exif}': { DateTimeOriginal: '2026:09:12 10:00:00' }, '{GPS}': { Latitude: 35.68, LatitudeRef: 'N', Longitude: 139.76, LongitudeRef: 'E', DateStamp: '2026:09:12', TimeStamp: '01:00:00' } }),
    JSON.stringify({ '{Exif}': { DateTimeOriginal: '2026:09:15 10:00:00', OffsetTimeOriginal: '+08:00' }, '{GPS}': { Latitude: 25.04, LatitudeRef: 'N', Longitude: 121.53, LongitudeRef: 'E', HPositioningError: 8000 } }),
    JSON.stringify({ '{MakerApple}': { '51': { a: { b: 'c=' } } }, '{Exif}': { DateTimeOriginal: '2026:09:20 08:15:00', OffsetTimeOriginal: '+08:00' }, '{GPS}': { Latitude: 25.03, LatitudeRef: 'N', Longitude: 121.56, LongitudeRef: 'E' } }),
    '{"_":0},"51":12},"a":1,"{GPS}":{"Latitude":22.99,"LatitudeRef":"N","Longitude":120.2,"LongitudeRef":"E"},"{Exif}":{"DateTimeOriginal":"2026:09:25 12:00:00","OffsetTimeOriginal":"+08:00"}}',
    JSON.stringify({ '{Exif}': { DateTimeOriginal: '2027:01:02 10:00:00', OffsetTimeOriginal: '+08:00' }, '{GPS}': { Latitude: 25.04, LatitudeRef: 'N', Longitude: 121.53, LongitudeRef: 'E' } }),
  ].join('\n');
  const got = readList(metaLines, '2026-01-01', '2026-12-31');
  assert.deepEqual(got.map(p => [p.iso, p.lat, p.lng, p.speed]), [
    ['2026-09-10T09:30:00-03:00', -33.8688, -70.6693, 120],
    ['2026-09-12T10:00:00+09:00', 35.68, 139.76, undefined],
    ['2026-09-20T08:15:00+08:00', 25.03, 121.56, undefined],
    ['2026-09-25T12:00:00+08:00', 22.99, 120.2, undefined],
    ['2026-10-18T17:00:52+09:00', 34.7073, 135.4991, undefined],
  ]);
}
// 分批標頭 #batch 解析與跨批去重合併
{
  assert.deepEqual(readBatch('timeline-recap\n#batch 400 2026-02-14\n{}'), { count: 400, last: '2026-02-14' });
  assert.deepEqual(readBatch('timeline-recap\n#batch 400 115-02-14\n{}'), { count: 400, last: '2026-02-14' });
  assert.deepEqual(readBatch('timeline-recap\n#batch 0\n'), { count: 0, last: '' });
  assert.equal(readBatch('timeline-recap\n{}'), null);
  const b1 = readList('timeline-recap\n#batch 400 2026-02-14\n2026-02-14T10:00:00+08:00 25.04 121.53\n2026-01-10T09:00:00+08:00 22.99 120.20', '2026-01-01', '2026-12-31');
  const b2 = readList('timeline-recap\n#batch 120 2026-03-01\n2026-02-14T10:00:00+08:00 25.04 121.53\n2026-03-01T15:00:00+08:00 34.69 135.50', '2026-01-01', '2026-12-31');
  assert.deepEqual(mergeShots(b1, b2).map(p => p.iso.slice(0, 10)), ['2026-01-10', '2026-02-14', '2026-03-01']);
}
// 分段日期切片 dateChunks：月 / 半月 / 旬、閏年與局部區間
{
  const m1 = dateChunks('2026-01-01', '2026-12-31', 1);
  assert.equal(m1.length, 12);
  assert.deepEqual([m1[0], m1[1], m1[11]], [['2026-01-01', '2026-01-31'], ['2026-02-01', '2026-02-28'], ['2026-12-01', '2026-12-31']]);
  const m2 = dateChunks('2026-01-01', '2026-12-31', 2);
  assert.equal(m2.length, 24);
  assert.deepEqual([m2[0], m2[1], m2[3]], [['2026-01-01', '2026-01-15'], ['2026-01-16', '2026-01-31'], ['2026-02-16', '2026-02-28']]);
  const m3 = dateChunks('2026-01-01', '2026-12-31', 3);
  assert.equal(m3.length, 36);
  assert.deepEqual([m3[0], m3[1], m3[2], m3[5]], [['2026-01-01', '2026-01-10'], ['2026-01-11', '2026-01-20'], ['2026-01-21', '2026-01-31'], ['2026-02-21', '2026-02-28']]);
  assert.deepEqual(dateChunks('2024-02-15', '2024-03-05', 3), [['2024-02-15', '2024-02-20'], ['2024-02-21', '2024-02-29'], ['2024-03-01', '2024-03-05']]);
  assert.deepEqual(dateChunks('2026-09-12', '2026-09-18', 3), [['2026-09-12', '2026-09-18']]);
}
// 車上拍的（在路上、或有車速）不算去過；舊位置不算；有車速就用來猜；手動加的站當天回家
{
  const P = (iso, lat, lng, x) => ({ iso: iso + ':00+08:00', time: Date.parse(iso + ':00+08:00'), lat, lng, ...x }), tp = [25.04, 121.53], tn = [22.99, 120.2];
  const go = l => buildTrips(parseTimeline(photoTimeline(l, house, admin)), admin, { ...opt, from: '2026-01-01', to: '2026-12-31' }).legs;
  const base = [P('2026-06-05T20:00', ...tp), P('2026-06-06T12:00', ...tn), P('2026-06-07T15:00', ...tn)];
  const names = l => go(l).map(x => x.to.home ? 'Home' : x.to.name);
  assert.deepEqual(names([...base, P('2026-06-06T10:30', 24.15, 120.67)]), ['台南', 'Home']);
  assert.deepEqual(names([...base, P('2026-06-06T10:30', 24.0, 121.6, { speed: 90 })]), ['台南', 'Home']);
  assert.deepEqual(names([...base, P('2026-06-06T11:59', ...tp)]), ['台南', 'Home']);
  assert.equal(go(base)[1].day, '2026-06-07');
  const [a, b] = [tp, [24.15, 120.67]].map(([lat, lng]) => ({ lat, lng }));
  assert.deepEqual([0, 100, 280, 800].map(v => guess(a, b, 5, admin, v)), ['in passenger vehicle', 'in passenger vehicle', 'high speed rail', 'flying']);
}
console.log('ok');
if (process.argv[2]) {
  const raw = parseTimeline(JSON.parse(fs.readFileSync(process.argv[2]))), data = repair(raw);
  console.log(data.fixes.filter(f => f.day >= opt.from).map(f => f.day + ' ' + f.text).join('\n'));
  console.log('修正前', buildTrips(raw, admin, opt).stats);
  const t = buildTrips(data, admin, opt);
  console.table(t.legs.map(l => ({ dep: l.dep, arr: l.day, from: l.from.name, to: l.to.name, km: Math.round(l.km), v: l.vehicle, pts: l.track.length })));
  console.table(t.places.map(p => ({ name: p.name, key: p.key, days: p.days }))); console.log(t.stats);
}
