import pako from 'pako';

export const LGS_ARCHIVE_KEY = 'lgs_deneme_arsivi_v1';
export const LOWER_ARCHIVES_KEY = 'deneme-analiz:lower-grades:v1';
export const BRANCH_ARCHIVE_KEY = 'deneme-analiz:branch-exams:v1';
const GZIP = 'deneme:gzip:v1:';

export function readArchiveJsonValue(key: string): string | null {
  const raw = localStorage.getItem(key);
  if (!raw?.startsWith(GZIP)) return raw;
  const bytes = Uint8Array.from(atob(raw.slice(GZIP.length)), c => c.charCodeAt(0));
  return pako.ungzip(bytes, { to: 'string' });
}

function pack(value: string) {
  if (value.length < 1024) return value;
  const bytes = pako.gzip(value, { level: 3 });
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  const encoded = GZIP + btoa(binary);
  return encoded.length < value.length ? encoded : value;
}

/** Write space-saving replacements first. If any write fails, undo successful
 * changes in reverse order, so existing archives remain available. */
export function persistArchiveJsonValues(entries: [string, string][]) {
  const plan = entries.map(([key, value]) => ({
    key, previous: localStorage.getItem(key), next: pack(value),
  })).filter(row => row.previous !== row.next);
  const delta = (row: typeof plan[number]) => row.next.length - (row.previous?.length ?? -row.key.length);
  plan.sort((a, b) => delta(a) - delta(b));
  const committed: typeof plan = [];
  try {
    for (const row of plan) {
      localStorage.setItem(row.key, row.next);
      committed.push(row);
    }
  } catch (error) {
    for (const { key, previous } of committed.reverse()) {
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    }
    throw error;
  }
}
