// Minimal ID3v2 / ID3v1 tag reader plus first-MPEG-frame header sniffing.
// Returns { title, artist, album, sampleRate, channels } (any may be missing).

const synch = (b, o) => (b[o] << 21) | (b[o + 1] << 14) | (b[o + 2] << 7) | b[o + 3];
const int32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

function decodeText(data) {
  if (!data.length) return '';
  const enc = data[0];
  let bytes = data.subarray(1);
  let label = 'windows-1252';
  if (enc === 1) {
    label = 'utf-16le';
    if (bytes[0] === 0xfe && bytes[1] === 0xff) label = 'utf-16be';
  } else if (enc === 2) label = 'utf-16be';
  else if (enc === 3) label = 'utf-8';
  let s;
  try { s = new TextDecoder(label).decode(bytes); } catch { s = ''; }
  return s.replace(/\uFEFF/g, '').replace(/\0+$/g, '').split('\0')[0].trim();
}

function parseV2(buf, ver, flags, out) {
  let p = 0;
  if (flags & 0x40 && buf.length > 4) p = ver === 4 ? synch(buf, 0) : int32(buf, 0) + 4; // extended header
  const idLen = ver === 2 ? 3 : 4;
  const hdr = ver === 2 ? 6 : 10;
  while (p + hdr <= buf.length) {
    if (buf[p] === 0) break;
    let id = '';
    for (let i = 0; i < idLen; i++) id += String.fromCharCode(buf[p + i]);
    const size = ver === 2 ? (buf[p + 3] << 16) | (buf[p + 4] << 8) | buf[p + 5]
      : ver === 4 ? synch(buf, p + 4) : int32(buf, p + 4);
    if (size <= 0 || p + hdr + size > buf.length) break;
    const data = buf.subarray(p + hdr, p + hdr + size);
    if (id === 'TIT2' || id === 'TT2') out.title = decodeText(data);
    else if (id === 'TPE1' || id === 'TP1') out.artist = decodeText(data);
    else if (id === 'TALB' || id === 'TAL') out.album = decodeText(data);
    p += hdr + size;
  }
}

const SR = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

function sniffFrame(bytes, out) {
  for (let i = 0; i + 4 < bytes.length; i++) {
    if (bytes[i] !== 0xff || (bytes[i + 1] & 0xe0) !== 0xe0) continue;
    const ver = (bytes[i + 1] >> 3) & 3;
    const layer = (bytes[i + 1] >> 1) & 3;
    const sri = (bytes[i + 2] >> 2) & 3;
    if (ver === 1 || layer === 0 || sri === 3) continue;
    out.sampleRate = SR[ver][sri];
    out.channels = ((bytes[i + 3] >> 6) & 3) === 3 ? 1 : 2;
    return;
  }
}

export async function readTags(file) {
  const out = {};
  try {
    const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
    let audioStart = 0;
    if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) {
      const size = synch(head, 6);
      audioStart = 10 + size;
      const buf = new Uint8Array(await file.slice(10, 10 + Math.min(size, 3_000_000)).arrayBuffer());
      parseV2(buf, head[3], head[5], out);
    }
    if (/\.mp3$/i.test(file.name) || file.type === 'audio/mpeg') {
      const bytes = new Uint8Array(await file.slice(audioStart, audioStart + 8192).arrayBuffer());
      sniffFrame(bytes, out);
    }
    if (!out.title && file.size > 128) {
      const t = new Uint8Array(await file.slice(file.size - 128).arrayBuffer());
      if (t[0] === 0x54 && t[1] === 0x41 && t[2] === 0x47) {
        const rd = (a, b) => new TextDecoder('windows-1252').decode(t.subarray(a, b)).replace(/\0.*$/s, '').trim();
        out.title = rd(3, 33);
        out.artist = out.artist || rd(33, 63);
        out.album = out.album || rd(63, 93);
      }
    }
  } catch { /* unreadable tags are not fatal */ }
  return out;
}
