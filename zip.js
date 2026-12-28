// 從 Google Takeout 的 zip 直接取出時間軸 JSON：只讀目錄和需要的檔案，不必整包載入
export async function unzip(file, want) {
  const view = async (a, b) => new DataView(await file.slice(a, b).arrayBuffer());
  const from = Math.max(0, file.size - 65557), tail = await view(from, file.size);
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error(`「${file.name}」不是完整的 zip 檔，請重新下載。`);
  const size = tail.getUint32(e + 12, true), start = tail.getUint32(e + 16, true);
  if (start === 0xffffffff) throw new Error('這個 zip 超過 4 GB。請解壓縮後選擇裡面的 JSON 檔。');
  const dir = await view(start, start + size), out = [];
  for (let p = 0; p + 46 <= dir.byteLength && dir.getUint32(p, true) === 0x02014b50;) {
    const [method, packed, n, x, c, at] = [dir.getUint16(p + 10, true), dir.getUint32(p + 20, true), dir.getUint16(p + 28, true), dir.getUint16(p + 30, true), dir.getUint16(p + 32, true), dir.getUint32(p + 42, true)];
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, n));
    if (want(name)) {
      const h = await view(at, at + 30), s = at + 30 + h.getUint16(26, true) + h.getUint16(28, true), body = file.slice(s, s + packed);
      out.push({ name, text: await (method ? new Response(body.stream().pipeThrough(new DecompressionStream('deflate-raw'))) : body).text() });
    }
    p += 46 + n + x + c;
  }
  return out;
}
