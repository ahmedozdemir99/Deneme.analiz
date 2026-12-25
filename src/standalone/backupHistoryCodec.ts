import pako from 'pako';

/**
 * The rolling history can use gzip without changing the active archive or Firestore rules.
 * Legacy uncompressed history is still read as-is. Files downloaded to a device stay plain JSON.
 */
const GZIP_PREFIX = 'deneme-history-gzip-v1:';
const MAX_HISTORY_RAW_BYTES = 64 * 1024 * 1024;

function asBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(binary);
}

export async function encodeBackupHistory(json: string): Promise<string> {
  if (typeof CompressionStream === 'undefined' || typeof DecompressionStream === 'undefined') return json;
  const bytes = new TextEncoder().encode(json);
  if (bytes.byteLength > MAX_HISTORY_RAW_BYTES) throw new Error('Önceki arşiv boyut sınırını aşıyor. Bulut değiştirilmedi; JSON yedeğinizi saklayın.');
  const encoded = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  const result = GZIP_PREFIX + asBase64(new Uint8Array(await new Response(encoded).arrayBuffer()));
  return result.length < bytes.byteLength ? result : json;
}

export async function decodeBackupHistory(payload: string): Promise<string> {
  if (!payload.startsWith(GZIP_PREFIX)) return payload;
  try {
    const b64 = payload.slice(GZIP_PREFIX.length);
    const bytes = Uint8Array.from(atob(b64), char => char.charCodeAt(0));
    // Older phones have no DecompressionStream; a backup made on a newer one must still open there.
    if (typeof DecompressionStream === 'undefined') {
      // The gzip trailer holds the uncompressed size, so check the budget before inflating.
      const size = new DataView(bytes.buffer).getUint32(bytes.length - 4, true);
      if (size > MAX_HISTORY_RAW_BYTES) throw new Error('history budget');
      return new TextDecoder('utf-8', { fatal: true }).decode(pako.ungzip(bytes, {}) as unknown as Uint8Array);
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const reader = stream.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const parts: string[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_HISTORY_RAW_BYTES) throw new Error('history budget');
        parts.push(decoder.decode(value, { stream: true }));
      }
      parts.push(decoder.decode());
      return parts.join('');
    } finally {
      await reader.cancel().catch(() => {});
    }
  } catch {
    throw new Error('Sıkıştırılmış bulut yedeği doğrulanamadı. Yerel kayıtlar değiştirilmedi.');
  }
}
