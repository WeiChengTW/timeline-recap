// 找出歌曲的固定節拍（純函式）：回傳 { period, phase }，單位是秒
// ponytail: 假設整首同一個速度，中途變速的歌會漂掉；真的需要時再改成逐段追蹤
export function findBeat(x, rate) {
  const hop = Math.round(rate / 100), n = Math.min(Math.floor(x.length / hop), 12000), dt = hop / rate; // 最多看前 2 分鐘
  const flux = new Float32Array(n), k = 1 - Math.exp(-2 * Math.PI * 150 / rate);
  let low = 0, pa = 0, pl = 0;
  for (let i = 0; i < n; i++) { // 能量突然變大的地方就是鼓點，低頻（大鼓）加重
    let a = 0, l = 0;
    for (let j = i * hop; j < (i + 1) * hop; j++) { low += (x[j] - low) * k; a += x[j] * x[j]; l += low * low; }
    a = Math.sqrt(a / hop); l = Math.sqrt(l / hop);
    flux[i] = Math.max(0, a - pa) * (i > 0) + 2 * Math.max(0, l - pl) * (i > 0); pa = a; pl = l;
  }
  const mean = flux.reduce((a, b) => a + b, 0) / n, f = flux.map(v => v - mean);
  let lag = 50, top = -Infinity;
  for (let L = 33; L <= 86; L++) { // 70 到 180 BPM，略偏好 120 左右
    let s = 0;
    for (const m of [1, 2, 4]) { let c = 0; for (let i = 0; i + L * m < n - 1; i++) c += f[i] * Math.max(f[i + L * m], f[i + L * m - 1], f[i + L * m + 1]); s += c / (n - L * m || 1); }
    s *= Math.exp(-(Math.log2(60 / (L * dt) / 120) ** 2) / 1.4);
    if (s > top) { top = s; lag = L; }
  }
  // 細修週期與起點：讓整排拍點踩中最多鼓點
  let best = { period: lag * dt, phase: 0 }; top = -Infinity;
  for (let p = lag - 1.5; p <= lag + 1.5; p += .01) for (let o = 0; o < p; o++) {
    let s = 0, c = 0;
    for (let i = o; i < n - 1; i += p, c++) { const j = Math.floor(i), r = i - j; s += f[j] * (1 - r) + f[j + 1] * r; }
    if (s / c > top) { top = s / c; best = { period: p * dt, phase: o * dt }; }
  }
  return best;
}

// 猜副歌從第幾秒開始（落在拍點上）：找一段夠大聲、大鼓踩在拍上、進來時明顯變強、而且旋律在別處重複出現的
// ponytail: 靠音量與和弦重複來猜，沒有副歌或整首一樣大聲的歌會猜錯；使用者可以自己拖
export function findChorus(x, rate, { period, phase }) {
  const N = Math.floor((x.length / rate - phase) / period), W = Math.min(32, N >> 2), q = Math.max(1, Math.round(rate / 12000)), sr = rate / q, len = Math.floor(period * sr);
  if (W < 8) return phase;
  const loud = [], tone = [], kick = [], lk = 1 - Math.exp(-2 * Math.PI * 90 / sr);
  let low = 0;
  for (let b = 0; b < N; b++) {
    const s0 = Math.floor((phase + b * period) * rate), y = new Float32Array(len), c = new Float32Array(12);
    let e = 0, d = 0, on = 0, off = 0;
    for (let i = 0; i < len; i++) { const k = s0 + i * q; for (let j = 0; j < q; j++) y[i] += (x[k + j] || 0) / q; e += y[i] ** 2; d += ((x[k + 1] || 0) - (x[k] || 0)) ** 2; low += (y[i] - low) * lk; if (i < len * .4) on += low * low; else if (i >= len * .5 && i < len * .9) off += low * low; }
    kick.push((on - off) / (on + off || 1)); // 低音集中在拍點上，就是聽得出來的大鼓
    for (let n = 0; n < 36; n++) { // 110 Hz 起三個八度的半音，摺成 12 個音名
      const w = 2 * Math.cos(2 * Math.PI * 110 * 2 ** (n / 12) / sr); let a = 0, z = 0;
      for (let i = 0; i < len; i++) { const v = y[i] + w * a - z; z = a; a = v; }
      c[n % 12] += Math.sqrt(Math.max(0, a * a + z * z - w * a * z));
    }
    const m = c.reduce((a, b) => a + b, 0) / 12, l = Math.hypot(...c.map(v => v - m)) || 1;
    tone.push(c.map(v => (v - m) / l)); loud.push([Math.sqrt(e / len), Math.sqrt(d / len)]);
  }
  const avg = a => a.reduce((s, v) => s + v, 0) / (a.length || 1), m0 = avg(loud.map(l => l[0])) || 1, m1 = avg(loud.map(l => l[1])) || 1;
  const vol = loud.map(l => l[0] / m0 + l[1] / m1), M = N - W + 1, again = new Float32Array(M).fill(-1);
  for (let g = W; g < M; g++) for (let i = 0, s = 0; i + g < N; i++) { // 相隔 g 拍的兩段有多像
    const dot = k => { let v = 0; for (let j = 0; j < 12; j++) v += tone[k][j] * tone[k + g][j]; return v; };
    s += dot(i); if (i >= W) s -= dot(i - W);
    if (i >= W - 1) { const a = i - W + 1; again[a] = Math.max(again[a], s / W); again[a + g] = Math.max(again[a + g], s / W); }
  }
  const z = a => { const m = avg(a), sd = Math.sqrt(avg(a.map(v => (v - m) ** 2))) || 1; return a.map(v => (v - m) / sd); }, at = Array.from({ length: M }, (_, i) => i);
  const A = z(at.map(i => avg(vol.slice(i, i + W)))), B = z(at.map(i => i < 8 ? 0 : avg(vol.slice(i, i + 8)) - avg(vol.slice(i - 8, i)))), C = z([...again]), K = z(at.map(i => avg(kick.slice(i, i + W))));
  const ok = at.filter(i => phase + i * period >= 6 && i <= N - W), score = i => A[i] + Math.min(2, B[i]) + .7 * C[i] + K[i]; // 前 6 秒留給開場
  if (!ok.length) return phase;
  const top = Math.max(...ok.map(score)), first = ok.find(i => score(i) >= top * .85); // 副歌會出現好幾次，用最早的那次
  const best = ok.filter(i => i >= first && i < first + 8).reduce((a, b) => score(b) > score(a) ? b : a);
  return phase + best * period;
}
