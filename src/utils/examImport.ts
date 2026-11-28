import { SUBJECT_LIST, type ExamArchiveState, type ExamRanks, type KazanimResult, type ParsedExamBundle, type StudentExamRecord } from '../types/exam';
import { sameResultScores } from './analytics';
import { expandAbbreviatedName, normalizeClassName, normalizeTurkish } from './examLabels';
import { deduplicateArchiveState, mergeExamBundle } from './storage';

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

interface ResultIdentity {
  name: string;
  sinif: string;
  numara: string;
  dereceler: ExamRanks;
}

const validNumber = (value: string) => (value || '').replace(/\D/g, '').replace(/^0+/, '');
const nameWords = (name: string) => normalizeTurkish(name).split(' ').sort().join(' ');
const unknownClass = (classroom: string) => !classroom || /(?:^|-)XX$/.test(classroom);

export function matchResult<T extends ResultIdentity>(
  incoming: ResultIdentity, candidates: readonly T[], scoresMatch?: (candidate: T) => boolean,
): T | undefined {
  const studentNo = validNumber(incoming.numara);
  const classroom = incoming.sinif ? normalizeClassName(incoming.sinif) : '';
  const name = nameWords(incoming.name);
  const matching = candidates.filter((candidate) => {
    const otherClass = candidate.sinif ? normalizeClassName(candidate.sinif) : '';
    const otherNo = validNumber(candidate.numara);
    const sameNumber = Boolean(studentNo && studentNo === otherNo);
    const sameName = name === nameWords(candidate.name);
    const sameClass = classroom === otherClass && !unknownClass(classroom);
    const compatibleName = sameName || ((sameNumber || (sameClass && scoresMatch?.(candidate))) &&
      (expandAbbreviatedName(incoming.name, candidate.name) || expandAbbreviatedName(candidate.name, incoming.name)));
    return compatibleName && (!studentNo || !otherNo || sameNumber) &&
      (classroom === otherClass || unknownClass(classroom) || unknownClass(otherClass));
  });
  const rank = incoming.dereceler.okul;
  const ranked = rank ? matching.filter((row) => row.dereceler.okul === rank) : [];
  const compatible = ranked.length ? ranked : matching.filter((candidate) => {
    const otherRank = candidate.dereceler.okul;
    const sameNumber = studentNo && studentNo === validNumber(candidate.numara);
    return sameNumber || !rank || !otherRank || Boolean(scoresMatch?.(candidate));
  });
  if (compatible.length > 1 && scoresMatch) {
    const matchingScores = compatible.filter(scoresMatch);
    if (matchingScores.length === 1) return matchingScores[0];
  }
  if (compatible.length > 1) throw new Error('Bir öğrenci için birden fazla eşleşme bulundu. Okul numaralarını ve sıraları kontrol edin.');
  return compatible[0];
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

function enrichResult(previous: StudentExamRecord, incoming: StudentExamRecord): StudentExamRecord {
  const keepValues = <T extends object>(old: T, next: T): T =>
    ({ ...old, ...Object.fromEntries(Object.entries(next).filter(([key, value]) =>
      value !== undefined && old[key as keyof T] === undefined)) }) as T;
  const dereceler = keepValues(previous.dereceler, incoming.dereceler);
  for (const key of ['sinif', 'okul', 'ilce', 'il', 'genel'] as const) {
    if (!previous.katilimlar?.[key] && incoming.katilimlar?.[key] && incoming.dereceler[key]) {
      dereceler[key] = incoming.dereceler[key];
    }
  }
  const subjects = { ...previous.subjects };
  for (const { key } of SUBJECT_LIST) subjects[key] = keepValues(previous.subjects[key], incoming.subjects[key]);
  return {
    ...previous,
    lgsPuan: previous.lgsPuan || incoming.lgsPuan,
    okulOrtPuan: previous.okulOrtPuan ?? incoming.okulOrtPuan,
    genelOrtPuan: previous.genelOrtPuan ?? incoming.genelOrtPuan,
    dereceler,
    katilimlar: previous.katilimlar && incoming.katilimlar
      ? keepValues(previous.katilimlar, incoming.katilimlar)
      : previous.katilimlar ?? incoming.katilimlar,
    subjects,
    toplam: keepValues(previous.toplam, incoming.toplam),
    kazanimlar: mergeTopicResults(previous.kazanimlar, incoming.kazanimlar),
  };
}

export function importExamBundle(current: ExamArchiveState, bundle: ParsedExamBundle) {
  const incoming = bundle.examMeta;
  if (bundle.warnings?.length) throw new Error(`${incoming.fileName}: ${bundle.warnings.join(' ')} Arşiv değiştirilmedi.`);
  if (!bundle.records.length) throw new Error('Aktarılabilecek öğrenci sonucu yok.');

  const school = normalizeTurkish(incoming.schoolName);
  const compatibleSchool = (name: string) => {
    const other = normalizeTurkish(name);
    return !school || !other || school === other || school.includes(other) || other.includes(school) ||
      /OKUL ARSIVI/.test(school) || /OKUL ARSIVI/.test(other);
  };
  const exact = current.exams.find((exam) => exam.id === incoming.id);
  const candidates = exact ? [exact] : current.exams.filter((exam) =>
    !exam.isSample && normalizeTurkish(exam.name) === normalizeTurkish(incoming.name) &&
    exam.examDate === incoming.examDate && compatibleSchool(exam.schoolName));
  const recordsForExam = (examId: string) => current.students.flatMap((student) => {
    const record = student.exams.find((row) => row.examId === examId);
    return record ? [{ ...student, record, dereceler: record.dereceler }] : [];
  });
  let verifiedByRoster = false;
  if (!candidates.length) {
    for (const exam of current.exams) {
      if (exam.isSample || !compatibleSchool(exam.schoolName)) continue;
      const rows = recordsForExam(exam.id);
      const comparable = Math.min(rows.length, bundle.records.length);
      const sameFileName = exam.fileName === incoming.fileName;
      if (!comparable || (comparable < 3 && !(sameFileName && rows.length === bundle.records.length))) continue;
      const confirmed = new Set<string>();
      for (const item of bundle.records) {
        const sameScores = (row: typeof rows[number]) => sameResultScores(row.record, item.record);
        // Only compare fully matching scores when identifying a source across names or dates.
        const matching = rows.filter(sameScores);
        try {
          const previous = matchResult({ ...item, dereceler: item.record.dereceler }, matching, sameScores);
          if (previous) confirmed.add(previous.id);
        } catch {
          // Ambiguous rows cannot be used to establish exam identity.
        }
      }
      if (confirmed.size === comparable) candidates.push(exam);
    }
    verifiedByRoster = candidates.length === 1;
  }
  if (candidates.length > 1) throw new Error('Arşivde bu sınava uyan birden fazla deneme var. Güncellenecek kaydı Deneme Arşivi’nde seçin.');
  const existing = candidates[0];
  if (!existing) {
    const result = mergeExamBundle(current, bundle);
    const saved = result.nextState.exams.find((exam) => exam.id === incoming.id);
    if (saved?.studentCount !== bundle.records.length) {
      throw new Error(`Dosyada ${bundle.records.length} öğrenci sonucu okundu, ${saved?.studentCount ?? 0} sonuç doğrulanabildi. Arşiv değiştirilmedi.`);
    }
    return { state: result.nextState, id: incoming.id, status: 'added' as const, count: saved.studentCount };
  }

  const existingRows = recordsForExam(existing.id);
  const unmatched: ParsedExamBundle['records'] = [];
  const changes = new Map<string, { record: StudentExamRecord; name: string; numara: string }>();
  const matched = new Set<string>();
  for (const item of bundle.records) {
    const previous = matchResult({ ...item, dereceler: item.record.dereceler }, existingRows, (row) => sameResultScores(row.record, item.record));
    if (!previous) {
      unmatched.push(item);
      continue;
    }
    if (matched.has(previous.id)) throw new Error('Dosyadaki birden fazla öğrenci satırı aynı arşiv kaydıyla eşleşti.');
    if (!sameResultScores(previous.record, item.record)) {
      throw new Error('Dosya arşivdeki denemeye benziyor ancak puan veya ders sonuçları farklı. Kayıtlar değiştirilmedi.');
    }
    matched.add(previous.id);
    const record = enrichResult(previous.record, item.record);
    const name = expandAbbreviatedName(previous.name, item.name) ?? previous.name;
    const numara = validNumber(previous.numara) || validNumber(item.numara) || '0';
    if (name !== previous.name || numara !== previous.numara || JSON.stringify(record) !== JSON.stringify(previous.record)) {
      changes.set(previous.id, { record, name, numara });
    }
  }
  if (!matched.size || (!verifiedByRoster && existing.examDate !== incoming.examDate && unmatched.length)) {
    throw new Error('Arşivdeki denemenin aynı sınav olduğu doğrulanamadı. Dosya eklenmedi.');
  }
  if (!changes.size && !unmatched.length) return { state: current, id: existing.id, status: 'duplicate' as const, count: 0 };

  let next = {
    ...current,
    students: current.students.map((student) => {
      const updated = changes.get(student.id);
      return updated ? {
        ...student, name: updated.name, numara: updated.numara,
        exams: student.exams.map((row) => row.examId === existing.id ? updated.record : row),
      } : student;
    }),
  };
  if (unmatched.length) {
    next = mergeExamBundle(next, { ...bundle, examMeta: existing, records: unmatched }, existing.examOrder).nextState;
    if (next.exams.find((exam) => exam.id === existing.id)?.studentCount !== existingRows.length + unmatched.length) {
      throw new Error('Yeni öğrenci satırlarının ayrı kayıtlar olduğu doğrulanamadı. Kayıtlar değiştirilmedi.');
    }
  } else {
    next = deduplicateArchiveState(next).state;
  }
  return { state: next, id: existing.id, status: 'updated' as const, count: changes.size + unmatched.length };
}
