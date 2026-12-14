import type { ExamArchiveState, ParsedExamBundle, StudentExamRecord } from '../types/exam';
import { examParticipation } from './analytics';
import { normalizeClassName, normalizeTurkish } from './examLabels';

const verbal = ['turkce', 'tarih', 'din', 'ingilizce'] as const;
const numerical = ['matematik', 'fen'] as const;
const numberKey = (v: string) => /^\d+$/.test(v.trim()) ? v.trim().replace(/^0+/, '') : '';

export function combineComplementarySessions(first: StudentExamRecord, second: StudentExamRecord): StudentExamRecord | null {
  if (first.examId !== second.examId) return null;
  const kind = examParticipation(first);
  const other = examParticipation(second);
  if (!((kind === 'verbal' && other === 'numerical') || (kind === 'numerical' && other === 'verbal'))) return null;
  const [v, n] = kind === 'verbal' ? [first, second] : [second, first];
  const subjects = { ...v.subjects, matematik: n.subjects.matematik, fen: n.subjects.fen };
  const parts = Object.values(subjects);
  const soru = parts.reduce((sum, s) => sum + s.soru, 0);
  const dogru = parts.reduce((sum, s) => sum + s.dogru, 0);
  const yanlis = parts.reduce((sum, s) => sum + s.yanlis, 0);
  const bos = parts.reduce((sum, s) => sum + s.bos, 0);
  const net = Math.round(parts.reduce((sum, s) => sum + s.net, 0) * 100) / 100;
  return {
    ...first, lgsPuan: 0, dereceler: {}, subjects,
    toplam: { soru, dogru, yanlis, bos, net, basariYuzdesi: soru ? Math.round(net * 100 / soru) : 0 },
    kazanimlar: [
      ...v.kazanimlar.filter(k => verbal.some(s => s === k.subject)),
      ...n.kazanimlar.filter(k => numerical.some(s => s === k.subject)),
    ],
  };
}

type Row = ParsedExamBundle['records'][number];

/** Safe automatic case: exactly one row per session, same real number and class. */
export function combineNumberedPdfSessions(rows: Row[]): Row[] {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const number = numberKey(row.numara);
    const room = normalizeClassName(row.sinif);
    if (!number || !room || room.endsWith('-XX') || room === 'XX') continue;
    const key = JSON.stringify([row.record.examId, room, number]);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const replacements = new Map<Row, Row | null>();
  for (const pair of groups.values()) {
    if (pair.length !== 2) continue;
    const [a,b] = pair;
    const record = combineComplementarySessions(a.record,b.record);
    if (!record) continue;
    const identity = normalizeTurkish(a.name).length >= normalizeTurkish(b.name).length ? a : b;
    replacements.set(a,{ ...identity, record });
    replacements.set(b,null);
  }
  return rows.flatMap(row => replacements.has(row) ? replacements.get(row) ?? [] : [row]);
}

/** Only suggest a different-number pair when the same name/class and older results establish one identity. */
export function findSessionNumberCorrections(archive: ExamArchiveState) {
  const groups = new Map<string, { student: ExamArchiveState['students'][number]; record: StudentExamRecord }[]>();
  for (const student of archive.students) {
    const name = student.name.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleUpperCase('tr-TR');
    const room = normalizeClassName(student.sinif);
    if (!name || !room || room.endsWith('-XX') || !numberKey(student.numara)) continue;
    for (const record of student.exams) {
      const key = JSON.stringify([record.examId, room, name]);
      groups.set(key, [...(groups.get(key) ?? []), { student, record }]);
    }
  }
  return [...groups.values()].flatMap(rows => {
    if (rows.length !== 2) return [];
    const [a,b] = rows;
    if (a.student.id === b.student.id || numberKey(a.student.numara) === numberKey(b.student.numara) ||
        !combineComplementarySessions(a.record,b.record)) return [];
    const [aOld,bOld] = [a,b].map(x => x.student.exams.filter(r => r.examId !== x.record.examId));
    const describe = (keep: typeof a, source: typeof a, past: StudentExamRecord[], verified: boolean) =>
      ({ examId: keep.record.examId, examName: keep.record.examName, keep: keep.student, source: source.student,
         previousExams: past.map(r => r.examName), verified });
    if (!!aOld.length === !!bOld.length) return [describe(a,b,aOld,false), describe(b,a,bOld,false)];
    return aOld.length ? [describe(a,b,aOld,true)] : [describe(b,a,bOld,true)];
  });
}

export function applySessionNumberCorrection(archive: ExamArchiveState, examId: string, keepId: string, sourceId: string): ExamArchiveState {
  const allowed = findSessionNumberCorrections(archive).find(x => x.examId === examId && x.keep.id === keepId && x.source.id === sourceId);
  if (!allowed) throw new Error('Oturum eşleşmesi değişti; arşiv olduğu gibi bırakıldı.');
  const left = allowed.keep.exams.find(r => r.examId === examId)!;
  const right = allowed.source.exams.find(r => r.examId === examId)!;
  const combined = combineComplementarySessions(left,right)!;
  return { ...archive, students: archive.students.flatMap(s => {
    if (s.id === keepId) return [{...s, exams: s.exams.map(r => r.examId === examId ? combined : r)}];
    if (s.id !== sourceId) return [s];
    const exams = s.exams.filter(r => r.examId !== examId);
    return exams.length ? [{...s, exams}] : [];
  }) };
}
