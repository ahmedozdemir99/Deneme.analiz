import { SUBJECT_MAP, type ExamArchiveState } from '../types/exam';

const object = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x);

export function validateLgsBackup(value: { exams: unknown[]; students: unknown[] }): ExamArchiveState {
  const invalid = () => new Error('Yedekteki LGS kayıtları geçersiz veya eksik. Arşiv değiştirilmedi.');
  const key = (x: unknown): x is string => typeof x === 'string' && x.trim().length > 0;
  const finite = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
  const score = (x: unknown) => object(x) && ['soru', 'dogru', 'yanlis', 'bos', 'net', 'basariYuzdesi'].every(field => finite(x[field]));
  const ids = new Set<string>();
  for (const exam of value.exams) {
    if (!object(exam) || !key(exam.id) || ids.has(exam.id) || !key(exam.name)) throw invalid();
    ids.add(exam.id);
  }
  const students = new Set<string>();
  for (const student of value.students) {
    if (!object(student) || !key(student.id) || students.has(student.id) || !key(student.name) || !Array.isArray(student.exams)) throw invalid();
    students.add(student.id);
    const results = new Set<string>();
    for (const result of student.exams) {
      if (!object(result) || !key(result.examId) || !ids.has(result.examId) || results.has(result.examId) ||
          !object(result.subjects) || !score(result.toplam) || !Array.isArray(result.kazanimlar)) throw invalid();
      const subjects = result.subjects;
      if (Object.keys(SUBJECT_MAP).some(subject => !score(subjects[subject]))) throw invalid();
      results.add(result.examId);
    }
  }
  return value as ExamArchiveState;
}

