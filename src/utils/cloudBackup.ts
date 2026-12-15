import { decodeBackupHistory, encodeBackupHistory } from '../standalone/backupHistoryCodec';
import { LOWER_GRADES, gradeChunks, gradesFromChunks, mergeGradeScopes, validateLowerGrades } from '../standalone/lowerGradeArchives';
import { boundedCloudReads } from './boundedCloudReads';
import { hasReportedLgsScore } from './analytics';
import type { BranchExam } from './branchHistory';
import { readBranchExams, readBranchBackup, mergeBranchBackup, updateBranchExams } from './branchArchive';
import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  query,
  serverTimestamp,
  runTransaction,
  Timestamp,
  where,
  type Firestore,
} from 'firebase/firestore';
import { db, sharedDb, auth, handleFirestoreError, OperationType } from '../firebase';
import {
  ExamArchiveState,
  ExamMeta,
  SUBJECT_LIST,
  SubjectKey,
  StudentExamRecord,
  StudentProfile,
} from '../types/exam';
import { deduplicateArchiveState } from './storage';

// Blueprint maxLength & volumetric constants (synchronized with firebase-blueprint.json & firestore.rules)
const MAX_ID_LEN = 128;
const MAX_DISPLAY_NAME_LEN = 120;
const MAX_EXAM_NAME_LEN = 200;
const MAX_FILE_NAME_LEN = 260;
const MAX_SCHOOL_NAME_LEN = 200;
const MAX_LOCATION_LEN = 200;
const MAX_EXAM_DATE_LEN = 40;
const MAX_UPLOADED_AT_LEN = 64;
const MAX_NUMARA_LEN = 40;
const MAX_STUDENT_NAME_LEN = 160;
const MAX_SINIF_LEN = 40;
const MAX_EXAMS_PER_STUDENT = 100;
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const MAX_TRANSACTION_DOCS = 100;

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val.trim() : fallback;
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function finiteNumber(val: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : fallback;
  return Math.max(min, Math.min(max, n));
}

function simpleHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/**
 * Guarantees every Firestore document ID strictly matches ^[a-zA-Z0-9_\-]+$ and <= 128 chars.
 */
export function sanitizeFirestoreId(rawId: string, prefix = 'rec'): string {
  const cleaned = (rawId || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (cleaned.length >= 1 && cleaned.length <= MAX_ID_LEN && VALID_ID_REGEX.test(cleaned)) {
    return cleaned;
  }

  const suffix = simpleHash(rawId || `${prefix}_${Date.now()}`);
  const base = cleaned.slice(0, MAX_ID_LEN - prefix.length - suffix.length - 2);
  const candidate = base ? `${prefix}_${base}_${suffix}` : `${prefix}_${suffix}`;
  return candidate.slice(0, MAX_ID_LEN);
}

/**
 * Recursively removes `undefined` properties and non-finite numbers so Firestore never rejects writes.
 */
function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (typeof value === 'number') {
    return (Number.isFinite(value) ? value : 0) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function sanitizeSubjectNetMap(
  raw?: Partial<Record<SubjectKey, number>>
): Partial<Record<SubjectKey, number>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Partial<Record<SubjectKey, number>> = {};
  let hasAny = false;
  for (const s of SUBJECT_LIST) {
    const val = raw[s.key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      out[s.key] = Math.round(val * 100) / 100;
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

function buildSanitizedExamFields(exam: ExamMeta): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    name: clampString(exam.name, MAX_EXAM_NAME_LEN, 'Deneme Sınavı') || 'Deneme Sınavı',
    fileName: clampString(exam.fileName, MAX_FILE_NAME_LEN, 'deneme.pdf') || 'deneme.pdf',
    schoolName: clampString(exam.schoolName, MAX_SCHOOL_NAME_LEN, ''),
    location: clampString(exam.location, MAX_LOCATION_LEN, ''),
    examDate: clampString(exam.examDate, MAX_EXAM_DATE_LEN, ''),
    uploadedAt: clampString(exam.uploadedAt, MAX_UPLOADED_AT_LEN, new Date().toISOString()),
    examOrder: finiteNumber(exam.examOrder, 0, 10000, 1),
    studentCount: Math.round(finiteNumber(exam.studentCount, 0, 5000, 0)),
  };

  if (typeof exam.isSample === 'boolean') {
    fields.isSample = exam.isSample;
  }
  if (typeof exam.schoolAvgLgs === 'number' && Number.isFinite(exam.schoolAvgLgs)) {
    fields.schoolAvgLgs = finiteNumber(exam.schoolAvgLgs, 0, 600);
  }
  if (typeof exam.generalAvgLgs === 'number' && Number.isFinite(exam.generalAvgLgs)) {
    fields.generalAvgLgs = finiteNumber(exam.generalAvgLgs, 0, 600);
  }
  if (typeof exam.schoolAvgToplamNet === 'number' && Number.isFinite(exam.schoolAvgToplamNet)) {
    fields.schoolAvgToplamNet = finiteNumber(exam.schoolAvgToplamNet, -30, 90);
  }
  if (typeof exam.generalAvgToplamNet === 'number' && Number.isFinite(exam.generalAvgToplamNet)) {
    fields.generalAvgToplamNet = finiteNumber(exam.generalAvgToplamNet, -30, 90);
  }

  const schoolNets = sanitizeSubjectNetMap(exam.schoolSubjectNets);
  if (schoolNets) fields.schoolSubjectNets = schoolNets;

  const generalNets = sanitizeSubjectNetMap(exam.generalSubjectNets);
  if (generalNets) fields.generalSubjectNets = generalNets;

  return fields;
}

function sanitizeStudentExamRecord(
  rec: StudentExamRecord,
  examIdMap: Map<string, string>
): StudentExamRecord {
  const mappedExamId = examIdMap.get(rec.examId) ?? sanitizeFirestoreId(rec.examId, 'exam');
  return stripUndefinedDeep({
    ...rec,
    examId: mappedExamId,
    examName: clampString(rec.examName, MAX_EXAM_NAME_LEN, 'Deneme Sınavı') || 'Deneme Sınavı',
    examDate: clampString(rec.examDate, MAX_EXAM_DATE_LEN, ''),
    uploadedAt: clampString(rec.uploadedAt, MAX_UPLOADED_AT_LEN, ''),
    examOrder: finiteNumber(rec.examOrder, 0, 10000, 1),
    lgsPuan: finiteNumber(rec.lgsPuan, 0, 600, 0),
    kazanimlar: Array.isArray(rec.kazanimlar) ? rec.kazanimlar.slice(0, 120) : [],
  });
}

function buildSanitizedStudentFields(
  student: StudentProfile,
  examIdMap: Map<string, string>
): Record<string, unknown> {
  const safeExams = (student.exams || [])
    .map((ex) => sanitizeStudentExamRecord(ex, examIdMap));

  return {
    numara: clampString(student.numara, MAX_NUMARA_LEN, '0'),
    name: clampString(student.name, MAX_STUDENT_NAME_LEN, 'Öğrenci') || 'Öğrenci',
    sinif: clampString(student.sinif, MAX_SINIF_LEN, '8-A') || '8-A',
    exams: safeExams,
  };
}

export interface CloudLoadResult {
  exists: boolean;
  archive: ExamArchiveState;
  lastBackupAt: Date | null;
}

async function readArchive(uid: string, db: Firestore, root: string): Promise<CloudLoadResult> {
  const safeUid = sanitizeFirestoreId(uid, 'u');
  const rootPath = `${root}/${safeUid}`;
  const examsPath = `${root}/${safeUid}/exams`;
  const studentsPath = `${root}/${safeUid}/students`;

  let lastBackupAt: Date | null = null;

  try {
    const rootSnap = await getDocFromServer(doc(db, root, safeUid));
    if (!rootSnap.exists()) {
      return {
        exists: false,
        archive: { exams: [], students: [] },
        lastBackupAt: null,
      };
    }

    const rootData = rootSnap.data();
    if (rootData?.lastBackupAt instanceof Timestamp) {
      lastBackupAt = rootData.lastBackupAt.toDate();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, rootPath);
  }

  const exams: ExamMeta[] = [];
  const students: StudentProfile[] = [];

  try {
    const examsQuery = query(
      collection(db, root, safeUid, 'exams'),
      where('ownerId', '==', safeUid)
    );
    const examsSnap = await getDocsFromServer(examsQuery);
    for (const d of examsSnap.docs) {
      const data = d.data();
      const exam: ExamMeta = {
        id: String(data.id || d.id),
        name: String(data.name || 'Deneme Sınavı'),
        fileName: String(data.fileName || 'deneme.pdf'),
        schoolName: String(data.schoolName || ''),
        location: String(data.location || ''),
        examDate: String(data.examDate || ''),
        uploadedAt: String(data.uploadedAt || ''),
        examOrder: Number(data.examOrder || 1),
        studentCount: Number(data.studentCount || 0),
        ...(typeof data.isSample === 'boolean' ? { isSample: data.isSample } : {}),
        ...(typeof data.schoolAvgLgs === 'number' ? { schoolAvgLgs: data.schoolAvgLgs } : {}),
        ...(typeof data.generalAvgLgs === 'number' ? { generalAvgLgs: data.generalAvgLgs } : {}),
        ...(typeof data.schoolAvgToplamNet === 'number'
          ? { schoolAvgToplamNet: data.schoolAvgToplamNet }
          : {}),
        ...(typeof data.generalAvgToplamNet === 'number'
          ? { generalAvgToplamNet: data.generalAvgToplamNet }
          : {}),
        ...(data.schoolSubjectNets ? { schoolSubjectNets: data.schoolSubjectNets } : {}),
        ...(data.generalSubjectNets ? { generalSubjectNets: data.generalSubjectNets } : {}),
      };
      exams.push(exam);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, examsPath);
  }

  try {
    const studentsQuery = query(
      collection(db, root, safeUid, 'students'),
      where('ownerId', '==', safeUid)
    );
    const studentsSnap = await getDocsFromServer(studentsQuery);

    for (const d of studentsSnap.docs) {
      const data = d.data();
      const student: StudentProfile = {
        id: String(data.id || d.id),
        numara: String(data.numara || '0'),
        name: String(data.name || 'Öğrenci'),
        sinif: String(data.sinif || '8-A'),
        exams: Array.isArray(data.exams) ? (data.exams as StudentExamRecord[]) : [],
      };
      students.push(student);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, studentsPath);
  }

  exams.sort((a, b) => a.examOrder - b.examOrder);

  const { state: cleanedCloud } = deduplicateArchiveState({ exams, students });

  return {
    exists: true,
    archive: cleanedCloud,
    lastBackupAt,
  };
}


/**
 * Explicit full snapshot backup. No automatic callers.
 * Upserts current exams/students without deleting existing cloud entries.
 */
const SHARED = 'bilge_ortak_arsiv';
function verify(uid: string) {
  if (auth.currentUser?.uid !== uid || !auth.currentUser.emailVerified) throw new Error('Doğrulanmış oturum gerekli.');
}
export async function loadArchiveFromCloud(uid: string): Promise<CloudLoadResult> {
  verify(uid);
  const shared = await readArchive(SHARED, sharedDb, 'denemeArchives');
  // Once the common archive exists, historical personal backups must not be re-imported.
  // They remain intact in the legacy database for separate recovery if needed.
  const personal = shared.exists ? null : await readArchive(uid, db, 'users');
  const branches = await getDocsFromServer(collection(sharedDb, 'denemeArchives', SHARED, 'branches'));
  verify(uid);
  const incoming = readBranchBackup(branches.docs.map(d => d.data().exam));
  updateBranchExams(current => mergeBranchBackup(current, incoming).exams);
  return {
    exists: shared.exists || !!personal?.exists || incoming.length > 0,
    archive: shared.exists ? shared.archive : (personal?.archive ?? { exams: [], students: [] }),
    lastBackupAt: shared.lastBackupAt ?? personal?.lastBackupAt ?? null,
  };
}
export async function backupFullArchiveToCloud(uid: string, displayName: string, archive: ExamArchiveState): Promise<Date> {
  verify(uid);
  const branches = readBranchExams();
  if (!archive.exams.some(e => !e.isSample) && !branches.length) throw new Error('Yedeklenecek deneme yok.');
  await appendExamsToCloud(uid, displayName, archive, new Set(archive.exams.map(e => e.id)));
  for (const exam of branches) {
    verify(uid);
    const ref = doc(sharedDb, 'denemeArchives', SHARED, 'branches', sanitizeFirestoreId(exam.id, 'branch'));
    await runTransaction(sharedDb, async tx => {
      const old = await tx.get(ref);
      const previous = old.exists() ? readBranchBackup([old.data().exam]) : [];
      const merged = mergeBranchBackup(previous, [exam]).exams[0];
      const data = { id: ref.id, ownerId: SHARED, exam: JSON.parse(JSON.stringify(merged)), updatedAt: serverTimestamp() };
      if (old.exists()) tx.update(ref, data);
      else tx.set(ref, {...data, createdAt: serverTimestamp()});
    });
  }
  return new Date();
}

/** Append newly added exams and results while preserving every existing cloud record. */
export async function appendExamsToCloud(
  uid: string,
  displayName: string,
  archive: ExamArchiveState,
  examIds: ReadonlySet<string>
): Promise<Date | null> {
  verify(uid);
  const safeUid = SHARED;
  const db = sharedDb;
  const rootRef = doc(db, 'denemeArchives', safeUid);
  const exams = archive.exams.filter((exam) => examIds.has(exam.id) && !exam.isSample);
  if (exams.length === 0) return null;

  const examIdMap = new Map(exams.map((exam) => [exam.id, sanitizeFirestoreId(exam.id, 'exam')]));
  const additions = [
    ...exams.map((exam) => ({
      collection: 'exams' as const,
      id: examIdMap.get(exam.id)!,
      fields: buildSanitizedExamFields(exam),
    })),
    ...archive.students.flatMap((student) => {
      const records = student.exams.filter((record) => examIdMap.has(record.examId));
      if (records.length === 0) return [];
      return [{
        collection: 'students' as const,
        id: sanitizeFirestoreId(student.id, 'stu'),
        fields: buildSanitizedStudentFields({ ...student, exams: records }, examIdMap),
      }];
    }),
  ];

  const safeDisplayName = clampString(displayName, MAX_DISPLAY_NAME_LEN, 'Kullanıcı');
  try {
    // Existing rules require the parent to exist before any child write.
    await runTransaction(db, async (transaction) => {
      const root = await transaction.get(rootRef);
      if (!root.exists()) {
        transaction.set(rootRef, {
          ownerId: safeUid,
          displayName: safeDisplayName,
          examCount: 0,
          studentCount: 0,
          lastBackupAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });

    let lastBackupAt: Date | null = null;
    for (let i = 0; i < additions.length; i += MAX_TRANSACTION_DOCS) {
      const chunk = additions.slice(i, i + MAX_TRANSACTION_DOCS);
      const wrote = await runTransaction(db, async (transaction) => {
        const root = await transaction.get(rootRef);
        const documents = await Promise.all(chunk.map(async (addition) => {
          const ref = doc(db, 'denemeArchives', safeUid, addition.collection, addition.id);
          return { ...addition, ref, snapshot: await transaction.get(ref) };
        }));
        let examCount = Number(root.get('examCount') ?? 0);
        let studentCount = Number(root.get('studentCount') ?? 0);
        let changed = false;
        for (const { collection, id, fields, ref, snapshot } of documents) {
          const incoming = (fields.exams ?? []) as StudentExamRecord[];
          const stored = (snapshot.data()?.exams ?? []) as StudentExamRecord[];
          const knownExamIds = new Set(stored.map((record) => record.examId));
          const newRecords = incoming.filter((record) => {
            if (knownExamIds.has(record.examId)) return false;
            knownExamIds.add(record.examId);
            return true;
          });
          if (stored.length + newRecords.length > MAX_EXAMS_PER_STUDENT) {
            throw new Error('Bir öğrenci için bulut yedeği 100 deneme sınırına ulaştı.');
          }
          if (snapshot.exists() && collection === 'students' && (!sameStudent(snapshot.data() ?? {}, fields))) throw new Error('Öğrenci kimliği çakışıyor (' + id + '); kayıt korunmuştur.');
          if (snapshot.exists() && collection === 'exams' && (snapshot.data()?.name !== fields.name || snapshot.data()?.examDate !== (fields as Record<string, unknown>).examDate)) throw new Error('Deneme kimliği çakışıyor; kayıt korunmuştur.');
          if (!snapshot.exists()) {
            transaction.set(ref, {
              ...fields,
              ...(collection === 'students' ? { exams: newRecords } : {}),
              id,
              ownerId: safeUid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            if (collection === 'exams') examCount += 1;
            else studentCount += 1;
            changed = true;
          } else if (newRecords.length > 0) {
            transaction.update(ref, {
              exams: [...stored, ...newRecords],
              updatedAt: serverTimestamp(),
            });
            changed = true;
          }
        }
        if (changed) {
          transaction.update(rootRef, {
            examCount: Math.min(500, examCount),
            studentCount: Math.min(5000, studentCount),
            lastBackupAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        return changed;
      });
      if (wrote) lastBackupAt = new Date();
    }
    return lastBackupAt;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, rootRef.path);
  }
}

/**
 * Smart non-destructive merge when signing in on a device that already has local exams.
 * Prevents overwriting newly uploaded local exams with older cloud state, and vice versa.
 */
// Compare identity spelling, not presentation (case, Turkish accents, spacing, leading zeroes).
function identityName(value: unknown): string {
  return String(value ?? '').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ');
}
function identityNumber(value: unknown): string {
  const number = String(value ?? '').trim();
  return /^\d+$/.test(number) ? number.replace(/^0+(?=\d)/, '') : number;
}
function sameStudent(a: { numara?: unknown; name?: unknown }, b: { numara?: unknown; name?: unknown }): boolean {
  const name = identityName(a.name);
  const number = identityNumber(a.numara);
  return !!name && name === identityName(b.name) && number === identityNumber(b.numara);
}

function mergePreservingRecords(preferred: ExamArchiveState, fallback: ExamArchiveState): ExamArchiveState {
  const norm = (value: string) => value.toLocaleLowerCase('tr-TR').normalize('NFC').trim().replace(/\s+/g, ' ');
  const exams = new Map(fallback.exams.map(e => [e.id, e]));
  const students = new Map(fallback.students.map(st => [st.id, st]));
  for (const exam of preferred.exams) {
    const old = exams.get(exam.id);
    if (old && (norm(old.name) !== norm(exam.name) || old.examDate !== exam.examDate)) throw new Error('Deneme kimliği çakışıyor. Arşiv korunmuştur.');
    if (!old) exams.set(exam.id, exam);
  }
  for (const student of preferred.students) {
    const old = students.get(student.id);
    if (old && (!sameStudent(old, student))) throw new Error('Öğrenci kimliği çakışıyor (' + student.id + '). Arşiv korunmuştur.');
    const records = new Map((old?.exams ?? []).map(r => [r.examId, r]));
    for (const record of student.exams) {
      const existing = records.get(record.examId);
      if (!existing) records.set(record.examId, record);
      else if (!hasReportedLgsScore(existing.lgsPuan) && hasReportedLgsScore(record.lgsPuan)) {
        records.set(record.examId, { ...existing, lgsPuan: record.lgsPuan });
      }
    }
    students.set(student.id, { ...(old ?? student), exams: [...records.values()] });
  }
  return { exams: [...exams.values()].sort((a,b) => a.examOrder-b.examOrder), students: [...students.values()] };
}
export function mergeLocalAndCloudArchives(local: ExamArchiveState, cloud: ExamArchiveState): { merged: ExamArchiveState; localHadUniqueData: boolean } {
  const merged = mergePreservingRecords(local, cloud);
  if (local.lowerGrades || cloud.lowerGrades) {
    merged.lowerGrades = { ...cloud.lowerGrades, ...local.lowerGrades };
    for (const grade of LOWER_GRADES) {
      const a = local.lowerGrades?.[grade];
      const b = cloud.lowerGrades?.[grade];
      if (a && b) {
        const gradeArchive = mergePreservingRecords(a, b);
        merged.lowerGrades[grade] = a.branchExams || b.branchExams
          ? { ...gradeArchive, branchExams: mergeBranchBackup(b.branchExams ?? [], a.branchExams ?? []).exams }
          : gradeArchive;
      }
    }
  }
  return { merged, localHadUniqueData: merged.exams.length > cloud.exams.length || merged.students.length > cloud.students.length || merged.students.some(st => st.exams.length > (cloud.students.find(c => c.id === st.id)?.exams.length ?? 0)) };
}

/** Manual exact shared snapshot. The root and all changed records commit atomically. */
type SnapshotGroup = 'exams' | 'students' | 'branches' | 'gradeBackups';
const SNAPSHOT_GROUPS: SnapshotGroup[] = ['exams', 'students', 'branches'];

function snapshotFingerprint(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : Number(a !== b)));
  }) ?? '';
}
function snapshotRevisionEqual(a: unknown, b: unknown): boolean {
  if (a instanceof Timestamp && b instanceof Timestamp) return a.isEqual(b);
  return a === b;
}
function snapshotPayload(data: Record<string, unknown>) {
  const { createdAt, updatedAt, ownerId, ...payload } = data;
  return payload;
}

export interface SharedBackupVersion {
  slot: string;
  revision: string;
  savedAt: number;
  teacher: string;
  examCount: number;
  studentCount: number;
  branchCount: number;
  chunkCount: number;
}
const HISTORY_SLOTS = ['0', '1', '2', '3', '4'];
const HISTORY_CHUNK = 100000;
const HISTORY_MAX_CHUNKS = 40;
function cloudRevision(data: Record<string, unknown> | undefined): string | null {
  if (!data) return null;
  if (typeof data.revisionId === 'string' && data.revisionId) return data.revisionId;
  const stamp = data.updatedAt;
  return stamp instanceof Timestamp ? 'legacy-' + stamp.seconds + '-' + stamp.nanoseconds : null;
}
function historyEntry(slot: string, raw: Record<string, unknown>): SharedBackupVersion {
  const { revision, savedAt, teacher, examCount, studentCount, branchCount, chunkCount } = raw;
  if (!HISTORY_SLOTS.includes(slot) || typeof revision !== 'string' || typeof teacher !== 'string' ||
      typeof savedAt !== 'number' || !Number.isFinite(savedAt) ||
      typeof examCount !== 'number' || typeof studentCount !== 'number' || typeof branchCount !== 'number' ||
      typeof chunkCount !== 'number' || !Number.isInteger(chunkCount) || chunkCount < 1 || chunkCount > HISTORY_MAX_CHUNKS)
    throw new Error('Bulut sürüm geçmişi doğrulanamadı.');
  return { slot, revision, savedAt, teacher, examCount, studentCount, branchCount, chunkCount };
}
export async function listSharedBackupVersions(uid: string): Promise<SharedBackupVersion[]> {
  verify(uid);
  const snap = await getDocsFromServer(collection(sharedDb, 'denemeArchives', SHARED, 'versions'));
  verify(uid);
  return snap.docs.map(item => historyEntry(item.id, item.data())).sort((a,b) => b.savedAt-a.savedAt);
}
export async function readSharedBackupVersion(uid: string, version: SharedBackupVersion): Promise<{ archive: ExamArchiveState; branches: BranchExam[] }> {
  verify(uid);
  if (!HISTORY_SLOTS.includes(version.slot)) throw new Error('Geçersiz yedek sürümü.');
  const ref = doc(sharedDb, 'denemeArchives', SHARED, 'versions', version.slot);
  const before = await getDocFromServer(ref);
  if (!before.exists()) throw new Error('Bu yedek artık saklanmıyor.');
  const meta = historyEntry(version.slot, before.data()!);
  if (meta.revision !== version.revision) throw new Error('Yedek geçmişi değişti. Listeyi yenileyin.');
  const chunks = await Promise.all(Array.from({ length: meta.chunkCount }, (_,i) => getDocFromServer(doc(ref, 'chunks', String(i)))));
  const after = await getDocFromServer(ref);
  verify(uid);
  if (after.data()?.revision !== meta.revision || chunks.some(chunk => !chunk.exists() || chunk.data()?.revision !== meta.revision || typeof chunk.data()?.content !== 'string')) {
    throw new Error('Yedek sürümü değişti veya eksik. Listeyi yenileyin.');
  }
  const parsed = JSON.parse(await decodeBackupHistory(chunks.map(chunk => chunk.data()!.content).join(''))) as { archive: ExamArchiveState; branches: BranchExam[] };
  if (!Array.isArray(parsed.archive?.exams) || !Array.isArray(parsed.archive?.students) ||
      parsed.archive.exams.length !== meta.examCount || parsed.archive.students.length !== meta.studentCount ||
      !Array.isArray(parsed.branches) || parsed.branches.length !== meta.branchCount) throw new Error('Yedek sürümü doğrulanamadı.');
  if (Object.hasOwn(parsed.archive, 'lowerGrades')) parsed.archive.lowerGrades = validateLowerGrades(parsed.archive.lowerGrades);
  return { archive: parsed.archive, branches: readBranchBackup(parsed.branches) };
}

export async function readSharedArchiveRevision(uid: string): Promise<string | null> {
  verify(uid);
  const snapshot = await getDocFromServer(doc(sharedDb, 'denemeArchives', SHARED));
  verify(uid);
  return cloudRevision(snapshot.data());
}

async function readSharedDocuments(uid: string) {
  verify(uid);
  const root = doc(sharedDb, 'denemeArchives', SHARED);
  const before = await getDocFromServer(root);
  const [groups, gradeSnapshot] = await Promise.all([
    Promise.all(SNAPSHOT_GROUPS.map(async group => ({
      group,
      snapshot: await getDocsFromServer(collection(sharedDb, 'denemeArchives', SHARED, group)),
    }))),
    getDocsFromServer(collection(sharedDb, 'denemeArchives', SHARED, 'gradeBackups')).catch((error: unknown) => {
      if ((error as { code?: string })?.code === 'permission-denied') {
        // A denied grade archive is not an empty archive. Stop before touching any local copy.
        throw new Error('Bu Google hesabıyla ara sınıf bulut yedeğine erişilemedi. Öğretmen onayı verilen hesapla giriş yaptığınızı kontrol edin. Cihazdaki arşiv değiştirilmedi.');
      }
      throw error;
    }),
  ]);
  groups.push({ group: 'gradeBackups', snapshot: gradeSnapshot });
  const after = await getDocFromServer(root);
  verify(uid);
  if (before.exists() !== after.exists() ||
      !snapshotRevisionEqual(before.data()?.updatedAt, after.data()?.updatedAt)) {
    throw new Error('Ortak arşiv başka bir cihazda güncellendi. İşlemi yeniden deneyin.');
  }
  return { root, before, groups };
}

export async function readSharedSnapshot(uid: string): Promise<{
  exists: boolean; archive: ExamArchiveState; branches: BranchExam[]; lastBackupAt: Date | null; revision: string | null;
}> {
  const { before, groups } = await readSharedDocuments(uid);
  const exams: ExamMeta[] = [];
  const students: StudentProfile[] = [];
  let branches: BranchExam[] = [];
  for (const { group, snapshot } of groups) {
    for (const item of snapshot.docs) {
      const data = item.data();
      if (data.ownerId !== SHARED || data.id !== item.id) {
        throw new Error('Ortak arşivde kimliği doğrulanamayan kayıt var. Yerel arşiv değiştirilmedi.');
      }
      if (group === 'exams') exams.push(snapshotPayload(data) as unknown as ExamMeta);
      if (group === 'students') students.push(snapshotPayload(data) as unknown as StudentProfile);
    }
    if (group === 'branches') branches = readBranchBackup(snapshot.docs.map(item => item.data().exam));
  }
  const ids = new Set(exams.map(exam => exam.id));
  if (students.some(student => !Array.isArray(student.exams) || student.exams.some(record => !ids.has(record.examId)))) {
    throw new Error('Bulut arşivinde bağlı denemesi bulunmayan öğrenci sonucu var. Yerel arşiv değiştirilmedi.');
  }
  const stamp = before.data()?.lastBackupAt;
  return { exists: before.exists() || exams.length > 0 || students.length > 0 || branches.length > 0,
    archive: { exams: exams.sort((a,b) => a.examOrder-b.examOrder), students, lowerGrades: gradesFromChunks(
      groups.find(g => g.group === 'gradeBackups')?.snapshot.docs.map(item => ({ id: item.id, data: item.data() })) ?? []
    ) }, branches,
    lastBackupAt: stamp instanceof Timestamp ? stamp.toDate() : null, revision: cloudRevision(before.data()) };
}

export async function replaceSharedSnapshot(
  uid: string, displayName: string, archive: ExamArchiveState, branchExams: BranchExam[] | undefined,
  onProgress?: (completed: number, total: number) => void,
  expectedRevision?: string | null,
): Promise<{ timestamp: Date; branches: BranchExam[]; revision: string; unchanged?: boolean } | null> {
  verify(uid);
  const { root, before, groups } = await readSharedDocuments(uid);
  // A backup made on a device with only lower grades cannot erase the shared LGS archive.
  if (!archive.exams.length && !archive.students.length && Object.keys(archive.lowerGrades ?? {}).length) {
    archive = {
      ...archive,
      exams: groups.find(group => group.group === 'exams')!.snapshot.docs.map(item => snapshotPayload(item.data()) as unknown as ExamMeta),
      students: groups.find(group => group.group === 'students')!.snapshot.docs.map(item => snapshotPayload(item.data()) as unknown as StudentProfile),
    };
    if (!branchExams?.length) branchExams = undefined;
  }
  const exams = archive.exams.filter(exam => !exam.isSample && !exam.id.startsWith('bilge-ornek-'));
  const allIds = new Set(archive.exams.map(exam => exam.id));
  const examIds = new Map(exams.map(exam => [exam.id, sanitizeFirestoreId(exam.id, 'exam')]));
  if (allIds.size !== archive.exams.length || new Set(examIds.values()).size !== exams.length) {
    throw new Error('Yerel arşivde yinelenen deneme kimliği var. Bulut değiştirilmedi.');
  }
  const oldRevision = cloudRevision(before.data());
  // undefined is reserved for deliberate JSON/history replacement; normal backup must know its baseline.
  if (expectedRevision !== undefined && expectedRevision !== oldRevision) {
    throw new Error('Ortak arşiv değişmiş veya bu cihaz güncel sürümü açmamış. Yerel değişiklikleri kaybetmemek için önce JSON Yedek indir, sonra güncel bulutu aç ve değişikliklerini yeniden uygula. Bulut değiştirilmedi.');
  }
  const revision = crypto.randomUUID();
  // Older LGS-only JSON files do not declare a branch archive. Keep the current shared branches.
  const branches = branchExams === undefined
    ? readBranchBackup(groups.find(group => group.group === 'branches')!.snapshot.docs.map(item => item.data().exam))
    : readBranchBackup(branchExams);
  const gradeGroup = groups.find(g => g.group === 'gradeBackups');
  const oldGrades = gradesFromChunks(gradeGroup?.snapshot.docs.map(item => ({ id: item.id, data: item.data() })) ?? []);
  const incomingGrades = archive.lowerGrades === undefined ? {} : validateLowerGrades(archive.lowerGrades);
  if (!gradeGroup && Object.keys(incomingGrades).length) {
    throw new Error('Ara sınıf bulut izni henüz etkin değil. Hiçbir bulut kaydı değiştirilmedi; dosya yedeğinizi indirin.');
  }
  const nextGrades = mergeGradeScopes(oldGrades, incomingGrades);
  const lowerCount = Object.values(nextGrades).reduce((count, grade) => count + grade.exams.length + (grade.branchExams?.length ?? 0), 0);
  if (!exams.length && !branches.length && !lowerCount) throw new Error('Boş arşiv buluta yazılmaz. Yanlışlıkla tüm okul arşivinin silinmesi engellendi.');
  const students = archive.students.flatMap(student => {
    if (student.exams.some(record => !allIds.has(record.examId))) {
      throw new Error('Yerel arşivde bağlı denemesi bulunmayan sonuç var. Bulut değiştirilmedi.');
    }
    const records = student.exams.filter(record => examIds.has(record.examId));
    if (!records.length) return [];
    if (records.length > MAX_EXAMS_PER_STUDENT || new Set(records.map(record => record.examId)).size !== records.length) {
      throw new Error('Bir öğrencide mükerrer sonuç veya deneme sayısı sınırı var. Bulut değiştirilmedi.');
    }
    return [{ ...student, id: sanitizeFirestoreId(student.id, 'stu'), exams: records.map(record => ({ ...record, examId: examIds.get(record.examId)! })) }];
  });
  if (exams.length > 500 || students.length > 5000) throw new Error('Arşiv Firebase yedek sınırını aşıyor.');
  const desired = new Map<string, { group: SnapshotGroup; id: string; fields: Record<string, unknown> }>();
  const add = (group: SnapshotGroup, id: string, fields: Record<string, unknown>) => {
    const key = group + '/' + id;
    if (desired.has(key)) throw new Error('Yerel arşivde yinelenen kayıt kimliği var. Bulut değiştirilmedi.');
    desired.set(key, { group, id, fields: stripUndefinedDeep({ ...fields, id, ownerId: SHARED }) });
  };
  for (const exam of exams) add('exams', examIds.get(exam.id)!, { ...exam });
  for (const student of students) add('students', student.id, { ...student });
  for (const exam of branches) add('branches', sanitizeFirestoreId(exam.id, 'branch'), { exam });
  for (const chunk of gradeChunks(nextGrades)) add('gradeBackups', chunk.id, { ...chunk });
  type CurrentDoc = (typeof groups)[number]['snapshot']['docs'][number];
  const existing = new Map<string, CurrentDoc>();
  const counts = { exams: 0, students: 0, branches: 0, gradeBackups: 0 };
  const removed = { exams: 0, students: 0, branches: 0, gradeBackups: 0 };
  for (const { group, snapshot } of groups) for (const item of snapshot.docs) {
    if (item.data().ownerId !== SHARED || item.data().id !== item.id) {
      throw new Error('Ortak arşivde kimliği doğrulanamayan kayıt var. Bulut değiştirilmedi.');
    }
    const key = group + '/' + item.id;
    existing.set(key, item);
    counts[group]++;
    if (!desired.has(key)) removed[group]++;
  }
  const changes = [...desired.entries()].filter(([key, value]) => {
    const old = existing.get(key);
    if (!old) return true;
    return snapshotFingerprint(snapshotPayload(old.data())) !== snapshotFingerprint(snapshotPayload(value.fields));
  });
  const deletions = [...existing.entries()].filter(([key]) => !desired.has(key));
  // An identical archive is already backed up; don't create a new root or history revision.
  const last = before.data()?.lastBackupAt;
  if (!changes.length && !deletions.length && oldRevision && last instanceof Timestamp) {
    verify(uid);
    return { timestamp: last.toDate(), branches, revision: oldRevision, unchanged: true };
  }
  // Preserve the previous complete shared snapshot in one of five bounded history slots.
  const previousArchive: ExamArchiveState = {
    exams: groups.find(g => g.group === 'exams')!.snapshot.docs.map(d => snapshotPayload(d.data()) as unknown as ExamMeta),
    students: groups.find(g => g.group === 'students')!.snapshot.docs.map(d => snapshotPayload(d.data()) as unknown as StudentProfile),
    lowerGrades: oldGrades,
  };
  const previousBranches = readBranchBackup(groups.find(g => g.group === 'branches')!.snapshot.docs.map(d => d.data().exam));
  let history: { slot: string; meta: SharedBackupVersion; chunks: string[]; oldCount: number; oldRevision: string | null } | null = null;
  if (oldRevision && (counts.exams || counts.students || counts.branches || counts.gradeBackups) && (changes.length || deletions.length)) {
    const versions = await listSharedBackupVersions(uid);
    const slot = HISTORY_SLOTS.find(key => !versions.some(v => v.slot === key)) ?? versions[versions.length - 1].slot;
    const previous = versions.find(v => v.slot === slot);
    const json = await encodeBackupHistory(JSON.stringify({ archive: previousArchive, branches: previousBranches }));
    const chunks: string[] = [];
    for (let i = 0; i < json.length;) {
      let end = Math.min(i + HISTORY_CHUNK, json.length);
      // Never split a UTF-16 surrogate pair across documents.
      const lastCodeUnit = json.charCodeAt(end - 1);
      if (end < json.length && lastCodeUnit >= 0xD800 && lastCodeUnit <= 0xDBFF) end--;
      chunks.push(json.slice(i, end));
      i = end;
    }
    if (chunks.length > HISTORY_MAX_CHUNKS) throw new Error('Önceki arşiv sürüm geçmişi boyut sınırını aşıyor. Bulut değiştirilmedi; JSON yedeğinizi saklayın.');
    const stamp = before.data()?.lastBackupAt;
    const meta: SharedBackupVersion = { slot, revision: oldRevision,
      savedAt: stamp instanceof Timestamp ? stamp.toMillis() : 0,
      teacher: String(before.data()?.displayName ?? 'Öğretmen'),
      examCount: counts.exams, studentCount: counts.students, branchCount: counts.branches, chunkCount: chunks.length };
    history = { slot, meta, chunks, oldCount: previous?.chunkCount ?? 0, oldRevision: previous?.revision ?? null };
  }
  const historyWrites = history ? 1 + Math.max(history.oldCount, history.chunks.length) : 0;
  if (changes.length + deletions.length + historyWrites > 499) {
    throw new Error('Tek seferde güvenli kaydedilebilecek değişiklik sınırı aşıldı. Bulut değiştirilmedi; JSON yedeğinizi saklayın.');
  }
  const lastText = last instanceof Timestamp ? last.toDate().toLocaleString('tr-TR') : 'bilinmiyor';
  const message = [
    'ORTAK BULUT ARŞİVİNİ GÜNCELLE',
    'Bulut: ' + counts.exams + ' LGS, ' + counts.students + ' öğrenci, ' + counts.branches + ' branş denemesi.',
    'Cihaz: ' + exams.length + ' LGS, ' + students.length + ' öğrenci, ' + branches.length + ' branş denemesi.',
    ...(lowerCount || counts.gradeBackups ? ['Yeni ara sınıf yedeği: ' + lowerCount + ' deneme (5–7. sınıflar ayrı saklanır).'] : []),
    'Buluttan kaldırılacak belgeler: ' + removed.exams + ' LGS, ' + removed.students + ' öğrenci, ' + removed.branches + ' branş.',
    'Son bulut kaydı: ' + lastText + ' — ' + String(before.data()?.displayName ?? 'Öğretmen'),
    ...(deletions.length ? ['Kaldırılacak denemeler: ' + deletions.filter(([key]) => !key.startsWith('students/') && !key.startsWith('gradeBackups/')).map(([key, item]) => String(item.data().name ?? item.data().exam?.name ?? key)).join(', ')] : []),
    ...(history ? ['Önceki ortak sürüm geçmişte saklanacak.'] : []),
    ...(branchExams === undefined ? ['JSON dosyasında branş bölümü yok. Mevcut ortak branş kayıtları korunacak.'] : []),
    'Cihazdaki güncel sonuçlar ve düzenlemeler bulutun yerini alacak. Diğer öğretmenler de bu sürümü görecek. Yerelde bulunmayan sonuçlar kaldırılacak. Devam edilsin mi?'
  ].join('\n\n');
  if (!window.confirm(message)) return null;
  onProgress?.(0, changes.length + deletions.length + 1);
  verify(uid);
  await runTransaction(sharedDb, async tx => {
    verify(uid);
    const latest = await tx.get(root);
    if (before.exists() !== latest.exists() ||
        !snapshotRevisionEqual(before.data()?.updatedAt, latest.data()?.updatedAt)) {
      throw new Error('Ortak arşiv başka bir cihazda güncellendi. Önce güncel arşivi geri yükleyip kontrol edin.');
    }
    const historyRef = history ? doc(sharedDb, 'denemeArchives', SHARED, 'versions', history.slot) : null;
    const historyBefore = historyRef ? await tx.get(historyRef) : null;
    if (history && (historyBefore?.data()?.revision ?? null) !== history.oldRevision) throw new Error('Yedek geçmişi başka bir cihazda değişti. Bulut değiştirilmedi.');
    const updates = await boundedCloudReads(changes, async ([key, value]) => {
      const ref = doc(sharedDb, 'denemeArchives', SHARED, value.group, value.id);
      return { key, value, ref, current: await tx.get(ref) };
    });
    const deletes = await boundedCloudReads(deletions, async ([key, old]) => ({ key, ref: old.ref, current: await tx.get(old.ref) }));
    for (const { key, current } of [...updates, ...deletes]) {
      const old = existing.get(key);
      if (!!old !== current.exists() || !snapshotRevisionEqual(old?.data()?.updatedAt, current.data()?.updatedAt)) {
        throw new Error('Ortak kayıt başka bir cihazda değişti. Bulut değiştirilmedi.');
      }
    }
    verify(uid);
    for (const { value, ref, current } of updates) {
      tx.set(ref, { ...value.fields, createdAt: current.exists() ? current.data()!.createdAt : serverTimestamp(), updatedAt: serverTimestamp() });
    }
    for (const { ref } of deletes) tx.delete(ref);
    if (history && historyRef) {
      tx.set(historyRef, { ...history.meta });
      for (let i = 0; i < history.chunks.length; i++) {
        tx.set(doc(historyRef, 'chunks', String(i)), { revision: history.meta.revision, content: history.chunks[i] });
      }
      for (let i = history.chunks.length; i < history.oldCount; i++) tx.delete(doc(historyRef, 'chunks', String(i)));
    }
    tx.set(root, { revisionId: revision, ownerId: SHARED, displayName: clampString(displayName, MAX_DISPLAY_NAME_LEN, 'Öğretmen'),
      examCount: exams.length, studentCount: students.length,
      createdAt: latest.exists() ? latest.data()!.createdAt : serverTimestamp(),
      lastBackupAt: serverTimestamp(), updatedAt: serverTimestamp() });
  }, { maxAttempts: 2 });
  onProgress?.(changes.length + deletions.length + 1, changes.length + deletions.length + 1);
  return { timestamp: new Date(), branches, revision };
}
