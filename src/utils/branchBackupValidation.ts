import { SUBJECT_MAP } from '../types/exam';
import type { BranchResult } from './branchAnalysis';
import type { BranchExam } from './branchHistory';

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const count = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const scoreCount = (value: unknown) => value === null || count(value);

function isResult(value: unknown): value is BranchResult {
  if (!object(value) || typeof value.name !== 'string' || !value.name.trim() ||
      typeof value.number !== 'string' || typeof value.classroom !== 'string' ||
      !count(value.questionCount) || value.questionCount < 1 || value.questionCount > 500 ||
      !scoreCount(value.correct) || !scoreCount(value.incorrect) || !scoreCount(value.blank) ||
      typeof value.net !== 'number' || !Number.isFinite(value.net)) return false;
  const questionCount = value.questionCount;
  if (value.items !== undefined && (!object(value.items) || !Object.entries(value.items).every(([key, mark]) =>
    /^[1-9]\d*$/.test(key) && Number(key) <= questionCount && (mark === 'D' || mark === 'Y' || mark === 'B')))) return false;
  return value.outcomes === undefined || (Array.isArray(value.outcomes) && value.outcomes.every((row: unknown) =>
    object(row) && typeof row.subject === 'string' && Object.hasOwn(SUBJECT_MAP, row.subject) &&
    typeof row.text === 'string' && count(row.soru) && count(row.dogru) &&
    count(row.yanlis) && count(row.bos) && count(row.basariYuzdesi)));
}

function isExam(value: unknown): value is BranchExam {
  return object(value) && typeof value.id === 'string' && Boolean(value.id) &&
    typeof value.name === 'string' && typeof value.date === 'string' &&
    typeof value.subject === 'string' && Object.hasOwn(SUBJECT_MAP, value.subject) &&
    Array.isArray(value.results) && value.results.every(isResult);
}

export function readBranchBackup(exams: unknown) {
  if (!Array.isArray(exams) || !exams.every(isExam)) {
    throw new Error('Yedekteki branş kayıtları okunamadı. Arşiv değiştirilmedi.');
  }
  return exams;
}

