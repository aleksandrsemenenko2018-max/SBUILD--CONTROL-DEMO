export const maxEstimateFileBytes = 2 * 1024 * 1024;
const maxEntryBytes = 2 * 1024 * 1024;
const maxSelectedBytes = 6 * 1024 * 1024;
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value >>> 0;
});

function verifiedText(bytes, expected, decoder) {
  let crc = 0xffffffff;
  for (const value of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ value) & 0xff];
  if (((crc ^ 0xffffffff) >>> 0) !== expected) throw new Error('Не вдалося перевірити цілісність XLSX.');
  return decoder.decode(bytes);
}

export function openEstimateZip(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 22 || bytes.length > maxEstimateFileBytes) {
    throw new Error('Оберіть XLSX до 2 МБ.');
  }
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = offset => data.getUint16(offset, true);
  const u32 = offset => data.getUint32(offset, true);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let end = bytes.length - 22;
  for (; end >= Math.max(0, bytes.length - 65557); end--) {
    if (u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length) break;
  }
  const invalid = () => new Error('Некоректна або непідтримувана структура XLSX.');
  if (end < Math.max(0, bytes.length - 65557) || u16(end + 4) || u16(end + 6)) throw invalid();
  const count = u16(end + 10);
  const start = u32(end + 16);
  if (count !== u16(end + 8) || count > 128 || start + u32(end + 12) !== end) throw invalid();

  const entries = new Map();
  let offset = start;
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || u32(offset) !== 0x02014b50) throw invalid();
    const nameEnd = offset + 46 + u16(offset + 28);
    const next = nameEnd + u16(offset + 30) + u16(offset + 32);
    if (next > end || u16(offset + 34)) throw invalid();
    const name = decoder.decode(bytes.subarray(offset + 46, nameEnd));
    if (entries.has(name)) throw invalid();
    entries.set(name, {
      method: u16(offset + 10), flags: u16(offset + 8), crc: u32(offset + 16),
      packed: u32(offset + 20), size: u32(offset + 24), local: u32(offset + 42)
    });
    offset = next;
  }
  if (offset !== end) throw invalid();

  let selectedBytes = 0;
  return async function read(name) {
    const entry = entries.get(name);
    if (!entry) return null;
    const { method, flags, crc, packed, size, local } = entry;
    if (![0, 8].includes(method) || flags & 1 || size > maxEntryBytes || selectedBytes + size > maxSelectedBytes ||
        local + 30 > start || u32(local) !== 0x04034b50 || u16(local + 8) !== method || u16(local + 6) !== flags) {
      throw invalid();
    }
    const nameEnd = local + 30 + u16(local + 26);
    const firstByte = nameEnd + u16(local + 28);
    if (firstByte + packed > start || decoder.decode(bytes.subarray(local + 30, nameEnd)) !== name) throw invalid();
    const contents = bytes.subarray(firstByte, firstByte + packed);
    selectedBytes += size;
    if (method === 0) {
      if (contents.length !== size) throw invalid();
      return verifiedText(contents, crc, decoder);
    }

    let reader, inflated;
    try {
      reader = new Blob([contents]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      inflated = new Uint8Array(size);
      let used = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (used + value.length > size) throw invalid();
        inflated.set(value, used);
        used += value.length;
      }
      if (used !== size) throw invalid();
    } catch {
      throw new Error('Не вдалося розпакувати XLSX у цьому браузері.');
    } finally {
      await reader?.cancel().catch(() => {});
    }
    return verifiedText(inflated, crc, decoder);
  };
}
