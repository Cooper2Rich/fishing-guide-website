/** No filename, MIME claim or browser dimensions participate in admission.
 * Parsing is linear in the bounded compressed file; images are never expanded. */
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
export type Photo = { bytes: Uint8Array; mime: 'image/png' | 'image/jpeg'; width: number; height: number; checksum: string };
function invalid(): never { throw new RangeError('Choose one complete JPEG or PNG, up to 8 MB and 20 megapixels.'); }
function dimensions(width: number, height: number) {
  if (!width || !height || width * height > 20_000_000) invalid();
  return { width, height };
}
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1; return c >>> 0; });
function crc(bytes: Uint8Array, start: number, end: number) { let c = 0xffffffff; for (let i = start; i < end; i++) c = crcTable[(c ^ bytes[i]!) & 255]! ^ c >>> 8; return (c ^ 0xffffffff) >>> 0; }
function png(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8; let size: { width: number; height: number } | undefined; let data = false; let dataEnded = false; let palette = false; let color = -1;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset); if (length > bytes.length - offset - 12) invalid();
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8)); const end = offset + length + 8;
    // Validate dimension/header integrity without rescanning compressed pixel
    // payloads in JS. The browser decoder validates IDAT; this bounded parser
    // validates signature, chunk framing, mandatory order and actual dimensions.
    if ((type === 'IHDR' || type === 'IEND') && crc(bytes, offset + 4, end) !== view.getUint32(end)) invalid();
    if (!size && type !== 'IHDR') invalid();
    if (type === 'IHDR') {
      if (size || length !== 13) invalid();
      size = dimensions(view.getUint32(offset + 8), view.getUint32(offset + 12));
      const depth = bytes[offset + 16]!; color = bytes[offset + 17]!;
      if (!(color === 0 ? [1,2,4,8,16] : color === 3 ? [1,2,4,8] : [2,4,6].includes(color) ? [8,16] : []).includes(depth)
        || bytes[offset + 18] !== 0 || bytes[offset + 19] !== 0 || bytes[offset + 20]! > 1) invalid();
    } else if (type === 'IDAT') { if (dataEnded || color === 3 && !palette || !length) invalid(); data = true; }
    else if (type === 'IEND') { if (length || !data || end + 4 !== bytes.length) invalid(); return size!; }
    else {
      if (data) dataEnded = true;
      if (type === 'PLTE') { if (data || palette || !length || length % 3 || length > 768) invalid(); palette = true; }
      // Normal textual/EXIF/ICC metadata is inert under the fixed image MIME.
      // Unknown critical chunks and animated PNGs are outside static photos.
      else if (!/^[a-z][A-Za-z]{3}$/.test(type) || ['acTL','fcTL','fdAT'].includes(type)) invalid();
    }
    offset = end + 4;
  }
  return invalid();
}
function jpeg(bytes: Uint8Array) {
  let offset = 2; let size: { width: number; height: number } | undefined; let scan = false; let quant = false; let huffman = false;
  while (offset < bytes.length) {
    if (bytes[offset++] !== 255) invalid();
    while (bytes[offset] === 255) offset++;
    const marker = bytes[offset++];
    if (marker === 0xd9) { if (!scan || !size || offset !== bytes.length) invalid(); return size; }
    if (!marker || marker === 0xd8 || marker >= 0xd0 && marker <= 0xd7 || offset + 2 > bytes.length) invalid();
    const length = bytes[offset]! * 256 + bytes[offset + 1]!; if (length < 2 || offset + length > bytes.length) invalid();
    if ([0xc0,0xc1,0xc2].includes(marker)) {
      if (size || length < 8 || bytes[offset + 2] !== 8) invalid();
      size = dimensions(bytes[offset + 5]! * 256 + bytes[offset + 6]!, bytes[offset + 3]! * 256 + bytes[offset + 4]!);
      const components = bytes[offset + 7]!; if (![1,3,4].includes(components) || length !== 8 + components * 3) invalid();
    } else if (marker === 0xdb) quant = true;
    else if (marker === 0xc4) huffman = true;
    else if (marker === 0xda) {
      if (!size || !quant || !huffman || length < 6 || length !== 6 + 2 * bytes[offset + 2]!) invalid();
      scan = true; offset += length;
      const start = offset;
      while (offset < bytes.length) {
        if (bytes[offset] !== 255) { const next = bytes.indexOf(255,offset); offset = next < 0 ? bytes.length : next; continue; }
        if (bytes[offset + 1] === 0 || bytes[offset + 1]! >= 0xd0 && bytes[offset + 1]! <= 0xd7) { offset += 2; continue; }
        break;
      }
      if (offset === start) invalid();
      continue;
    } else if (!(marker >= 0xe0 && marker <= 0xef || marker === 0xdd || marker === 0xfe)) invalid();
    offset += length;
  }
  return invalid();
}
export async function inspectPhoto(bytes: Uint8Array): Promise<Photo> {
  if (bytes.length < 24 || bytes.length > MAX_PHOTO_BYTES) invalid();
  const isPng = [137,80,78,71,13,10,26,10].every((b, i) => bytes[i] === b);
  const isJpeg = bytes[0] === 255 && bytes[1] === 216;
  if (!isPng && !isJpeg) invalid();
  const size = isPng ? png(bytes) : jpeg(bytes);
  const checksum = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))), b => b.toString(16).padStart(2,'0')).join('');
  return { bytes, ...size, mime: isPng ? 'image/png' : 'image/jpeg', checksum };
}

/** Bound bytes BEFORE multipart parsing and stop a stalled body after 10s.
 * At most one compressed copy plus the parser's copy; never decode 20MP pixels. */
export async function photoForm(request: Request, timeout = 10_000, maxParts = 16): Promise<{ fields: Record<string,string>; file?: Uint8Array }> {
  const type = request.headers.get('Content-Type') ?? '';
  if (!/^multipart\/form-data;\s*boundary=[\w'()+_,./:=?" -]{1,100}$/i.test(type)) throw new RangeError('Use the photo editor form.');
  const max = MAX_PHOTO_BYTES + 16_384;
  const length = request.headers.get('Content-Length');
  if (length && (!/^\d+$/.test(length) || Number(length) > max)) invalid();
  if (!request.body) invalid();
  const reader = request.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => { timer = setTimeout(() => { reject(new RangeError('Upload timed out. Select the photo and retry.')); void reader.cancel().catch(() => {}); }, timeout); });
  try {
    for (;;) { const result = await Promise.race([reader.read(), expired]); if (result.done) break; size += result.value.length; if (size > max) invalid(); chunks.push(result.value); }
  } finally { clearTimeout(timer); void reader.cancel().catch(() => {}); }
  const bytes = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  const form = await new Request('https://multipart.invalid', { method: 'POST', headers: { 'Content-Type': type }, body: bytes }).formData().catch(() => { throw new RangeError('The upload form was incomplete. Select the photo and retry.'); });
  const fields: Record<string,string> = {}; let file: Uint8Array | undefined; let fileParts = 0; let total = 0;
  for (const [key,value] of form) {
    if (++total > maxParts) invalid();
    if (typeof value === 'string') { if (Object.hasOwn(fields,key) || value.length > 2000) invalid(); fields[key] = value; }
    else { if (key !== 'photo' || ++fileParts > 1 || value.size > MAX_PHOTO_BYTES) invalid(); if (value.size) file = new Uint8Array(await value.arrayBuffer()); }
  }
  return { fields, ...(file ? { file } : {}) };
}
