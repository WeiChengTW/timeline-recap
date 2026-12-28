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
