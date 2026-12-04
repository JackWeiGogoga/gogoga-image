/**
 * PNG 里的文字块：标注数据（原图路径 + 各个标注）存在标注后的 PNG 里，下次打开接着改。
 * 用 iTXt（UTF-8，题注里有中文），写的时候同名的旧块去掉，新块放在 IEND 前面。
 */

const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

let table: Uint32Array | null = null;
export function crc32(data: Uint8Array, start = 0, end = data.length): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = table[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function isPng(b: Uint8Array): boolean {
  return b.length > 8 && SIG.every((v, i) => b[i] === v);
}

interface Chunk {
  type: string;
  start: number;
  /** 数据开始、结束（不含长度、类型、CRC） */
  data: number;
  end: number;
}

function chunks(b: Uint8Array): Chunk[] {
  const out: Chunk[] = [];
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = 8;
  while (p + 12 <= b.length) {
    const len = dv.getUint32(p);
    const type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
    const end = p + 12 + len;
    if (end > b.length) break;
    out.push({ type, start: p, data: p + 8, end });
    p = end;
    if (type === "IEND") break;
  }
  return out;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

/** 读出关键字是 key 的文字（iTXt 或 tEXt）；没有返回 null */
export function readPngText(b: Uint8Array, key: string): string | null {
  if (!isPng(b)) return null;
  for (const c of chunks(b)) {
    if (c.type !== "iTXt" && c.type !== "tEXt") continue;
    const body = b.subarray(c.data, c.end - 4);
    const z = body.indexOf(0);
    if (z < 0 || dec.decode(body.subarray(0, z)) !== key) continue;
    if (c.type === "tEXt") return dec.decode(body.subarray(z + 1));
    // iTXt：关键字\0 压缩标记 压缩方法 语言\0 翻译后的关键字\0 正文
    if (body[z + 1] !== 0) return null; // 不处理压缩的
    let q = body.indexOf(0, z + 3);
    if (q < 0) return null;
    q = body.indexOf(0, q + 1);
    if (q < 0) return null;
    return dec.decode(body.subarray(q + 1));
  }
  return null;
}

/** 写入（替换）关键字是 key 的 iTXt；不是 PNG 原样返回 */
export function writePngText(b: Uint8Array, key: string, text: string): Uint8Array {
  if (!isPng(b)) return b;
  const cs = chunks(b);
  const iend = cs.find((c) => c.type === "IEND");
  if (!iend) return b;
  const kept = cs.filter((c) => {
    if (c.type === "IEND") return false;
    if (c.type !== "iTXt" && c.type !== "tEXt") return true;
    const body = b.subarray(c.data, c.end - 4);
    const z = body.indexOf(0);
    return !(z >= 0 && dec.decode(body.subarray(0, z)) === key);
  });
  const k = enc.encode(key);
  const t = enc.encode(text);
  const data = new Uint8Array(k.length + 5 + t.length);
  data.set(k, 0);
  // 关键字后：\0、不压缩、方法 0、语言空\0、翻译关键字空\0
  data.set([0, 0, 0, 0, 0], k.length);
  data.set(t, k.length + 5);
  const chunk = new Uint8Array(12 + data.length);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, data.length);
  chunk.set(enc.encode("iTXt"), 4);
  chunk.set(data, 8);
  dv.setUint32(8 + data.length, crc32(chunk, 4, 8 + data.length));
  const parts: Uint8Array[] = [b.subarray(0, 8), ...kept.map((c) => b.subarray(c.start, c.end)), chunk, b.subarray(iend.start, iend.end)];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
