import { LGS_ARCHIVE_KEY, persistArchiveJsonValues, readArchiveJsonValue } from './deviceArchiveStorage';
import {
  ExamArchiveState,
  ExamMeta,
  ParsedExamBundle,
  SUBJECT_LIST,
  SubjectKey,
  StudentExamRecord,
  StudentProfile,
} from '../types/exam';
import { buildStudentKey, normalizeClassName, normalizeTurkish } from './examLabels';
import { hasReportedLgsScore, isAttendedExamRecord } from './analytics';


export const EMPTY_ARCHIVE_STATE: ExamArchiveState = {
  exams: [],
  students: [],
};

/**
 * Simple Levenshtein edit distance to handle minor Turkish glyph drops across publishers
 * (e.g. "ALI AVCIO LU" vs "ALI AVCIOGLU").
 */
function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 3) return 99;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  return dp[b.length];
}

function normalizedStudentName(name: string): string {
  return normalizeTurkish(name).split(/\s+/).filter(Boolean).sort().join(' ');
}

function cleanStudentNo(numara: string | undefined): string {
  return (numara || '').replace(/\D/g, '').replace(/^0+/, '');
}

type StudentIdentity = Pick<StudentProfile, 'numara' | 'name' | 'sinif'>;

// A report may omit a surname or a middle name. Require at least two
// identical name tokens in order, as well as the same school number/class.
function nameAbbreviation(a: string, b: string): boolean {
  const words = (name: string) => normalizeTurkish(name).split(/\s+/).filter(Boolean);
  const [short, long] = [words(a), words(b)].sort((x,y) => x.length-y.length);
  if (short.length < 2 || short.length === long.length) return false;
  let next = 0;
  for (const word of long) if (word === short[next]) next += 1;
  return next === short.length;
}

export function findDuplicateStudentCards(archive: ExamArchiveState): { keep: StudentProfile; duplicate: StudentProfile }[] {
  const numbered = new Map<string, StudentProfile[]>();
  for (const student of archive.students) {
    const number = cleanStudentNo(student.numara);
    if (number) numbered.set(number,[...(numbered.get(number) ?? []),student]);
  }
  return [...numbered.values()].flatMap(group => {
    if (group.length !== 2) return [];
    const [a,b] = group;
    const room = normalizeClassName(a.sinif);
    if (!room || room.endsWith('-XX') || room === 'XX' || room !== normalizeClassName(b.sinif) ||
        !nameAbbreviation(a.name,b.name) || !a.exams.length || !b.exams.length) return [];
    const first = new Set(a.exams.map(r => r.examId));
    if (b.exams.some(r => first.has(r.examId))) return [];
    const age = (s: StudentProfile) => Math.min(...s.exams.map(r => r.examOrder));
    return [age(a) < age(b) || (age(a) === age(b) && a.name.length >= b.name.length)
      ? {keep:a,duplicate:b} : {keep:b,duplicate:a}];
  });
}

export function mergeDuplicateStudentCards(archive: ExamArchiveState, keepId: string, duplicateId: string): ExamArchiveState {
  const c = findDuplicateStudentCards(archive).find(x => x.keep.id === keepId && x.duplicate.id === duplicateId);
  if (!c) throw new Error('Öğrenci eşleşmesi artık doğrulanamıyor. Arşiv değiştirilmedi.');
  const student = {...c.keep, name: pickBetterName(c.keep.name,c.duplicate.name),
    exams:[...c.keep.exams,...c.duplicate.exams].sort((a,b) => a.examOrder-b.examOrder)};
  return {...archive, students: archive.students.filter(s => s.id !== duplicateId).map(s => s.id === keepId ? student : s)};
}

function findMatchingStudent<T extends StudentIdentity>(students: Iterable<T>, incoming: StudentIdentity, prioritizeNumber = false): T | undefined {
  const classroom = normalizeClassName(incoming.sinif);
  const name = normalizedStudentName(incoming.name);
  const number = cleanStudentNo(incoming.numara);
  const uniqueNumberCandidates: T[] = [];
  const numberedMatches: T[] = [];
  const nameMatches: T[] = [];

  for (const student of students) {
    const oldRoom = normalizeClassName(student.sinif);
    const existingNumber = cleanStudentNo(student.numara);
    const grade = classroom.match(/^\d+/)?.[0];
    const compatibleUnknown = (classroom.endsWith('-XX') || oldRoom.endsWith('-XX'))
      && !!grade && oldRoom.match(/^\d+/)?.[0] === grade;
    if (prioritizeNumber && number && number === existingNumber && (oldRoom === classroom || compatibleUnknown)) {
      if (grade) uniqueNumberCandidates.push(student);
    }
    if (oldRoom !== classroom) continue;
    const existingName = normalizedStudentName(student.name);
    if (number && existingNumber) {
      if (number === existingNumber && (name === existingName ||
          (name.length >= 6 && existingName.length >= 6 && editDistance(name, existingName) <= 2))) {
        numberedMatches.push(student);
      }
    } else if (name && name === existingName) {
      nameMatches.push(student);
    }
  }

  if (prioritizeNumber && uniqueNumberCandidates.length) {
    return uniqueNumberCandidates.length === 1 ? uniqueNumberCandidates[0] : undefined;
  }
  const matches = numberedMatches.length ? numberedMatches : nameMatches;
  return matches.length === 1 ? matches[0] : undefined;
}

function unusedStudentId(student: StudentIdentity, requestedId: string, used: { has(id: string): boolean }): string {
  const legacy = buildStudentKey(student.numara, student.name, student.sinif);
  const classroom = normalizeTurkish(normalizeClassName(student.sinif)).replace(/\s+/g, '_');
  const base = cleanStudentNo(student.numara) ? (legacy + '_' + classroom).slice(0, 120) : legacy;
  if (requestedId && /^[A-Za-z0-9_-]{1,128}$/.test(requestedId) && !used.has(requestedId)) return requestedId;
  if (!used.has(base)) return base;
  const prefix = base.slice(0, 112);
  let suffix = 2;
  while (used.has(prefix + '_' + suffix)) suffix++;
  return prefix + '_' + suffix;
}

function hasExamResult(record: StudentExamRecord): boolean {
  return record.lgsPuan > 0 || !!record.toplam?.dogru || !!record.toplam?.yanlis ||
    !!record.toplam?.net || Object.values(record.subjects ?? {}).some(score =>
      score.dogru > 0 || score.yanlis > 0 || !!score.net);
}

function scoreNameQuality(name: string): number {
  let score = name.trim().length;
  // Prefer properly accented Turkish characters over stripped ASCII
  const trChars = (name.match(/[ÇĞİÖŞÜçğıöşü]/g) || []).length;
  score += trChars * 3;
  // Penalize broken double spaces
  if (/\s{2,}/.test(name)) score -= 6;
  return score;
}

function pickBetterName(a: string, b: string): string {
  return scoreNameQuality(b) > scoreNameQuality(a) ? b.trim() : a.trim();
}

function pickBetterClass(a: string, b: string): string {
  const ca = normalizeClassName(a || '');
  const cb = normalizeClassName(b || '');
  const aUnknown = !ca || ca.endsWith('-XX') || ca === 'XX';
  const bUnknown = !cb || cb.endsWith('-XX') || cb === 'XX';
  if (aUnknown && !bUnknown) return cb;
  if (!aUnknown) return ca;
  return cb || '8-A';
}

function mergeStudentExamRecords(
  existingExams: StudentExamRecord[],
  incomingExams: StudentExamRecord[],
  validExamIds?: Set<string>
): StudentExamRecord[] {
  const byExamId = new Map<string, StudentExamRecord>();

  const addRecord = (rec: StudentExamRecord) => {
    if (!rec || (validExamIds && !validExamIds.has(rec.examId))) return;
    const targetId = rec.examId;

    const prev = byExamId.get(targetId);
    if (!prev) {
      byExamId.set(rec.examId, rec);
    } else {
      const prevRichness =
        (hasExamResult(prev) ? 10_000 : 0) + (isAttendedExamRecord(prev) ? 100_000 : 0) +
        (prev.kazanimlar?.length ?? 0) * 10 +
        (prev.dereceler?.okul ? 3 : 0) +
        (prev.dereceler?.genel ? 2 : 0) +
        (prev.lgsPuan > 0 ? 5 : 0);
      const recRichness =
        (hasExamResult(rec) ? 10_000 : 0) + (isAttendedExamRecord(rec) ? 100_000 : 0) +
        (rec.kazanimlar?.length ?? 0) * 10 +
        (rec.dereceler?.okul ? 3 : 0) +
        (rec.dereceler?.genel ? 2 : 0) +
        (rec.lgsPuan > 0 ? 5 : 0);

      const winner = recRichness >= prevRichness ? rec : prev;
      const loser = recRichness >= prevRichness ? prev : rec;
      byExamId.set(targetId, {
        ...winner,
        lgsPuan: hasReportedLgsScore(winner.lgsPuan) ? winner.lgsPuan : loser.lgsPuan,
        kazanimlar:
          (winner.kazanimlar?.length ?? 0) >= (loser.kazanimlar?.length ?? 0)
            ? winner.kazanimlar
            : loser.kazanimlar,
      });
    }
  };

  for (const ex of existingExams) addRecord(ex);
  for (const ex of incomingExams) addRecord(ex);

  return Array.from(byExamId.values()).sort((a, b) => {
    if (a.examOrder !== b.examOrder) return a.examOrder - b.examOrder;
    return a.examDate.localeCompare(b.examDate);
  });
}

/** Normalizes identified duplicates without using attendance to remove archived results. */
export function deduplicateArchiveState(state: ExamArchiveState): {
  state: ExamArchiveState;
  removedDuplicates: number;
} {
  // 1. Deduplicate ExamMeta list by id
  const examMetaMap = new Map<string, ExamMeta>();
  for (const ex of state.exams) {
    if (!examMetaMap.has(ex.id)) {
      examMetaMap.set(ex.id, { ...ex });
    }
  }

  const validExamIds = new Set(examMetaMap.keys());

  const mergedStudents = new Map<string, StudentProfile>();

  const studentsByIdentity = [...state.students].sort((a, b) =>
    Number(!!cleanStudentNo(b?.numara)) - Number(!!cleanStudentNo(a?.numara)));
  for (const student of studentsByIdentity) {
    if (!student?.name) continue;
    const incoming = { ...student, sinif: normalizeClassName(student.sinif || '8-A') };
    const matching = findMatchingStudent(mergedStudents.values(), incoming);
    if (matching) {
      mergedStudents.set(matching.id, {
        ...matching,
        name: pickBetterName(matching.name, incoming.name),
        numara: cleanStudentNo(matching.numara) || cleanStudentNo(incoming.numara) || '0',
        exams: mergeStudentExamRecords(matching.exams, incoming.exams || [], validExamIds),
      });
    } else {
      const id = unusedStudentId(incoming, incoming.id, mergedStudents);
      mergedStudents.set(id, {
        ...incoming,
        id,
        numara: cleanStudentNo(incoming.numara) || '0',
        exams: mergeStudentExamRecords([], incoming.exams || [], validExamIds),
      });
    }
  }
  const finalStudents = [...mergedStudents.values()];

  const removedDuplicates = Math.max(0, state.students.length - finalStudents.length);

  // Recalculate statistics from completed results while keeping every record in the archive.
  const examRecordsMap = new Map<string, StudentExamRecord[]>();
  for (const st of finalStudents) {
    for (const ex of st.exams) {
      if (!isAttendedExamRecord(ex)) continue;
      const arr = examRecordsMap.get(ex.examId);
      if (arr) {
        arr.push(ex);
      } else {
        examRecordsMap.set(ex.examId, [ex]);
      }
    }
  }

  const finalExams = Array.from(examMetaMap.values())
    .map((ex) => {
      const recs = examRecordsMap.get(ex.id) ?? [];
      if (recs.length === 0) {
        return { ...ex, studentCount: 0 };
      }
      const round2 = (n: number) => Math.round(n * 100) / 100;
      const avgLgs = round2(recs.reduce((acc, r) => acc + r.lgsPuan, 0) / recs.length);
      const avgNet = round2(recs.reduce((acc, r) => acc + r.toplam.net, 0) / recs.length);
      const subjectNets: Partial<Record<SubjectKey, number>> = {};
      for (const s of SUBJECT_LIST) {
        subjectNets[s.key] = round2(
          recs.reduce((acc, r) => acc + (r.subjects[s.key]?.net ?? 0), 0) / recs.length
        );
      }
      return {
        ...ex,
        studentCount: recs.length,
        schoolAvgLgs: removedDuplicates > 0 || ex.schoolAvgLgs === undefined ? avgLgs : ex.schoolAvgLgs,
        schoolAvgToplamNet:
          removedDuplicates > 0 || ex.schoolAvgToplamNet === undefined ? avgNet : ex.schoolAvgToplamNet,
        schoolSubjectNets:
          removedDuplicates > 0 || !ex.schoolSubjectNets ? subjectNets : ex.schoolSubjectNets,
      };
    })
    .sort((a, b) => a.examOrder - b.examOrder);

  return {
    state: {
      exams: finalExams,
      students: finalStudents,
    },
    removedDuplicates,
  };
}

export function loadArchiveState(): ExamArchiveState | null {
  try {
    const raw = readArchiveJsonValue(LGS_ARCHIVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ExamArchiveState;
    if (!parsed || !Array.isArray(parsed.exams) || !Array.isArray(parsed.students)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveArchiveState(state: ExamArchiveState): { ok: boolean; error?: string } {
  try {
    persistArchiveJsonValues([[LGS_ARCHIVE_KEY, JSON.stringify(state)]]);
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Tarayıcı depolama alanı doldu. JSON yedek indirip eski denemeleri temizleyebilirsiniz.',
    };
  }
}

export function clearArchiveState(): void {
  try {
    localStorage.removeItem(LGS_ARCHIVE_KEY);
  } catch {
    // ignore
  }
}

export function mergeExamBundle(
  prev: ExamArchiveState,
  bundle: ParsedExamBundle,
  targetExamId?: string
): { nextState: ExamArchiveState; matchedCount: number; newStudentsCount: number } {
  // Always start from a clean deduplicated baseline
  const baseline = deduplicateArchiveState(prev).state;
  const existingExams = [...baseline.exams];
  const nextOrder =
    existingExams.length > 0 ? Math.max(...existingExams.map((e) => e.examOrder)) + 1 : 1;

  const target = targetExamId ? existingExams.find(e => e.id === targetExamId) : undefined;
  if (targetExamId && !target) throw new Error('Seçilen deneme bulunamadı.');
  const examMeta = target ?? { ...bundle.examMeta, examOrder: nextOrder };

  const studentMap = new Map<string, StudentProfile>();

  for (const s of baseline.students) {
    studentMap.set(s.id, {
      ...s,
      sinif: normalizeClassName(s.sinif),
      exams: [...s.exams],
    });
  }

  let matchedCount = 0;
  let newStudentsCount = 0;

  for (const item of bundle.records) {
    const cleanSinif = normalizeClassName(item.sinif);
    const updatedRecord: StudentExamRecord = {
      ...item.record,
      examId: examMeta.id,
      examName: examMeta.name,
      examOrder: examMeta.examOrder,
    };

    const existing = findMatchingStudent(studentMap.values(), { ...item, sinif: cleanSinif }, true);
    if (existing) {
      matchedCount += 1;
      if ((!existing.numara || existing.numara === '0') && item.numara && item.numara !== '0') {
        existing.numara = item.numara;
      }
      existing.sinif = pickBetterClass(existing.sinif, cleanSinif);
      if (normalizedStudentName(existing.name) === normalizedStudentName(item.name)) {
        existing.name = pickBetterName(existing.name, item.name);
      }
      const old = existing.exams.find(e => e.examId === examMeta.id);
      existing.exams = existing.exams.filter(e => e.examId !== examMeta.id);
      if (old && target) {
        const preferred = isAttendedExamRecord(updatedRecord) || (!isAttendedExamRecord(old) && hasExamResult(updatedRecord))
          ? updatedRecord : old;
        existing.exams.push({ ...preferred,
          lgsPuan: hasReportedLgsScore(updatedRecord.lgsPuan) ? updatedRecord.lgsPuan : old.lgsPuan,
          kazanimlar: updatedRecord.kazanimlar.length ? updatedRecord.kazanimlar : old.kazanimlar });
      } else existing.exams.push(updatedRecord);
    } else {
      newStudentsCount += 1;
      const newId = unusedStudentId({ ...item, sinif: cleanSinif }, '', studentMap);
      const newProfile: StudentProfile = {
        id: newId,
        numara: item.numara || '0',
        name: item.name.replace(/\s+/g, ' ').trim(),
        sinif: cleanSinif,
        exams: [updatedRecord],
      };
      studentMap.set(newProfile.id, newProfile);
    }
  }

  const rawNextState: ExamArchiveState = {
    exams: target ? existingExams : [...existingExams, examMeta],
    students: Array.from(studentMap.values()),
  };

  const { state: nextState } = deduplicateArchiveState(rawNextState);

  return { nextState, matchedCount, newStudentsCount };
}

export function deleteExamFromState(prev: ExamArchiveState, examId: string): ExamArchiveState {
  const exams = prev.exams.filter((e) => e.id !== examId);
  const students = prev.students
    .map((s) => ({
      ...s,
      exams: s.exams.filter((ex) => ex.examId !== examId),
    }))
    .filter((s) => s.exams.length > 0);
  return { exams, students };
}

export function renameExamInState(
  prev: ExamArchiveState,
  examId: string,
  newName: string
): ExamArchiveState {
  const trimmed = newName.trim();
  if (!trimmed) return prev;
  return {
    exams: prev.exams.map((e) => (e.id === examId ? { ...e, name: trimmed } : e)),
    students: prev.students.map((s) => ({
      ...s,
      exams: s.exams.map((ex) => (ex.examId === examId ? { ...ex, examName: trimmed } : ex)),
    })),
  };
}

export function addManualExamToStudent(
  prev: ExamArchiveState,
  studentId: string,
  newRecord: StudentExamRecord
): ExamArchiveState {
  const examExists = prev.exams.some((e) => e.id === newRecord.examId);
  const exams = examExists
    ? prev.exams
    : [
        ...prev.exams,
        {
          id: newRecord.examId,
          name: newRecord.examName,
          fileName: 'Manuel Giriş',
          schoolName: prev.exams[0]?.schoolName || '8. Sınıf LGS Okul Arşivi',
          location: prev.exams[0]?.location || '',
          examDate: newRecord.examDate,
          uploadedAt: newRecord.uploadedAt,
          examOrder: newRecord.examOrder,
          studentCount: 1,
          schoolAvgLgs: newRecord.lgsPuan,
          schoolAvgToplamNet: newRecord.toplam.net,
        },
      ];

  const students = prev.students.map((s) =>
    s.id === studentId ? { ...s, exams: [...s.exams, newRecord] } : s
  );
  return { exams, students };
}
