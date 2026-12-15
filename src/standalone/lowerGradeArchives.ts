import { readBranchBackup } from '../utils/branchBackupValidation';
import { lowerGradeClass } from './lowerGradeImport';
import type { ExamArchiveState, LowerGrade, LowerGradeArchive, LowerGradeArchives } from '../types/exam';
import { validateLgsBackup } from '../utils/lgsBackupValidation';

export const LOWER_GRADES = [5, 6, 7] as const;
const empty: ExamArchiveState = { exams: [], students: [] };
const localKey = 'deneme-analiz:lower-grades:v1';
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
export function validateLowerGrades(value: unknown): LowerGradeArchives {
  const invalid = () => new Error('Ara sınıf yedeği geçersiz. Hiçbir kayıt değiştirilmedi.');
  if (!object(value) || Object.keys(value).some(key => !/^[567]$/.test(key))) throw invalid();
  const result: LowerGradeArchives = {};
  for (const grade of LOWER_GRADES) {
    if (!Object.hasOwn(value, grade)) continue;
    const state = value[grade];
    if (!object(state) || !Array.isArray(state.exams) || !Array.isArray(state.students)) throw invalid();
    const checked = validateLgsBackup({ exams: state.exams, students: state.students });
    if (checked.students.some(s => typeof s.sinif !== 'string' || !new RegExp('^' + grade + '(?![0-9])').test(s.sinif.trim()))) throw invalid();
    if (state.branchExams !== undefined) {
      const branchExams = readBranchBackup(state.branchExams);
      if (branchExams.some(exam => exam.results.some(row => lowerGradeClass(row.classroom, grade) !== row.classroom))) throw invalid();
      result[grade] = { ...checked, branchExams };
    } else result[grade] = checked;
  }
  return result;
}

export function readLowerGrades(): LowerGradeArchives {
  const raw = localStorage.getItem(localKey);
  return raw ? validateLowerGrades(JSON.parse(raw)) : {};
}
export function mergeGradeScopes(current: LowerGradeArchives = {}, incoming: LowerGradeArchives = {}): LowerGradeArchives {
  const merged = { ...current, ...incoming };
  for (const grade of LOWER_GRADES) {
    const old = current[grade], next = incoming[grade];
    if (old?.branchExams && next && next.branchExams === undefined) merged[grade] = { ...next, branchExams: old.branchExams };
  }
  return merged;
}
export function applyLocalGrades(state: ExamArchiveState): ExamArchiveState {
  return { ...state, lowerGrades: mergeGradeScopes(readLowerGrades(), state.lowerGrades) };
}
export function scopedGrade(state: ExamArchiveState, grade: LowerGrade): LowerGradeArchive {
  return state.lowerGrades?.[grade] ?? empty;
}
export function writeScopedArchives(state: ExamArchiveState, writeLgs: (state: ExamArchiveState) => { ok: boolean; error?: string }) {
  const { lowerGrades, ...lgs } = state;
  const previous = localStorage.getItem(localKey);
  const next = JSON.stringify(mergeGradeScopes(readLowerGrades(), lowerGrades));
  if (next !== previous && (previous !== null || next !== '{}')) localStorage.setItem(localKey, next);
  const saved = writeLgs(lgs);
  if (!saved.ok && next !== previous) {
    if (previous === null) localStorage.removeItem(localKey);
    else localStorage.setItem(localKey, previous);
  }
  return saved;
}

export function replaceGradeLocally(archives: LowerGradeArchives, grade: LowerGrade, archive: LowerGradeArchive) {
  const data = validateLowerGrades({ ...archives, [grade]: archive });
  localStorage.setItem(localKey, JSON.stringify(data));
  return data;
}

export const GRADE_CHUNK = 100_000;
export const MAX_GRADE_CHUNKS = 40;

type GradeChunk = { id: string; content: string; chunkCount: number; index: number };
export function gradeChunks(archives: LowerGradeArchives): GradeChunk[] {
  const valid = validateLowerGrades(archives);
  return LOWER_GRADES.flatMap(grade => {
    const archive = valid[grade];
    if (!archive) return [];
    const source = JSON.stringify(archive);
    const chunks: string[] = [];
    for (let start = 0; start < source.length;) {
      let end = Math.min(start + GRADE_CHUNK, source.length);
      const last = source.charCodeAt(end - 1);
      if (end < source.length && last >= 0xD800 && last <= 0xDBFF) end--;
      chunks.push(source.slice(start, end));
      start = end;
    }
    if (chunks.length > MAX_GRADE_CHUNKS) throw new Error(`${grade}. sınıf yedeği bulut boyut sınırını aşıyor. Dosya yedeğini saklayın.`);
    return chunks.map((content, index) => ({ id: `${grade}-${index}`, content, index, chunkCount: chunks.length }));
  });
}

export function gradesFromChunks(rows: { id: string; data: Record<string, unknown> }[]): LowerGradeArchives {
  const files: Record<string, unknown> = {};
  if (rows.some(row => !/^[567]-(0|[1-9]|[1-3][0-9])$/.test(row.id))) throw new Error('Bulut ara sınıf yedeği geçersiz.');
  for (const grade of LOWER_GRADES) {
    const docs = rows.filter(row => row.id.startsWith(grade + '-')).sort((a,b) => Number(a.data.index) - Number(b.data.index));
    if (!docs.length) continue;
    if (docs.length > MAX_GRADE_CHUNKS || docs.some(({id,data}, i) =>
      id !== grade + '-' + i || data.index !== i || data.chunkCount !== docs.length || typeof data.content !== 'string' ||
      !data.content || data.content.length > GRADE_CHUNK)) throw new Error('Bulut ara sınıf yedeği eksik. Yerel kayıtlar korundu.');
    files[grade] = JSON.parse(docs.map(row => row.data.content).join(''));
  }
  return validateLowerGrades(files);
}
