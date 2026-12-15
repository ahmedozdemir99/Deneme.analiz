import type { ExamMeta, StudentProfile } from '../types/exam';
import { getAttendedExams } from './analytics';

/** A single exam supplies the ranking row. History is only for deltas. */
export function previousRankingExam(student: StudentProfile, exam: ExamMeta, available: ExamMeta[]) {
  const previousIds = new Set(available.filter(candidate => candidate.examOrder < exam.examOrder).map(candidate => candidate.id));
  return getAttendedExams(student, previousIds).at(-1);
}
