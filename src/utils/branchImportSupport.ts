import type { KazanimResult } from '../types/exam';
import { normalizeTurkish } from './examLabels';
export async function resultFileId(buffer: ArrayBuffer, prefix = 'exam') {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  return `${prefix}_${Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')}`;
}

export async function withUploadLock<T>(archive: 'full' | 'branch', update: () => T): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request(`deneme-analiz-${archive}-upload`, update);
  }
  return update();
}

export function mergeTopicResults(previous: KazanimResult[], incoming: KazanimResult[]): KazanimResult[] {
  const topicKey = ({ subject, text }: KazanimResult) => `${subject}:${normalizeTurkish(text)}`;
  const topics = new Map(previous.map((row) => [topicKey(row), row]));
  let changed = false;
  for (const row of incoming) {
    const key = topicKey(row);
    const existing = topics.get(key);
    if (existing && (existing.soru !== row.soru || existing.dogru !== row.dogru ||
      existing.yanlis !== row.yanlis || existing.bos !== row.bos ||
      existing.basariYuzdesi !== row.basariYuzdesi)) {
      throw new Error('Aynı öğrenci ve konu için farklı sonuçlar bulundu.');
    }
    if (!existing) {
      topics.set(key, row);
      changed = true;
    }
  }
  return changed ? [...topics.values()] : previous;
}

