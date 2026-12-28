// node test.mjs [Timeline.json]：核心邏輯自我檢查
import assert from 'node:assert';
import fs from 'node:fs';
import { parseTimeline, repair, buildTrips, adminOf } from './core.js';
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
console.log('ok');
if (process.argv[2]) {
  const raw = parseTimeline(JSON.parse(fs.readFileSync(process.argv[2]))), data = repair(raw);
  console.log(data.fixes.filter(f => f.day >= opt.from).map(f => f.day + ' ' + f.text).join('\n'));
  console.log('修正前', buildTrips(raw, admin, opt).stats);
  const t = buildTrips(data, admin, opt);
  console.table(t.legs.map(l => ({ dep: l.dep, arr: l.day, from: l.from.name, to: l.to.name, km: Math.round(l.km), v: l.vehicle, pts: l.track.length })));
  console.table(t.places.map(p => ({ name: p.name, key: p.key, days: p.days }))); console.log(t.stats);
}
